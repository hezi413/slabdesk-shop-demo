import datetime as dt
import json
from pathlib import Path
import tempfile
import time
import unittest
from unittest.mock import patch
from market.core import CARDS, UTC, SoldHTML, infer_group, normalize, summarize, identity_match, diagnostics
from market.server import Market, inventory_spec, next_shop_day

NOW=dt.datetime.now(UTC)
def sale(n=1,days=1,price=100,title="Pikachu Grey Felt Hat 085 English NM"):
    return dict(item_id=str(123456789000+n),title=title,price=price,last_sold=(NOW-dt.timedelta(days=days)).isoformat(),price_confirmed=True)
def raw(ident="raw-1"):
    return dict(id=ident,name="Pikachu Grey Felt Hat",no="085",edition="SV Black Star Promos Grey Felt Hat English",kind="raw",condition="NM",grade="NM")

class Matching(unittest.TestCase):
    def test_specific_identity_fields(self):
        from market.server import inventory_spec
        card=dict(id='cgc-123',name='Pikachu',no='79/110',edition='EX Holon Phantoms',kind='cgc',grade='CGC 10',designation='pristine')
        self.assertEqual(inventory_spec(card)['identity_error'],'卡面語言未確認，請選擇語言')
        self.assertEqual(inventory_spec({**card,'edition':'English','no':'','designation':''})['identity_error'],'缺少卡號；缺少系列／版本；缺少 CGC 盒標等級')
        self.assertNotIn('identity_error',inventory_spec({**card,'edition':'EX Holon Phantoms German'}))

    def test_base_set_catalog_accepts_seller_number_and_edition_variants(self):
        for card in CARDS[1:]:
            for title in [f"1999 Pokemon Base Set {card['en']} #{int(card['number'])} 1st Ed. English PSA-10",
                          f"1999 Pokemon Base Set {card['en']} 1st Edition English PSA GEM MT 10"]:
                row=normalize(sale(title=title),{**card,'group':'PSA-10'},'test')
                self.assertEqual(row['status'],'included',title)
    def test_base_set_catalog_does_not_accept_reissues_wrong_number_or_grade(self):
        card={**CARDS[2],'group':'PSA-10'}
        for title in ['Blastoise 2/102 Celebrations Classic Collection English PSA 10',
                      '1999 Base Set Blastoise #20 1st Ed English PSA 10',
                      '1999 Base Set Dark Blastoise 20/82 1st Ed English PSA 10',
                      '1999 Base Set Blastoise #2 1st Ed English PSA 9',
                      '1999 Base Set Blastoise #2 1st Ed English PSA 10 POTENTIAL',
                      'Charizard Base Set 1st Edition Square psa 10 No Blastoise, Venusaur, Pikachu',
                      '1999 Base Set Charizard Blastoise 1st Edition English PSA 10',
                      '1999 Base Set Blastoise #2 1st Ed German PSA 10']:
            self.assertEqual(normalize(sale(title=title),card,'test')['status'],'excluded',title)
    def test_identity_candidate_is_not_a_verified_price_or_recent_sale(self):
        card={**CARDS[2],'group':'PSA-10'}
        row=normalize({**sale(days=47,title='1999 Pokemon Base Set Blastoise Holo 1st Edition PSA 10'),
                       'best_offer':True,'price_confirmed':False},card,'test')
        self.assertTrue(identity_match(row,card)[0]);self.assertEqual(row['status'],'review')
        d=diagnostics([row],card,NOW)
        self.assertEqual(d['identity_candidates'],1);self.assertEqual(d['offer_pending'],1)
        self.assertEqual(d['eligible'],0);self.assertEqual(d['recent_identity_candidates'],0)
    def test_auction_quotes_compute_reference_trend_in_one_currency(self):
        rows=[]
        for n,days,price in [(1,1,120),(2,1,120),(3,1,120),(4,180,100),(5,180,100),(6,180,100)]:
            rows.append(normalize({**sale(n,days,price),"currency":"HKD","price_confirmed":False,"evidence_version":2,"sale_format":"auction","bids":12},CARDS[0],"ebay-browser"))
        result=summarize(rows,NOW)
        self.assertEqual(result["currency"],"HKD")
        self.assertEqual(result["price_basis"],"displayed_conversion")
        self.assertAlmostEqual(result["change"],20)
        self.assertTrue(result["alert"])
        rows.append(normalize(sale(100,1,1),CARDS[0],"import"))
        mixed=summarize(rows,NOW)
        self.assertEqual(next(s for s in mixed['series'] if s['currency']=='HKD')['current'],120)
        self.assertEqual(next(s for s in mixed['series'] if s['currency']=='USD')['current'],1)
        self.assertEqual(len(mixed['series']),2)
    def test_offer_and_unproven_buy_now_not_accepted_for_trend(self):
        base={**sale(),"currency":"HKD","price_confirmed":False,"evidence_version":2,"sale_format":"auction","bids":10}
        self.assertEqual(normalize({**base,"best_offer":True},CARDS[0],"ebay-browser")["status"],"review")
        self.assertEqual(normalize({**base,"sale_format":"fixed","bids":0},CARDS[0],"ebay-browser")["status"],"included")
        self.assertEqual(normalize({**base,"sale_format":"unknown","bids":0},CARDS[0],"ebay-browser")["status"],"review")
        self.assertEqual(normalize({**base,"evidence_version":0},CARDS[0],"ebay-browser")["status"],"review")
    def test_grade_and_condition_separation(self):
        self.assertEqual(infer_group("Pikachu PSA 10"),"PSA-10")
        self.assertEqual(infer_group("Pikachu CGC 9.5"),"CGC-9.5")
        self.assertEqual(infer_group("Pikachu heavily played"),"raw-HP")
        self.assertEqual(infer_group("Pikachu damaged"),"raw-DMG")
        self.assertIsNone(infer_group("Pikachu BGS 10"))
        self.assertEqual(infer_group("Pikachu mint"),"raw-unknown")
    def test_match_and_exclusions(self):
        for suffix in ("Japanese","lot","proxy","replica","bundle","x2","2 cards"):
            self.assertEqual(normalize(sale(title="Pikachu Grey Felt Hat 085 English NM "+suffix),CARDS[0],"test")["status"],"excluded")
        self.assertEqual(normalize(sale(),CARDS[0],"test")["status"],"included")
        self.assertEqual(normalize(sale(title="Pikachu Grey Felt Hat 085 NM"),CARDS[0],"test")["status"],"review")
        self.assertEqual(normalize({**sale(),"price_confirmed":False},CARDS[0],"test")["status"],"review")
        self.assertEqual(normalize(sale(title="Charizard 4/102 English unlimited holo PSA 10"),CARDS[1],"test")["status"],"excluded")
    def test_bad_price_date_currency(self):
        for override in [dict(price=0),dict(price=float('nan')),dict(price=float('inf')),dict(currency="$"),dict(last_sold="tomorrow"),dict(item_id="xxx"),dict(last_sold=(NOW+dt.timedelta(days=3)).isoformat())]:
            with self.assertRaises(ValueError):normalize({**sale(),**override},CARDS[0],"test")
    def test_old_single_sale_stays_visible_and_prior_sale_supplies_change(self):
        rows=[normalize(sale(n=1,days=180,price=200),CARDS[0],"test")]
        self.assertIsNone(summarize(rows,NOW)["change"])
        self.assertEqual(summarize(rows,NOW)['current'],200)
        self.assertEqual(summarize(rows,NOW)['age_days'],180)
        rows.append(normalize(sale(n=2,days=400,price=100),CARDS[0],"test"))
        result=summarize(rows,NOW)
        self.assertTrue(result["alert"]);self.assertAlmostEqual(result["change"],100)
        rows.append(normalize(sale(n=3,days=180,price=220),CARDS[0],"test"))
        self.assertEqual(summarize(rows,NOW)["current"],210)
        self.assertEqual(summarize(rows,NOW)['current_count'],2)
    def test_direct_html_parser(self):
        parser=SoldHTML();parser.feed('<ul><li class="s-item"><a href="https://www.ebay.com/itm/123456789012"><h3 class="s-item__title"><span>Pikachu Grey Felt Hat 085 NM</span></h3></a><span>Sold Dec 1, 2026</span><span class="s-item__price">US $123.45</span></li></ul>')
        self.assertEqual(len(parser.rows),1);self.assertFalse(parser.rows[0]["price_confirmed"])
    def test_display_quote_not_used_as_native_price(self):
        row=normalize({**sale(),"currency":"HKD","price_confirmed":True},CARDS[0],"browser")
        self.assertEqual(row["status"],"review")
        self.assertEqual(row["currency"],"HKD")
        self.assertIsNone(summarize([row],NOW)["current"])
        row["status"]="included"
        self.assertIsNone(summarize([row],NOW)["current"])
    def test_hit_points_not_card_condition(self):
        self.assertEqual(infer_group("Pikachu English 60 HP"),"raw-unknown")
        self.assertEqual(infer_group("Pikachu English 60 HP NM"),"raw-NM")

