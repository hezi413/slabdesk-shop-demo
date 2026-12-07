"""Conservative sold-listing normalization and comparable-price calculations."""
import datetime as dt
import math
import re
import statistics
from collections import Counter
from html.parser import HTMLParser
from market.languages import detected, language
from urllib.parse import urlencode

UTC = dt.timezone.utc
CARDS = [
    dict(id="pikachu", name="梵高皮卡丘", en="Pikachu", number="085", edition="SV Black Star Promos · Grey Felt Hat · English", query="Pikachu grey felt hat 085", tokens=[r"pikachu", r"(?:grey|gray) felt hat|van gogh", r"\b0?85\b"]),
    dict(id="charizard", name="喷火龙", en="Charizard", number="004", edition="Base Set · 1st Edition Holo · English", query="Charizard 4/102 1st edition holo", tokens=[r"charizard", r"\b0?4\s*/\s*102\b", r"1st edition|first edition", r"holo"]),
    dict(id="blastoise", name="水箭龟", en="Blastoise", number="002", edition="Base Set · 1st Edition Holo · English", query="Blastoise 2/102 1st edition holo", tokens=[r"blastoise", r"\b0?2\s*/\s*102\b", r"1st edition|first edition", r"holo"]),
    dict(id="mewtwo", name="超梦", en="Mewtwo", number="010", edition="Base Set · 1st Edition Holo · English", query="Mewtwo 10/102 1st edition holo", tokens=[r"mewtwo", r"\b0?10\s*/\s*102\b", r"1st edition|first edition", r"holo"]),
]
GROUPS = ["raw-NM", "raw-LP", "raw-MP", "raw-HP", "raw-DMG", "raw-unknown"] + [f"{org}-{grade}" for org in ("PSA", "CGC") for grade in ("1", "1.5", "2", "2.5", "3", "3.5", "4", "4.5", "5", "5.5", "6", "6.5", "7", "7.5", "8", "8.5", "9", "9.5", "10")]
for card in CARDS[1:]:
    card["catalog_id"]="base1-"+card["en"].lower()+"-1st-en"
    # Sellers often use #2/#10 or omit Holo. Match catalog identity after reading.
    card["query"]=card["en"]+" base set 1st edition"

def search_url(card):
    return "https://www.ebay.com/sch/i.html?" + urlencode(dict(_nkw=card["query"], LH_Sold=1, LH_Complete=1, _sop=13, _ipg=60))

def iso(value):
    if not isinstance(value, str):
        raise ValueError("成交日期必须为 ISO 日期")
    try:
        result = dt.datetime.fromisoformat(value.replace("Z", "+00:00"))
    except ValueError:
        raise ValueError("成交日期必须为 ISO 日期")
    return result.replace(tzinfo=UTC) if result.tzinfo is None else result.astimezone(UTC)

def infer_group(title):
    if re.search(r"\b(?:PSA|CGC)[ -]*10\s*(?:potential|contender|candidate)\b|\b(?:potential|contender|candidate)\s+(?:PSA|CGC)[ -]*10\b",title,re.I):
        return None
    graded = re.search(r"\b(PSA|CGC)[ -]*(?:GEM\s*(?:MINT|MT)\s*|PRISTINE\s*|MINT\s*)?(10|[1-9](?:\.5)?)(?![\d.])\b", title, re.I)
    if graded:
        group = graded[1].upper() + "-" + graded[2]
        return group if group in GROUPS else None
    if re.search(r"\b(PSA|CGC|BGS|SGC|graded|slab|beckett|ACE)\b", title, re.I):
        return None
    condition_title=re.sub(r"\b\d+\s*HP\b", "", title,flags=re.I)
    for code, pattern in [("DMG", r"\bdamaged\b|\bDMG\b"), ("HP", r"heav(?:y|ily) played|\bHP\b"), ("MP", r"moderately played|\bMP\b"), ("LP", r"light(?:ly)? played|\bLP\b"), ("NM", r"near mint|\bNM\b")]:
        if re.search(pattern, condition_title, re.I):
            return "raw-" + code
    return "raw-unknown"

