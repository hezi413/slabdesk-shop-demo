"""Public Fanatics sold-history search, with no account, keys or date cutoff."""
import datetime as dt
import math
import re
from urllib.parse import urlencode
from market.core import UTC, classify, infer_group, iso

BASE='https://sales-history-api.services.fanaticscollect.com/api/v1/pub/sales'
PAGE_SIZE=50


def query_for(spec):
    # Grade narrows the search, but is also checked locally: PSA 10 can match card #10 PSA 9.
    query=re.sub(r'\s+(?:PSA|CGC)\s+\d+(?:\.\d+)?(?:\s+(?:pristine|gem mint|legacy perfect|legacy gem mint))?$', '',spec['query'],flags=re.I)
    query=re.sub(r'\b(\d+)\s*/\s*\d+\b',r'\1',query)
    query=re.sub(r'\b(?:English|ENG)\b|[·]', ' ',query,flags=re.I).strip()
    return query+(' '+spec['group'].replace('-',' ') if not spec['group'].startswith('raw-') else '')


def search_url(spec,page=0):
    params=dict(title=query_for(spec),page=page,size=PAGE_SIZE,sort='soldDate,desc')
    if not spec['group'].startswith('raw-'):params['gradingService']=spec['group'].split('-')[0]
    return BASE+'?'+urlencode(params)


def read_page(payload,page):
    if not isinstance(payload,dict) or not isinstance(payload.get('page'),dict):
        raise ValueError('历史接口结构变化；已停止，需检查数据源')
    meta=payload['page'];embedded=payload.get('_embedded',{})
    if not isinstance(embedded,dict):raise ValueError('历史接口结构变化；已停止，需检查数据源')
    rows=embedded.get('SalesRecords',[])
    if not isinstance(rows,list) or len(rows)>PAGE_SIZE or type(meta.get('totalElements')) is not int or meta['totalElements']<0 or type(meta.get('totalPages')) is not int or meta['totalPages']<0 or meta.get('number')!=page:
        raise ValueError('历史接口分页结构变化；已停止，需检查数据源')
    if not rows and meta['totalElements']>page*PAGE_SIZE:
        raise ValueError('历史接口缺少成交记录；已停止，不能当作零成交')
    return rows,dict(page=page,total=meta['totalElements'],more=(page+1)<meta.get('totalPages',0))


def sold_date(value):
    value=str(value)
    for suffix,hours in [(' PST',-8),(' PDT',-7)]:
        if value.endswith(suffix):
            return dt.datetime.fromisoformat(value[:-4]).replace(tzinfo=dt.timezone(dt.timedelta(hours=hours))).astimezone(UTC)
    return iso(value)


def normalize_sale(item,spec,now=None):
    if not isinstance(item,dict):raise ValueError('历史记录结构无效')
    now=now or dt.datetime.now(UTC)
    ident=str(item.get('id',''))
    if not re.fullmatch(r'[A-Za-z0-9_-]{5,100}',ident):raise ValueError('历史成交编号无效')
    title=str(item.get('title','')).strip()[:600]
    if not title:raise ValueError('历史成交标题缺失')
    amount=float(item['purchasePrice']);sold=sold_date(item['soldDate'])
    if not math.isfinite(amount) or amount<=0 or sold>now+dt.timedelta(minutes=5):raise ValueError('历史成交金额或日期无效')
    kind=str(item.get('auctionType','')).upper()
    if kind not in ('WEEKLY','PREMIER','FIXED','MONTHLY','FLASH'):raise ValueError('历史成交类型未知')
    paid=str(item.get('paymentStatus','')).lower()=='paid' and item.get('isComplete') is True
    group=infer_group(title)
    org=str(item.get('gradingService','')).upper()
    grade=item.get('grade')
    conflict=False
    if org in ('PSA','CGC') and grade is not None:
        number=float(grade)
        if not math.isfinite(number):raise ValueError('历史评级无效')
        api_group=org+'-'+format(number,'g')
        conflict=group is not None and group!=api_group
        group=api_group
    category=str(item.get('category',''))
    foreign=bool(re.search(r'Japanese|German|French|Italian|Spanish|Portuguese|Korean|Chinese|Dutch',category,re.I))
    language='English' if re.search(r'\benglish\b|\beng\b|\ben\b',title,re.I) or re.search(r'\(English\)',category,re.I) else None
    # This catalog is the English 1999 Base Set. Foreign editions are rejected by identity_match.
    if not language and spec.get('catalog_id','').startswith('base1-') and re.search(r'\b1999\b',title):language='English'
    evidence_url=BASE+'/item/'+ident
    uuid=str(item.get('listingUuid',''))
    route={'WEEKLY':'weekly','PREMIER':'premier','FIXED':'buy-now'}.get(kind)
    url='https://www.fanaticscollect.com/'+route+'/'+uuid if route and re.fullmatch(r'[0-9a-f-]{36}',uuid) else evidence_url
    label=None
    if group and group.startswith('CGC-'):
        if re.search(r'\bpristine\b',title,re.I):label='pristine'
        elif re.search(r'\bgem\s+mint\b',title,re.I):label='legacy-gem-mint' if group=='CGC-9.5' else 'gem-mint'
    quantity=item.get('purchasedQuantity')
    row=dict(item_id='fanatics:'+ident,id='fanatics:'+ident+'@'+sold.isoformat(),title=title,
             sold_at=sold.isoformat(),amount=amount,currency='USD',shipping=None,group=group,label=label,
             source='fanatics-history',venue='Fanatics Collect',url=url,evidence_url=evidence_url,
             price_basis='fanatics_premium' if kind in ('WEEKLY','PREMIER') else 'fanatics_fixed' if kind=='FIXED' else 'fanatics_legacy',
             price_confirmed=paid,payment_status='Paid' if paid else str(item.get('paymentStatus') or 'unknown'),
             completed=item.get('isComplete') is True,language=language,foreign_language=foreign,catalog_id=spec.get('catalog_id'),
             sale_format='fixed' if kind=='FIXED' else 'auction',auction_type=kind,bids=0,best_offer=False,evidence_version=3,
             certificate=str(item.get('serial') or '')[:80],captured_at=now.isoformat(),checked_on=now.date().isoformat(),
             provenance_note='官方公开历史接口自动查询；'+('来源标记已付款' if paid else '未确认已付款，不参与价格计算'),
             source_quantity=quantity,grade_conflict=conflict)
    row['status'],row['reason']=classify(row,spec)
    return row