class Tracking(unittest.TestCase):
    def test_open_queues_yesterday_check_but_does_not_repeat_today_or_clear_guard(self):
        self.market.config(dict(provider='browser',daily=True,browser_once=False))
        noon=dt.datetime(2026,12,6,4,tzinfo=UTC).timestamp()
        with self.market.db() as db:db.execute('UPDATE watches SET last_attempt=?,next_run=?',(noon-72000,noon+72000))
        with patch('market.server.time.time',return_value=noon):self.market.daily_open()
        self.assertEqual(self.market.snapshot()['watches'][0]['next_run'],noon)
        with self.market.db() as db:db.execute('UPDATE watches SET last_attempt=?,next_run=?',(noon,noon+72000))
        self.market.pause('captcha')
        with patch('market.server.time.time',return_value=noon+100):self.market.daily_open()
        self.assertEqual(self.market.snapshot()['watches'][0]['next_run'],noon+72000)
        self.assertTrue(self.market.snapshot()['guard']['paused'])
    def test_daily_boundary_uses_shop_date_instead_of_24_hours(self):
        before=dt.datetime(2026,12,6,15,59,tzinfo=UTC).timestamp()
        self.assertEqual(next_shop_day(before),before+60)
        self.assertEqual(next_shop_day(before+120),before+60+86400)
    def test_rule_upgrade_reclassifies_saved_titles_preserves_review_and_schedule(self):
        self.market.sync([dict(id='blastoise',kind='psa',grade='PSA 10')])
        w=self.market.snapshot()['watches'][0];ident=w['id']
        self.market.ingest(ident,[{**sale(title='1999 Pokemon Base Set Blastoise 1st Edition PSA 10'),
                                 'best_offer':True,'price_confirmed':False}])
        row=next(r for r in self.market.rows(ident) if r['source']=='import');row.update(status='excluded',reason='旧卡号规则')
        spec=w['spec'];spec['query']='Blastoise 2/102 1st edition holo PSA 10';spec.pop('catalog_id',None)
        with self.market.db() as db:
            db.execute('UPDATE watches SET spec=? WHERE id=?',(json.dumps(spec),ident))
            db.execute('UPDATE sales SET data=? WHERE watch=? AND item=?',(json.dumps(row),ident,row['item_id']))
        restored=Market(self.path);updated=restored.snapshot()['watches'][0]
        self.assertEqual(updated['spec']['query'],'Blastoise base set 1st edition PSA 10')
        self.assertEqual(updated['next_run'],w['next_run'])
        self.assertEqual(updated['diagnostics']['identity_candidates'],1)
        self.assertEqual(updated['diagnostics']['offer_pending'],1)
        self.assertEqual(next(r for r in restored.rows(ident) if r['source']=='import')['status'],'review')
        restored.review(ident,row['id'],'exclude',None)
        self.assertEqual(next(r for r in Market(self.path).rows(ident) if r['source']=='import')['reason'],'店主人工核对')
    def test_zero_reported_results_are_distinct_from_related_records_read(self):
        self.market.config(dict(provider='browser',daily=True,browser_once=False))
        task=self.market.claim_browser()
        self.market.finish_browser(dict(job=task['job'],items=[sale()],meta=dict(result_count=0,related_results=True)))
        w=self.market.snapshot()['watches'][0]
        self.assertEqual(w['coverage'],dict(result_count=0,related_results=True,read_records=1))
    def test_new_stock_daily_refresh_and_restart_with_automatic_mode(self):
        self.market.config(dict(provider="browser",daily=True,browser_once=False))
        task=self.market.claim_browser()
        self.market.finish_browser(dict(job=task["job"],items=[sale()]))
        self.assertFalse(self.market.snapshot()["guard"]["paused"])
        self.assertIsNone(self.market.claim_browser())
        restored=Market(self.path)
        self.assertFalse(restored.settings["browser_once"])
        with patch("market.server.time.time",return_value=time.time()+86401):
            repeat=restored.claim_browser()
        self.assertEqual(repeat["id"],self.ident)
        # A distinct newly scanned grade queues without requiring a manual watch entry.
        restored.sync([raw(),{**raw("psa-new"),"kind":"psa","grade":"PSA 10"}])
        watches=restored.snapshot()["watches"]
        new=next(w for w in watches if w["spec"]["group"]=="PSA-10")
        self.assertLessEqual(new["next_run"],time.time())
    def test_recollection_enriches_old_records_without_overwriting_manual_review(self):
        self.market.ingest(self.ident,[{**sale(),"currency":"HKD","price_confirmed":False}])
        enriched={**sale(),"currency":"HKD","price_confirmed":False,"evidence_version":2,"sale_format":"auction","bids":10}
        self.market.ingest(self.ident,[enriched],"ebay-browser")
        self.assertEqual(len(self.market.rows(self.ident)),1)
        row=self.market.rows(self.ident)[0]
        self.assertEqual(row["status"],"included")
        self.market.review(self.ident,row["id"],"exclude",None)
        self.market.ingest(self.ident,[enriched],"ebay-browser")
        self.assertEqual(self.market.rows(self.ident)[0]["status"],"excluded")
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory();self.path=Path(self.tmp.name)/"market.sqlite3";self.market=Market(self.path)
        self.market.sync([raw(),raw("raw-2")]);self.ident=self.market.snapshot()["watches"][0]["id"]
    def tearDown(self):self.tmp.cleanup()
    def test_inventory_dedup_persistence_pause_resume(self):
        w=self.market.snapshot()["watches"][0];self.assertEqual(w["count"],2)
        self.assertLessEqual(w["next_run"],time.time())
        self.assertEqual(Market(self.path).snapshot()["watches"][0]["id"],self.ident)
        self.market.sync([]);self.assertFalse(self.market.snapshot()["watches"])
        self.market.sync([raw()]);self.assertEqual(self.market.snapshot()["watches"][0]["id"],self.ident)
    def test_separate_grade_and_generic_card(self):
        self.market.sync([raw(),{**raw("psa-2"),"kind":"psa","grade":"PSA 10"}])
        self.assertEqual(len(self.market.snapshot()["watches"]),2)
        spec=inventory_spec(dict(id="new",name="Bulbasaur",no="001/165",edition="151 English Reverse Holo",kind="raw",grade="LP",condition="LP"))
        self.assertNotIn("identity_error",spec);self.assertIn("Bulbasaur",spec["query"])
    def test_import_dedupe_not_crawl_success(self):
        self.assertEqual(self.market.ingest(self.ident,[sale()]),(1,0))
        self.assertEqual(self.market.ingest(self.ident,[sale()]),(0,0))
        self.assertIsNone(self.market.snapshot()["watches"][0]["last_success"])
    def test_manual_verification_persists(self):
        self.market.ingest(self.ident,[{**sale(),"price_confirmed":False}]);r=self.market.rows(self.ident)[0]
        self.market.review(self.ident,r["id"],"include","raw-NM")
        self.market.ingest(self.ident,[{**sale(),"price_confirmed":False}])
        self.assertEqual(self.market.rows(self.ident)[0]["status"],"included")
    def test_full_collection_pipeline_and_key_never_in_snapshot(self):
        self.market.config(dict(provider="compsapi",daily=True,api_key="test-secret",usd_hkd=7.8))
        rows=[sale(n=i,days=1,price=120) for i in range(3)]+[sale(n=i+10,days=180,price=100) for i in range(3)]
        with patch("market.server.fetch",return_value=json.dumps(dict(items=rows,next_page=False))):
            self.market.collect(self.ident)
            deadline=time.monotonic()+3
            while self.market.busy and time.monotonic()<deadline:time.sleep(.01)
        snapshot=self.market.snapshot();w=snapshot["watches"][0]
        self.assertTrue(w["summary"]["alert"]);self.assertEqual(w["summary"]["current_count"],3)
        self.assertEqual(w["next_run"],next_shop_day(w['last_attempt']))
        self.assertNotIn("test-secret",json.dumps(snapshot))
        self.assertEqual(snapshot["jobs"][0]["status"],"success")
        with self.market.db() as db:db.execute("UPDATE watches SET last_success=?",(time.time()-2*86400,))
        self.assertTrue(self.market.snapshot()["watches"][0]["summary"]["alert"])
        self.assertFalse(self.market.snapshot()['watches'][0]['fresh'])
    def test_403_records_failure_preserves_sales(self):
        self.market.ingest(self.ident,[sale()])
        with patch("market.server.fetch",side_effect=ValueError("HTTP 403")):
            self.market.collect(self.ident)
            deadline=time.monotonic()+3
            while self.market.busy and time.monotonic()<deadline:time.sleep(.01)
        w=self.market.snapshot()["watches"][0]
        self.assertIsNone(w["last_success"]);self.assertEqual(len(self.market.rows(self.ident)),1)
        self.assertIn("403",w["message"])
    def test_missing_key_still_has_daily_task(self):
        self.market.config(dict(provider="compsapi",daily=True))
        with self.market.db() as db:watch=dict(db.execute("SELECT * FROM watches WHERE id=?",(self.ident,)).fetchone())
        self.market._collect(watch)
        w=self.market.snapshot()["watches"][0]
        self.assertIn("密钥",w["message"]);self.assertGreater(w["next_run"],time.time())
    def test_daily_scheduler_picks_new_entry_without_browser(self):
        self.market.config(dict(provider='ebay',daily=True,history_enabled=False))
        class OneTick:
            def __init__(self):self.calls=0
            def wait(self,seconds):self.calls+=1;return self.calls>1
        self.market.stopping=OneTick()
        with patch.object(self.market,"collect") as collect:
            self.market.scheduler();collect.assert_called_once_with(self.ident)
        self.market.config(dict(provider="ebay",daily=False));self.market.stopping=OneTick()
        with patch.object(self.market,"collect") as collect:
            self.market.scheduler();collect.assert_not_called()
    def test_identity_correction_survives_inventory_sync(self):
        self.market.identity(self.ident,dict(english_name="Pikachu",number="085",edition="SV Black Star Promos Grey Felt Hat English"))
        self.market.sync([raw(),raw("raw-2")])
        w=self.market.snapshot()["watches"][0]
        self.assertTrue(w["spec"]["identity_override"])
        self.assertEqual(w["id"],self.ident)
        self.assertEqual(w["count"],2)
        self.assertIsNone(w["last_success"])
    def test_shared_identity_is_applied_once_without_creating_a_new_watch(self):
        card=dict(id='stock-pika',name='Pikachu',no='79/110',edition='2006 Pokemon EX Holon Phantoms',kind='psa',grade='PSA 10')
        self.market.sync([card])
        original=self.market.snapshot()['watches'][0]
        self.assertIn('identity_error',original['spec'])
        fixed=dict(id=original['id'],english_name='Pikachu',number='79/110',edition=card['edition']+' · English',group='PSA-10',label='')
        with patch.object(self.market,'identity',wraps=self.market.identity) as apply:
            self.market.sync([card],[fixed])
            self.market.sync([card],[fixed])
            apply.assert_called_once()
        updated=self.market.snapshot()['watches'][0]
        self.assertEqual(updated['id'],original['id'])
        self.assertEqual(updated['spec']['edition'],fixed['edition'])
        self.assertNotIn('identity_error',updated['spec'])

    def test_global_pause_persists_and_prevents_other_requests(self):
        self.market.pause("HTTP 403")
        with self.assertRaisesRegex(ValueError,"暂停"):self.market.collect(self.ident,True)
        self.assertTrue(Market(self.path).snapshot()["guard"]["paused"])
        self.market.resume();self.assertFalse(self.market.snapshot()["guard"]["paused"])
    def test_interval_retained_but_old_jobs_do_not_block_collection(self):
        with self.market.db() as db:self.market.reserve(db)
        with self.assertRaisesRegex(ValueError,"3 分钟"):
            with self.market.db() as db:self.market.reserve(db)
        with self.market.db() as db:
            db.execute("UPDATE guard SET last_request=0")
            for _ in range(4):db.execute("INSERT INTO jobs(watch,started,status,message) VALUES(?,?,'success','test')",(self.ident,time.time()))
        with self.market.db() as db:self.market.reserve(db)
    def test_browser_lease_and_failure_circuit(self):
        self.market.config(dict(provider="browser",daily=True))
        task=self.market.claim_browser();self.assertEqual(task["id"],self.ident)
        self.assertIsNone(self.market.claim_browser())
        self.market.finish_browser(dict(job=task["job"],error="captcha"))
        self.assertTrue(self.market.snapshot()["guard"]["paused"])
        self.assertIsNone(self.market.claim_browser())
        with self.assertRaises(ValueError):self.market.finish_browser(dict(job=task["job"],items=[sale()]))
    def test_browser_rate_limit_pauses_all_tasks(self):
        self.market.config(dict(provider="browser",daily=True))
        task=self.market.claim_browser()
        self.market.finish_browser(dict(job=task["job"],error="HTTP 429 Too Many Requests"))
        self.assertTrue(self.market.snapshot()["guard"]["paused"])
        self.assertIsNone(self.market.claim_browser())
    def test_browser_page_result_retains_display_currency(self):
        self.market.config(dict(provider="browser",daily=True))
        task=self.market.claim_browser()
        self.market.finish_browser(dict(job=task["job"],items=[{**sale(),"currency":"HKD","price_confirmed":False}]))
        w=self.market.snapshot()["watches"][0]
        self.assertEqual(w["records"],1);self.assertFalse(w["summary"]["alert"])
        self.assertEqual(self.market.rows(self.ident)[0]["currency"],"HKD")
        self.assertTrue(self.market.snapshot()["guard"]["paused"])
        self.assertIsNone(self.market.claim_browser())

if __name__=="__main__":unittest.main()