def sale_languages(row, card):
    legacy_year = row.get('source')=='fanatics-history' and 'category' not in row and card.get('catalog_id','').startswith('base1-')
    recorded = None if legacy_year else row.get('language')
    stated=detected(' '.join(filter(None,[row['title'],recorded,row.get('category'),row.get('set_name')])))
    title=row['title'].lower()
    if (row.get('source')=='fanatics-history' and (card.get('catalog_id') or '').startswith('base1-')
        and all(re.search(p,title) for p in (r'\b1999\b',r'\bbase set\b',r'\b(?:1st|first)[ -]+edition\b',r'\bshadowless\b'))
        and not re.search(r'(?:not|non|no)[ -]+shadowless',title)):
        stated.add('English')
    if re.search(r'\bSVP[ -]+EN\b',row.get('set_name') or '',re.I):stated.add('English')
    if (row.get('source')=='ebay-browser' and re.search(r'\bpikachu\b',title) and re.search(r'(?:grey|gray) felt hat',title)
        and re.search(r'#\s*0*85\b',title) and re.search(r'black star promo|\b2023\b.*van gogh',title)):
        stated.add('English')  # SVP EN 085, the Van Gogh Museum promo.
    return stated

def language_compatible(row,card):
    target=language(card['edition'])
    stated=sale_languages(row,card)
    if not target or stated-{target} or row.get('foreign_language'):
        return False,'卡牌語言不符或來源語言矛盾'
    if target!='Japanese' and re.search(r'[\u3040-\u30ff]',row['title']):return False,'請核對日文標記'
    return True,''

def identity_match(row, card):
    """Return catalog/grade compatibility separately from price eligibility."""
    title = row["title"].lower()
    if re.search(r"\b(lot|bundle|proxy|replica|reprint|fake|digital|jumbo|oversized|metal|custom|signed|autograph|box only|case only|empty|pack)\b|\b(?:[2-9]|\d{2,})\s*(?:cards|pcs)\b|\bx[2-9]\b", title):
        return False, "组合、其他语言或非目标商品"
    valid,reason=language_compatible(row,card)
    if not valid:return False,reason
    if card.get("catalog_id","").startswith("base1-"):
        name=re.escape(card['en'].lower())
        if re.search(r"\b(?:no|not|without)\s+"+name+r"\b",title):
            return False,"标题明确否定目标卡名"
        if sum(bool(re.search(r"\b"+re.escape(c['en'].lower())+r"\b",title)) for c in CARDS)>1:
            return False,"标题包含多个卡名或比较关键词，目标不明确"
        number=int(card["number"].lstrip('#').split('/')[0])
        first=re.search(r"\b(?:1st|first)[ -]*(?:ed(?:ition)?\.?)\b",title)
        full_number=re.search(r"(?<!\d)0*"+str(number)+r"\s*/\s*102\b",title)
        base=re.search(r"\bbase\s+set\b",title)
        conflicts=any(int(a)!=number or int(b)!=102 for a,b in re.findall(r"\b(\d+)\s*/\s*(\d+)\b",title))
        wrong_hash=any(int(n)!=number for n in re.findall(r"#\s*(\d+)\b",title))
        if not re.search(r"\b"+re.escape(card["en"].lower())+r"\b",title) or not first or not (full_number or base) or conflicts or wrong_hash:
            return False,"卡名、卡号或版本不匹配"
        if re.search(r"\bdark\b|team rocket|topps|classic|celebrat|anniversary|\b(?:19(?:9[0-8])|20\d\d)\b|1999[- /]+2000",title):
            return False,"闪卡或发行版本不匹配"
    else:
        if card.get('en')=='Pikachu' and 'grey felt hat' in card['edition'].lower() and any(int(n)!=85 for n in re.findall(r'#\s*(\d+)\b', title)):
            return False,'卡名、卡号或版本不匹配'
        number=re.fullmatch(r'(\d+)/(\d+)',str(card.get('number','')).lstrip('#'))
        if number and any((int(a),int(b))!=(int(number[1]),int(number[2])) for a,b in re.findall(r'\b(\d+)\s*/\s*(\d+)\b',title)):
            return False,'卡号或分母与目标系列不符'
        if not all(re.search(token, title) for token in card["tokens"]):return False, "卡名、卡号或版本不匹配"
    incompatible = [r"reverse", r"non[- ]?holo", r"unlimited", r"2nd edition", r"legendary collection", r"evolutions", r"base set 2", r"celebrations"]
    target = (card["query"]+" "+card["edition"]).lower()
    if any(re.search(p, title) and not re.search(p, target) for p in incompatible):
        return False, "闪卡或发行版本不匹配"
    if row["group"] is None:
        return False, "评级机构或分数不在当前范围"
    if card.get("group") and row["group"]!=card["group"]:
        return False,"卡况或评级分数不匹配"
    if card.get("label") and row.get("label")!=card["label"]:
        return False,"CGC 标签体系不匹配"
    return True,"标题身份候选匹配，语言与价格仍须核对"

