from pathlib import Path
import json
import tempfile
import unittest
from market.core import CARDS, normalize, summarize
from market.history import archive_rows
from market.server import Market


class HistoricalBackfill(unittest.TestCase):
    def test_exact_catalog_and_grade_only(self):
        for card in CARDS[1:]:
            spec={**card,'group':'PSA-10'}
            rows=archive_rows(spec)
            self.assertEqual(len(rows),2)
            self.assertTrue(all(r['status']=='included' for r in rows))
            self.assertTrue(all(r['url'].startswith('https://') and not r['url'].startswith('https://www.ebay') for r in rows))
            for wrong in [{**spec,'group':'PSA-9'},{**spec,'group':'raw-NM'},
                          {**spec,'catalog_id':'unknown'},{**spec,'identity_override':True}]:
                self.assertEqual(archive_rows(wrong),[])

    def test_prices_changes_and_basis_never_blend_with_ebay(self):
        for card,amount,change in zip(CARDS[1:],[990000,134024,102000],[-28.2608695652,-10.6506666667,13.3333333333]):
            rows=archive_rows({**card,'group':'PSA-10'})
            result=summarize(rows)
            self.assertEqual(result['current'],amount)
            self.assertAlmostEqual(result['change'],change,places=6)
            self.assertEqual(result['current_sources'][0]['source'],'historical-archive')
            ebay=normalize(dict(item_id='123456789012',title=f"1999 Base Set {card['en']} 1st Edition English PSA 10",
                                price=10,last_sold='2026-12-01',price_confirmed=True),{**card,'group':'PSA-10'},'import')
            mixed=summarize(rows+[ebay])
            self.assertIsNone(mixed['change'])
            self.assertEqual(len(mixed['series']),2)

    def test_backfill_restart_idempotent_preserves_guard_jobs_and_review(self):
        with tempfile.TemporaryDirectory() as temp:
            path=Path(temp)/'market.db';market=Market(path)
            market.pause('captcha')
            market.sync([dict(id=c['id'],kind='psa',grade='PSA 10') for c in CARDS[1:]])
            with market.db() as db:
                for w in market.snapshot()['watches']:
                    for r in archive_rows(w['spec']):
                        db.execute('INSERT INTO sales VALUES(?,?,?,?)',(w['id'],r['item_id'],r['sold_at'],json.dumps(r)))
            before=market.snapshot()
            self.assertEqual([w['summary']['current'] for w in before['watches']],[990000,134024,102000])
            for w in before['watches']:
                self.assertIsNone(w['last_success']);self.assertIsNone(w['last_attempt'])
                self.assertEqual(w['diagnostics']['read_records'],0)
                self.assertEqual(w['diagnostics']['history_eligible'],2)
            row=market.rows(before['watches'][0]['id'])[0]
            market.review(before['watches'][0]['id'],row['id'],'exclude',None)
            restored=Market(path)
            self.assertEqual(restored.snapshot()['guard'],before['guard'])
            self.assertEqual(restored.snapshot()['jobs'],[])
            self.assertEqual(len(restored.rows(before['watches'][0]['id'])),2)
            self.assertEqual(restored.rows(before['watches'][0]['id'])[0]['status'],'excluded')
            self.assertEqual(restored.snapshot()['watches'][0]['next_run'],before['watches'][0]['next_run'])

    def test_untrusted_import_cannot_claim_archive_provenance(self):
        card={**CARDS[1],'group':'PSA-10'}
        fake=dict(item_id='123456789012',title='1999 Base Set Charizard 1st Edition English PSA 10',
                  price=100,last_sold='2026-11-01',archive_verified=True,price_basis='fanatics_premium',source='historical-archive')
        row=normalize(fake,card,'import')
        self.assertEqual(row['source'],'import');self.assertEqual(row['price_basis'],'item_price')
        self.assertEqual(row['status'],'review');self.assertNotIn('archive_verified',row)


if __name__=='__main__':unittest.main()
