import datetime as dt
import json
from pathlib import Path
import tempfile
import time
import unittest
from unittest.mock import patch
from market.core import CARDS, UTC, summarize
from market.fanatics import normalize_sale, read_page, search_url
from market.server import Market, inventory_spec, next_shop_day


def entry(grade='PSA 9',kind='psa',ident='new-scan-venusaur'):
    return dict(id=ident,name='Venusaur',no='15/102',edition='Base Set 1st Edition Holo English',kind=kind,grade=grade,condition='NM' if kind=='raw' else '')


def record(ident='WEEKLY1234567',price='100.00',date='2026-03-01T20:00:00.000 PST',grade=9,title=None,**changes):
    return dict(id=ident,title=title or f'1999 Pokemon Base Set Shadowless 1st Edition Holo Venusaur #15 PSA {grade}',
                purchasePrice=price,soldDate=date,grade=grade,gradingService='PSA',auctionType='WEEKLY',
                category='Pokémon (English)',isComplete=True,paymentStatus='Paid',listingUuid='11111111-2222-3333-4444-555555555555',purchasedQuantity=0,**changes)


def page(rows,number=0,total=None):
    total=len(rows) if total is None else total
    return json.dumps({'_embedded':{'SalesRecords':rows},'page':{'number':number,'totalElements':total,'totalPages':(total+49)//50}})


class AutoHistory(unittest.TestCase):
    def setUp(self):
        self.temp=tempfile.TemporaryDirectory();self.path=Path(self.temp.name)/'market.db'
        self.market=Market(self.path);self.market.config(dict(provider='browser',daily=True,browser_once=False))
        self.market.sync([entry()]);self.ident=self.market.snapshot()['watches'][0]['id']

    def tearDown(self):self.temp.cleanup()

    def run_page(self,rows,number=0,total=None):
        task=self.market.claim_history();self.assertIsNotNone(task)
        with patch('market.server.fetch',return_value=page(rows,number,total)) as fetch:
            self.market.run_history(task)
        return fetch

    def allow_next(self):
        with self.market.db() as db:db.execute('UPDATE guard SET last_request=0')

    def test_unlisted_new_card_enters_queue_and_scheduler_fetches_old_sales(self):
        self.assertNotIn('Venusaur',[c['en'] for c in CARDS])
        self.assertEqual(self.market.rows(self.ident),[])  # No hardcoded backfill on entry.
        class OneTick:
            calls=0
            def wait(self,seconds):self.calls+=1;return self.calls>1
        self.market.stopping=OneTick()
        rows=[record(price='200.00'),record(ident='WEEKLY1234568',date='2025-01-01T20:00:00.000 PST')]
        with patch('market.server.fetch',return_value=page(rows)) as fetch:self.market.scheduler()
        self.assertIn('Venusaur',fetch.call_args[0][0]);self.assertNotIn('days=',fetch.call_args[0][0])
        w=self.market.snapshot()['watches'][0]
        self.assertEqual(w['summary']['current'],200);self.assertEqual(w['summary']['change'],100)
        self.assertGreater(w['summary']['age_days'],180)
        self.assertEqual(w['summary']['latest']['source'],'fanatics-history')
        self.assertEqual(w['history']['status'],'ready');self.assertIsNone(w['last_success'])

    def test_daily_open_is_once_per_shop_day_and_restart_retains_queue(self):
        self.run_page([record()]);before=self.market.snapshot()['watches'][0]
        with patch('market.server.time.time',return_value=before['history']['last_attempt']+1):self.market.daily_open()
        self.assertEqual(self.market.snapshot()['watches'][0]['history']['next_run'],before['history']['next_run'])
        tomorrow=next_shop_day(before['history']['last_attempt'])+60
        with patch('market.server.time.time',return_value=tomorrow):self.market.daily_open()
        queued=self.market.snapshot()['watches'][0]['history']
        self.assertLessEqual(queued['next_run'],tomorrow);self.assertEqual(queued['cursor'],0)
        self.assertEqual(Market(self.path).snapshot()['watches'][0]['history']['next_run'],queued['next_run'])

    def test_wrong_grade_language_unpaid_and_multicard_do_not_price(self):
        spec=inventory_spec(entry())
        samples=[record(grade=10),record(title='1999 Pokemon Portuguese Base Set 1st Edition Holo Venusaur #15 PSA 9'),record(title='1999 Pokemon German Base Set 1st Edition Holo Venusaur #15 PSA 9'),{**record(),'category':'Pokémon (Japanese)'},
                 {**record(),'paymentStatus':'Unpaid'},record(title='1999 Pokemon Base Set 1st Edition Venusaur #15 PSA 9 Lot of 2'),
                 {**record(),'purchasedQuantity':2},record(grade=10,title='1999 Pokemon Base Set 1st Edition Venusaur #15 PSA 9')]
        self.assertTrue(all(normalize_sale(r,spec)['status']!='included' for r in samples))

    def test_raw_nm_supported_without_borrowing_a_graded_price(self):
        spec=inventory_spec(entry('NM','raw'))
        r={**record(), 'title':'1999 Pokemon Base Set 1st Edition Venusaur 15/102 Near Mint Holofoil',
           'grade':None,'gradingService':'ungraded','auctionType':'FIXED','category':'Pokémon (English)','purchasedQuantity':1}
        row=normalize_sale(r,spec);self.assertEqual(row['group'],'raw-NM');self.assertEqual(row['status'],'included')
        r['title']=r['title'].replace('Near Mint','Lightly Played')
        self.assertEqual(normalize_sale(r,spec)['status'],'excluded')

    def test_first_match_finishes_without_comparison_then_refresh_can_compare(self):
        self.run_page([record()],total=51)
        watch=self.market.snapshot()['watches'][0]
        self.assertEqual(watch['history']['status'],'ready')
        self.assertEqual(watch['history']['cursor'],0)
        self.assertIsNone(watch['summary']['previous'])
        self.allow_next();self.market.queue_history(self.ident,True)
        self.run_page([record()],total=51)
        self.assertEqual(self.market.snapshot()['watches'][0]['history']['cursor'],1)

    def test_paging_continues_until_first_matching_sale_no_time_cutoff(self):
        self.run_page([record(grade=10)],total=51)
        w=self.market.snapshot()['watches'][0];self.assertEqual(w['history']['cursor'],1)
        self.assertEqual(w['history']['status'],'pending');self.assertIsNone(w['summary']['current'])
        self.allow_next()
        with self.market.db() as db:db.execute('UPDATE history_tasks SET next_run=0')
        self.run_page([record(),record(ident='WEEKLY1234568',date='2024-01-01T20:00:00.000 PST')],number=1,total=51)
        self.assertEqual(self.market.snapshot()['watches'][0]['history']['status'],'ready')

    def test_cached_prices_do_not_hide_a_newer_match_on_the_next_page(self):
        self.run_page([record(price='100'),record(ident='WEEKLY1234568',date='2025-12-01T20:00:00.000 PST')])
        self.allow_next();self.market.queue_history(self.ident,True)
        pending={**record(ident='WEEKLY1234569',date='2026-05-01T12:00:00.000 PST'),'paymentStatus':'Unpaid'}
        self.run_page([pending],total=51)
        w=self.market.snapshot()['watches'][0]
        self.assertEqual(w['history']['cursor'],1)
        self.assertEqual(w['summary']['latest']['amount'],100)
        self.allow_next()
        with self.market.db() as db:db.execute('UPDATE history_tasks SET next_run=0')
        self.run_page([record(ident='WEEKLY1234570',price='178',date='2026-04-01T12:00:00.000 PST')],number=1,total=51)
        w=self.market.snapshot()['watches'][0]
        self.assertEqual(w['summary']['latest']['amount'],178)
        self.assertGreater(w['pending_latest']['sold_at'],w['summary']['latest']['sold_at'])
        self.assertEqual(w['history']['status'],'ready')

    def test_daily_updates_replace_paid_status_and_never_duplicate_or_use_manual_seeds(self):
        self.run_page([record()]);self.allow_next();self.market.queue_history(self.ident,True)
        self.run_page([{**record(),'paymentStatus':'Unpaid'}])
        w=self.market.snapshot()['watches'][0];self.assertEqual(w['records'],1);self.assertIsNone(w['summary']['current'])

    def test_price_correction_refreshes_review_key_but_polling_does_not(self):
        self.run_page([record()]);before=self.market.snapshot()['watches'][0]['summary']['reference_key']
        self.assertEqual(self.market.snapshot()['watches'][0]['summary']['reference_key'],before)
        self.allow_next();self.market.queue_history(self.ident,True);self.run_page([record(price='200.00')])
        w=self.market.snapshot()['watches'][0]
        self.assertEqual(w['records'],1);self.assertEqual(w['summary']['current'],200)
        self.assertNotEqual(w['summary']['reference_key'],before)

    def test_pauses_403_429_captcha_and_malformed_schema_without_retry(self):
        for response in ['HTTP 403','HTTP 429','captcha challenge','{"oops":true}']:
            with self.subTest(response=response):
                self.market.resume();self.allow_next();self.market.queue_history(self.ident,True)
                task=self.market.claim_history()
                with patch('market.server.fetch',side_effect=ValueError(response) if response.startswith('HTTP') else None,return_value=response):self.market.run_history(task)
                self.assertTrue(self.market.snapshot()['guard']['paused'])
                self.assertIsNone(self.market.claim_history());self.assertIsNone(self.market.claim_browser())

    def test_shared_lease_respects_browser_job_and_interval(self):
        task=self.market.claim_history();self.assertIsNone(self.market.claim_browser())
        with patch('market.server.fetch',return_value=page([])):self.market.run_history(task)
        self.assertIsNone(self.market.claim_browser())
        self.allow_next();browser=self.market.claim_browser();self.assertIsNotNone(browser)
        self.market.queue_history(self.ident,True);self.assertIsNone(self.market.claim_history())

    def test_fresh_empty_response_is_valid_but_missing_rows_is_not(self):
        self.run_page([]);w=self.market.snapshot()['watches'][0]
        self.assertEqual(w['history']['total'],0);self.assertFalse(self.market.snapshot()['guard']['paused'])
        with self.assertRaises(ValueError):read_page(json.loads(page([],total=10)),0)

    def test_german_and_chinese_comparables(self):
        for lang,wrong in [('German','English'),('Traditional Chinese','Simplified Chinese')]:
            spec=inventory_spec(dict(id='cgc-123',name='Pikachu',no='79/110',edition='2006 EX Holon Phantoms · '+lang,kind='cgc',grade='CGC 10',designation='Pristine'))
            self.assertNotIn('identity_error',spec)
            sale={**record(),'title':'2006 EX Holon Phantoms Pikachu 79/110 CGC 10 Pristine','grade':10,'gradingService':'CGC'}
            for category,status in [(lang,'included'),(wrong,'excluded'),('','review')]:
                self.assertEqual(normalize_sale({**sale,'category':category},spec)['status'],status)
            self.assertEqual(normalize_sale({**sale,'title':sale['title']+' '+wrong,'category':lang},spec)['status'],'excluded')

    def test_timezone_and_unknown_modern_language_require_evidence(self):
        spec=inventory_spec(dict(id='modern',name='Gengar',no='157/162',edition='Temporal Forces English',kind='psa',grade='PSA 9'))
        r=record(title='2024 Pokemon Temporal Forces Gengar 157/162 PSA 9',date='2026-03-01T20:00:00.000 PST')
        r['category']='Pokémon'
        row=normalize_sale(r,spec);self.assertEqual(row['sold_at'],'2026-03-02T04:00:00+00:00');self.assertEqual(row['status'],'review')
        r['category']='Pokémon (English)';self.assertEqual(normalize_sale(r,spec)['status'],'included')

    def test_generic_number_can_omit_denominator_but_cannot_change_set(self):
        spec=inventory_spec(dict(id='gengar',name='Gengar VMAX',no='271/264',edition='Fusion Strike English',kind='raw',grade='NM',condition='NM'))
        r={**record(),'title':'Gengar VMAX (271) [Fusion Strike] Near Mint Holofoil', 'gradingService':'ungraded','grade':None,'category':'Pokémon (English)','auctionType':'FIXED','purchasedQuantity':1}
        self.assertEqual(normalize_sale(r,spec)['status'],'included')
        self.assertNotIn('271%2F264',search_url(spec))
        r['title']=r['title'].replace('(271)','271/165');self.assertEqual(normalize_sale(r,spec)['status'],'excluded')

    def test_alphanumeric_promo_number_matches_case_insensitively(self):
        spec=inventory_spec(dict(id='new-raw',name='Mewtwo V',no='SWSH223',edition='Black Star Promos English',kind='raw',grade='NM',condition='NM'))
        r={**record(),'title':'Mewtwo V (SWSH223) [Sword & Shield: Black Star Promos] - Near Mint Holofoil', 'gradingService':'','grade':None,'category':'Pokémon (English)','auctionType':'FIXED','purchasedQuantity':1}
        self.assertEqual(normalize_sale(r,spec)['status'],'included')

    def test_manual_seed_is_retired_after_first_live_query(self):
        spec=inventory_spec(dict(id='mewtwo',kind='psa',grade='PSA 10'))
        self.market.sync([dict(id='mewtwo',kind='psa',grade='PSA 10')]);self.ident=spec['id']
        from market.history import archive_rows
        with self.market.db() as db:
            for row in archive_rows(spec):db.execute('INSERT INTO sales VALUES(?,?,?,?)',(self.ident,row['item_id'],row['sold_at'],json.dumps(row)))
        self.run_page([])
        w=self.market.snapshot()['watches'][0]
        self.assertIsNone(w['summary']['current'])
        self.assertTrue(all(r['legacy_reference_only'] for r in self.market.rows(self.ident)))


if __name__=='__main__':unittest.main()