def classify(row, card):
    if row.get('legacy_reference_only'):return 'excluded','原人工补录仅供档案核对；自动行情使用实时历史查询结果'
    if row.get('superseded_by'):return 'excluded','已被自动历史接口的同一拍品记录替代'
    matched,reason=identity_match(row,card)
    if not matched:return "excluded",reason
    title=row["title"].lower()
    disclosed = row.get("evidence_version")==3 and row.get("offer_disclosed") is True and row.get("sale_format")=="offer"
    if row.get("best_offer") and not disclosed:
        return "review", "议价金额未公开，展示标价不参与涨跌计算"
    if row.get('source')=='fanatics-history':
        if row.get('foreign_language'):return 'excluded','来源分类标记为其他语言'
        if row.get('grade_conflict'):return 'excluded','历史接口评级与标题冲突'
        if row.get('source_quantity') not in (None,0,1):return 'excluded','多张成交，不能当作单卡价格'
        if row.get('payment_status')!='Paid' or not row.get('completed'):
            return 'review','历史成交尚未确认已付款，不参与价格计算'
    if row.get('source')=='historical-archive' and row.get('archive_verified'):
        if row.get('catalog_id')!=card.get('catalog_id') or row.get('language')!='English':
            return 'excluded','历史档案身份与库存不符'
        return 'included','公开拍卖历史补录；'+row.get('provenance_note','付款状态未核实')
    auction = row.get("sale_format")=="auction" and row.get("bids",0)>0 and row.get("evidence_version",0)>=2
    fixed = row.get("sale_format")=="fixed" and row.get("evidence_version",0)>=2
    sold = row.get("evidence_version")==3 and row.get("sale_format")=="sold"
    if not row["price_confirmed"] and not (auction or fixed or sold or disclosed):
        return "review", "成交金额未核实；需要拍卖出价证据或人工核对，不能直接使用标价"
    if row.get("price_basis")=="displayed_conversion" and not (auction or fixed or sold or disclosed):
        return "review", "换算展示价缺少成交方式证据，不参与参考价计算"
    if row["group"] == "raw-unknown":
        return "review", "裸卡卡况未确认"
    if not sale_languages(row,card):
        return "review","成交語言待確認"
    if row["group"].startswith("CGC-") and not re.search(r"\bpristine\b|\bgem mint\b|\bmint\b", title):
        return "review", "CGC 标签等级需核对"
    if row["group"].startswith("CGC-") and not row.get("label"):
        return "review", "CGC 标签体系未确认"
    if row.get('source')=='fanatics-history':return 'included','官方公开历史成交；来源标记已付款；版本、语言、评级或卡况匹配'
    if sold or disclosed:return "included","同款已售参考；页面已注明成交金额，付款未核实"
    if auction or fixed:
        return "included", ("同款已结束拍卖参考价；" if auction else "同款已售一口价参考（无议价标记）；")+("HKD 换算展示口径，可能含汇率影响；" if row.get("price_basis")=="displayed_conversion" else "")+"不代表付款已核实"
    return "included", "标题条件匹配；卖家卡况描述未独立鉴定"

def diagnostics(rows,card,now=None):
    history=[r for r in rows if r.get('source')=='historical-archive']
    automatic=[r for r in rows if r.get('source')=='fanatics-history']
    rows=[r for r in rows if r.get('source') not in ('historical-archive','fanatics-history')]
    now=now or dt.datetime.now(UTC)
    candidates=[r for r in rows if identity_match(r,card)[0]]
    eligible=[r for r in candidates if r["status"]=="included"]
    return dict(read_records=len(rows),history_records=len(history),history_eligible=sum(r['status']=='included' for r in history),
                automatic_history_records=len(automatic),automatic_history_eligible=sum(r['status']=='included' for r in automatic),
                automatic_history_reasons=dict(Counter(r['reason'] for r in automatic)),identity_candidates=len(candidates),excluded=len(rows)-len(candidates),
                pending=sum(r["status"]=="review" for r in candidates),eligible=len(eligible),
                offer_pending=sum(r.get("best_offer",False) for r in candidates),
                recent_identity_candidates=sum(0<=(now-iso(r["sold_at"])).total_seconds()<14*86400 for r in candidates),
                reasons=dict(Counter(r["reason"] for r in rows)),
                scope="仅检查已读取的搜索结果，不能证明全站没有同款成交")

