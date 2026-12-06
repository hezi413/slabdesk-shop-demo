"""Curated public auction archives. Facts checked 2026-12-06, not live eBay sales.

Only the exact catalog/grade below receives these records. No network requests,
account credentials or collector-success timestamps are involved in backfill.
"""
import datetime as dt
from market.core import UTC, classify

RECORDS = [
    dict(card='charizard', venue='Fanatics Collect', lot='12484548-d7c5-11f1-a800-02ffdfc497e1', route='premier',
         date='2026-11-20', amount=990000, bids=27, cert='21501377', basis='fanatics_premium',
         payment='unknown', note='拍卖原页显示 Sold；付款状态未核实'),
    dict(card='charizard', venue='Fanatics Collect', lot='bd201ea0-bd94-11f1-894f-0a58a9feac02', route='premier',
         date='2026-10-23', amount=1380000, bids=44, cert='21506649', basis='fanatics_premium',
         payment='unknown', note='拍卖原页显示 Sold；付款状态未核实'),
    dict(card='blastoise', venue='Alt', lot='f31aa572-16ee-47dd-a00f-c42b31bee234',
         date='2026-10-15', amount=134024, bids=0, cert=None, basis='alt_reported',
         payment='unknown', note='Alt 原页 Sold 金额；佣金和付款状态未单独核实'),
    dict(card='blastoise', venue='Alt', lot='847bc398-bee4-4a50-bd8f-ba2e77919b8b',
         date='2026-10-08', amount=150000, bids=22, cert=None, basis='alt_reported',
         payment='unknown', note='Alt 原页 Sold 金额；佣金和付款状态未单独核实'),
    dict(card='mewtwo', venue='Fanatics Collect', lot='e84a5d84-de32-11f1-b469-0affc168faad', route='weekly',
         date='2026-11-22', amount=102000, bids=37, cert='41820294', basis='fanatics_premium',
         payment='Paid', note='官方公开历史接口 WEEKLY6874735：isComplete=true、paymentStatus=Paid；日期按 PST 成交日',
         evidence_url='https://sales-history-api.services.fanaticscollect.com/api/v1/pub/sales/item/WEEKLY6874735'),
    dict(card='mewtwo', venue='Fanatics Collect', lot='96d4d2fa-cd06-11f1-bffe-0a58a9feac02', route='weekly',
         date='2026-11-01', amount=90000, bids=28, cert='24395555', basis='fanatics_premium',
         payment='unknown', note='按原页描述 PST 拍卖结束日（原页 Sold 日期为 UTC 11月2日）；付款状态未核实'),
]


def archive_rows(spec):
    if spec.get('identity_override') or spec.get('group') != 'PSA-10':
        return []
    rows=[]
    for record in RECORDS:
        if spec.get('catalog_id') != 'base1-'+record['card']+'-1st-en':
            continue
        lot=record['lot']
        url=('https://www.fanaticscollect.com/'+record['route']+'/'+lot if record['venue']=='Fanatics Collect'
             else 'https://alt.xyz/itm/'+lot+'/sold')
        row=dict(item_id='archive:'+lot, title=f"1999 Pokemon Base Set 1st Edition Holo {spec['en']} #{int(spec['number'])} PSA 10",
                 amount=record['amount'], currency='USD', shipping=None, sold_at=record['date']+'T00:00:00+00:00',
                 url=url, evidence_url=record.get('evidence_url',url), group='PSA-10', label=None,
                 source='historical-archive', venue=record['venue'], price_basis=record['basis'],
                 price_confirmed=record['payment']=='Paid', payment_status=record['payment'],
                 sale_format='auction', bids=record['bids'], best_offer=False, evidence_version=3,
                 catalog_id=spec['catalog_id'], language='English', archive_verified=True,
                 certificate=record['cert'], provenance_note=record['note'], checked_on='2026-12-06',
                 captured_at=dt.datetime.now(UTC).isoformat())
        row['id']=row['item_id']+'@'+row['sold_at']
        row['status'],row['reason']=classify(row,spec)
        rows.append(row)
    return rows