def normalize(item, card, source, now=None):
    now = now or dt.datetime.now(UTC)
    ident = str(item.get("item_id", ""))
    if not re.fullmatch(r"\d{9,15}", ident):
        raise ValueError("eBay item_id 格式无效")
    title = str(item.get("title", "")).strip()[:600]
    if not title:
        raise ValueError("缺少成交标题")
    try:
        amount = float(item["price"])
    except (KeyError, ValueError, TypeError):
        raise ValueError("成交价格无效")
    if not math.isfinite(amount) or amount <= 0:
        raise ValueError("成交价格须大于零")
    sold = iso(item.get("last_sold"))
    if sold > now + dt.timedelta(minutes=5):
        raise ValueError("成交日期在未来")
    currency = str(item.get("currency", "USD")).upper()
    if not re.fullmatch(r"[A-Z]{3}",currency):
        raise ValueError("请提供明确的三位币种代码")
    shipping = item.get("shipping_cost")
    if shipping is not None:
        shipping = float(shipping)
        if not math.isfinite(shipping) or shipping < 0:
            raise ValueError("运费无效")
    row = dict(item_id=ident, title=title, amount=amount, currency=currency, shipping=shipping,
               sold_at=sold.isoformat(), url="https://www.ebay.com/itm/"+ident,
               group=infer_group(title), price_confirmed=item.get("price_confirmed") is True,
               label=item.get("label") if item.get("label") in ("pristine", "gem-mint", "legacy-perfect", "legacy-gem-mint") else None,
               source=source)
    photo=item.get("seller_image")
    if source=="ebay-browser" and isinstance(photo,str) and re.fullmatch(r"https://i\.ebayimg\.com/(?:thumbs/)?images/g/[a-zA-Z0-9_.~-]+/s-l\d+\.(?:jpe?g|png|webp)(?:\.webp)?",photo):
        row["seller_image"]=photo
    row["price_basis"]="displayed_conversion" if currency=="HKD" or item.get("price_basis")=="displayed_conversion" else "item_price"
    row["evidence_version"]=item.get("evidence_version") if item.get("evidence_version") in (2,3) else 0
    row["offer_disclosed"]=item.get("offer_disclosed") is True
    row["sale_format"]=item.get("sale_format") if item.get("sale_format") in ("auction","fixed","sold","offer") else "unknown"
    bids=item.get("bids",0)
    row["bids"]=bids if isinstance(bids,int) and not isinstance(bids,bool) and 0<=bids<=100000 else 0
    row["best_offer"]=item.get("best_offer") is True
    row["captured_at"]=now.isoformat()
    if not row["label"] and row["group"] and row["group"].startswith("CGC-"):
        if re.search(r"\bpristine\b",title,re.I):row["label"]="pristine"
        elif re.search(r"\bgem\s+mint\b",title,re.I):row["label"]="legacy-gem-mint" if row["group"]=="CGC-9.5" else "gem-mint"
    row["status"], row["reason"] = classify(row, card)
    return row

def summarize(rows, now=None, threshold=5, series_key=None):
    now = now or dt.datetime.now(UTC)
    eligible = [r for r in rows if r["status"] == "included" and (r.get("price_basis")!="displayed_conversion" or (r.get("evidence_version")==3 and (r.get("sale_format")=="sold" or r.get("offer_disclosed") and r.get("sale_format")=="offer")) or (not r.get('best_offer') and r.get("evidence_version",0)>=2 and (r.get('sale_format')=='fixed' or (r.get('sale_format')=='auction' and r.get('bids',0)>0))))]
    groups={}
    for row in eligible:groups.setdefault((row["currency"],row.get("price_basis","item_price")),[]).append(row)
    if series_key is None:
        series=[summarize(group,now,threshold,key) for key,group in groups.items()]
        result=max(series,key=lambda s:(s['current_date'] or '',s["currency"]=="USD")) if series else summarize([],now,threshold,("USD","item_price"))
        return {**result,"latest":max(eligible,key=lambda r:r["sold_at"],default=None),"series":[{k:v for k,v in s.items() if k not in ("latest","series")} for s in series]}
    eligible=[r for r in eligible if (r["currency"],r.get("price_basis","item_price"))==series_key]
    by_date={}
    for r in eligible:by_date.setdefault(r['sold_at'][:10],[]).append(r)
    dates=sorted(by_date,reverse=True)
    current_rows=by_date[dates[0]] if dates else []
    previous_rows=by_date[dates[1]] if len(dates)>1 else []
    current=statistics.median(r['amount'] for r in current_rows) if current_rows else None
    previous=statistics.median(r['amount'] for r in previous_rows) if previous_rows else None
    change=(current/previous-1)*100 if previous is not None else None
    reference_key='|'.join(sorted(r.get('id',r['item_id']+'@'+r['sold_at'])+':'+str(r['amount'])+':'+r['currency']+':'+r.get('price_basis','item_price') for r in current_rows))
    return dict(current=current, previous=previous, current_count=len(current_rows), previous_count=len(previous_rows),
                change=change, alert=change is not None and abs(change) >= threshold,
                currency=series_key[0],price_basis=series_key[1],
                basis_label={"displayed_conversion":"HKD 已售记录换算参考价（可能含汇率影响）",
                             "fanatics_premium":"Fanatics 历史拍卖参考价（含买家佣金，非 eBay）",
                             "fanatics_fixed":"Fanatics 历史一口价（USD，不含买家拍卖佣金）",
                             "fanatics_legacy":"Fanatics / PWCC 旧拍卖金额（佣金口径未核实）",
                             "alt_reported":"Alt 历史 Sold 参考价（佣金未单独核实，非 eBay）"}.get(series_key[1],series_key[0]+" 最新成交参考价"),
                status="ready" if current is not None else "no_price",minimum_per_period=1,
                current_date=dates[0] if dates else None,previous_date=dates[1] if len(dates)>1 else None,
                age_days=max(0,(now.date()-iso(current_rows[0]['sold_at']).date()).days) if current_rows else None,
                reference_key=reference_key,
                current_sources=[{k:r.get(k) for k in ('url','source','venue','payment_status','provenance_note','certificate','checked_on','evidence_url')} for r in current_rows],
                latest=max(eligible, key=lambda r:r["sold_at"]) if eligible else None)

class SoldHTML(HTMLParser):
    """Read visible sold result cards. Unknown/changed markup fails closed."""
    def __init__(self):
        super().__init__(); self.rows=[]; self.current=None; self.depth=0; self.fields=[]

    def handle_starttag(self, tag, attrs):
        a=dict(attrs); classes=a.get("class", "").split()
        if self.current is None and tag in ("li", "div") and ("s-item" in classes or "s-card" in classes):
            self.current={"text": [], "links": []}; self.depth=1
        elif self.current is not None and tag not in ("img", "br", "hr", "input", "meta", "link", "source", "wbr"):
            self.depth+=1
        if self.current is not None:
            if tag == "a" and "/itm/" in a.get("href", ""):
                self.current["links"].append(a["href"])
            # Field markers also handle nested spans in both eBay result layouts.
            for field, pat in [("title", r"(?:s-item__title|s-card__title)"), ("price", r"(?:s-item__price|s-card__price)")]:
                if re.search(pat, a.get("class", "")):
                    self.fields.append((self.depth, field)); self.current.setdefault(field, [])

    def handle_data(self, text):
        if self.current is not None and text.strip():
            self.current["text"].append(text.strip())
            for _, field in self.fields:
                self.current[field].append(text.strip())

    def handle_endtag(self, tag):
        if self.current is None or tag in ("img", "br", "hr", "input", "meta", "link", "source", "wbr"):
            return
        self.fields=[f for f in self.fields if f[0] < self.depth]
        self.depth-=1
        if self.depth == 0:
            c=self.current; self.current=None
            text=" ".join(c["text"])
            ident=next((re.search(r"/itm/(?:[^/?]+/)?(\d{9,15})", l) for l in c["links"] if re.search(r"/itm/(?:[^/?]+/)?(\d{9,15})", l)), None)
            date=re.search(r"Sold\s+([A-Za-z]{3}\s+\d{1,2},?\s+\d{4})", text, re.I)
            price=" ".join(c.get("price", []))
            amount=re.fullmatch(r"(?:US\s*)?\$([\d,]+(?:\.\d{2})?)", price.strip())
            if ident and date and amount and c.get("title"):
                try:
                    sold=dt.datetime.strptime(date[1].replace(",", ""), "%b %d %Y").replace(tzinfo=UTC)
                except ValueError:
                    return
                self.rows.append(dict(item_id=ident[1], title=" ".join(c["title"]).removeprefix("New Listing").strip(),
                    price=float(amount[1].replace(",", "")), currency="USD", last_sold=sold.isoformat(),
                    price_confirmed=False))
