"""Loopback-only local UI + persisted daily sold-price tracking; stdlib only."""
import argparse
from contextlib import contextmanager
import datetime as dt
import hashlib
import json
import os
from pathlib import Path
import re
import sqlite3
import sys
import secrets
import threading
import time
import urllib.error
import urllib.request
from urllib.parse import urlsplit, urlencode
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from market.core import CARDS, GROUPS, UTC, SoldHTML, normalize, search_url, summarize, iso, classify, infer_group, diagnostics, identity_match, language_compatible
from market.languages import detected, language, strip_language
from market.fanatics import search_url as history_url, read_page as history_page, normalize_sale, query_for

ROOT = Path(__file__).resolve().parents[1]
DAY = 86400
SHOP_TZ=dt.timezone(dt.timedelta(hours=8))
def next_shop_day(now):
    local=dt.datetime.fromtimestamp(now,SHOP_TZ)
    return dt.datetime.combine(local.date()+dt.timedelta(days=1),dt.time(),SHOP_TZ).timestamp()

class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None

def fetch(url, headers=None):
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}), NoRedirect())
    req = urllib.request.Request(url, headers={"User-Agent":"SlabPilot/0.1 (local coursework price research)", "Accept-Language":"en-US,en;q=0.9", **(headers or {})})
    try:
        with opener.open(req, timeout=30) as response:
            payload=response.read(8_000_001)
            if len(payload)>8_000_000:
                raise ValueError("数据响应过大")
            return payload.decode("utf-8")
    except urllib.error.HTTPError as exc:
        raise ValueError(f"数据源返回 HTTP {exc.code}；未采集到新成交。请检查访问权限、额度或切换数据源。") from None
    except (OSError, urllib.error.URLError):
        raise ValueError("数据源连接失败或超时，保留上次成交记录。") from None

def identity_issues(english, number, edition, printed_name=""):
    issues=[]
    if not english.strip():
        issues.append("英文卡名未能辨識，請填寫英文卡名" if printed_name.strip() else "缺少英文卡名")
    if not number.strip():issues.append("缺少卡號")
    if not strip_language(edition):issues.append("缺少系列／版本")
    if not language(edition):
        marks=detected(edition)
        if len(marks)>1:issues.append("有多個語言標記，請選擇卡面語言")
        elif "Chinese" in marks:issues.append("請確認卡牌是繁體中文還是簡體中文")
        else:issues.append("卡面語言未確認，請選擇語言")
    return issues

def update_identity_error(spec,name,kind,group,label):
    issues=identity_issues(spec.get('en'),spec['number'],spec['edition'],name)
    if group not in GROUPS:issues.append("裸卡卡況未確認，請核對庫存資料" if kind=="raw" else "評級分數或評級公司無效，請核對庫存資料")
    if kind=="cgc" and label not in ("pristine","gem-mint","legacy-perfect","legacy-gem-mint"):
        issues.append("CGC 盒標等級無法識別，請重新選擇" if label else "缺少 CGC 盒標等級")
    if issues:spec["identity_error"]="；".join(issues)
    else:spec.pop("identity_error",None)

def inventory_spec(item):
    ident=str(item.get("id", ""))[:180]
    if not ident:
        raise ValueError("库存编号缺失")
    name=str(item.get("name", "")).strip()[:180]
    number=str(item.get("no") or item.get("cardNumber") or "").strip()[:60]
    edition=str(item.get("edition") or "").strip()[:300]
    known=next((c for c in CARDS if c["id"]==ident and (not edition or language(edition)=="English")), None)
    if not known:
        # Only resolve known identities when their complete edition agrees.
        for c in CARDS:
            if (c["en"].lower() in name.lower() or c["name"] in name) and number.lstrip("0").split("/")[0] == c["number"].lstrip("0") and language(edition)=="English":
                if c["id"]=="pikachu" and re.search(r"felt|gogh|灰毡|梵高", name+edition, re.I): known=c
                elif re.search(r"1st|first|初版", edition, re.I) and re.search(r"base set", edition, re.I): known=c
    if known:
        spec={**known, "tokens":list(known["tokens"])}
    else:
        english=re.sub(r"[^A-Za-z0-9 .'-]", " ", name).strip()
        normalized_number=number.lstrip("#").strip()
        words=re.findall(r"[A-Za-z0-9]+", strip_language(edition).lower())
        tokens=[re.escape(w) for w in english.lower().split() if len(w)>2]
        numeric=re.fullmatch(r'(\d+)/(\d+)',normalized_number)
        if numeric:tokens.append(r'(?<!\d)0*'+str(int(numeric[1]))+r'(?:\s*/\s*0*'+str(int(numeric[2]))+r')?(?!\d)')
        elif normalized_number:tokens.append(r"(?<!\d)"+re.escape(normalized_number.lower())+r"(?!\d)")
        tokens += [r"\b"+re.escape(w)+r"\b" for w in words if w not in ("english", "eng", "pokemon", "pok", "mon", "holo")]
        spec=dict(name=name, en=english, number=number, edition=edition, query=" ".join(filter(None,[english,number,edition])), tokens=tokens)
        if english and re.search(r'\bbase set\b',edition,re.I) and re.search(r'\b(?:1st|first)[ -]*edition\b',edition,re.I) and re.search(r'\benglish\b',edition,re.I) and re.fullmatch(r'\d+(?:/102)?',number):
            spec['catalog_id']='base1-'+english.lower().replace(' ','-')+'-1st-en'
            spec['query']=english+' base set 1st edition'
    grade=str(item.get("grade", ""))
    kind=item.get("kind", "")
    if kind=="raw": group="raw-"+str(item.get("condition") or grade)
    else: group=grade.replace(" ", "-")
    label=str(item.get("designation", "")).strip().lower() if kind=="cgc" else ""
    label={"gem mint":"gem-mint", "perfect":"legacy-perfect", "pristine":"pristine", "gem-mint":"gem-mint"}.get(label,label)
    update_identity_error(spec,name,kind,group,label)
    # Queries contain no certificate, inventory id or shop price.
    spec["group"]=group; spec["label"]=label
    if not group.startswith("raw-"):spec["query"]+=" "+group.replace("-"," ")+(" "+label.replace("-"," ") if label else "")
    fingerprint=json.dumps([spec.get("en",name).lower(),spec["number"].lower(),spec["edition"].lower(),group,label], ensure_ascii=False)
    spec["id"]=hashlib.sha256(fingerprint.encode()).hexdigest()[:20]
    spec["stock_id"]=ident
    return spec

class Market:
    def __init__(self, db_path):
        self.db_path=db_path; self.lock=threading.RLock(); self.busy=set();self.bridge_seen=None
        token_path=db_path.parent/"browser-pairing.txt"
        self.api_key=os.environ.get("COMPSAPI_KEY", ""); self.stopping=threading.Event()
        self.cloud_path=db_path.parent/'cloud-link.json'
        try:self.cloud_config=json.loads(self.cloud_path.read_text(encoding='utf8')) if self.cloud_path.exists() else None
        except (ValueError,OSError):self.cloud_config=None
        self.cloud_seen=None
        db_path.parent.mkdir(parents=True,exist_ok=True)
        self.browser_token=token_path.read_text().strip() if token_path.exists() else secrets.token_urlsafe(32)
        if not token_path.exists():token_path.write_text(self.browser_token,encoding="utf-8")
        with self.db() as db:
            db.executescript('''
              CREATE TABLE IF NOT EXISTS watches(id TEXT PRIMARY KEY, spec TEXT NOT NULL, active INTEGER DEFAULT 1, last_attempt REAL, last_success REAL, next_run REAL NOT NULL, message TEXT NOT NULL DEFAULT '等待首次采集', count INTEGER DEFAULT 1);
              CREATE TABLE IF NOT EXISTS sales(watch TEXT, item TEXT, sold TEXT, data TEXT NOT NULL, PRIMARY KEY(watch,item,sold));
              CREATE TABLE IF NOT EXISTS fx_rates(currency TEXT, day TEXT, data TEXT NOT NULL, PRIMARY KEY(currency,day));
              CREATE TABLE IF NOT EXISTS settings(id INTEGER PRIMARY KEY, data TEXT NOT NULL);
              CREATE TABLE IF NOT EXISTS jobs(id INTEGER PRIMARY KEY AUTOINCREMENT, watch TEXT, started REAL, finished REAL, status TEXT, message TEXT);
              CREATE TABLE IF NOT EXISTS guard(id INTEGER PRIMARY KEY, paused INTEGER DEFAULT 0, reason TEXT DEFAULT '', last_request REAL DEFAULT 0);
              CREATE TABLE IF NOT EXISTS pages(job INTEGER PRIMARY KEY, data TEXT NOT NULL);
              CREATE TABLE IF NOT EXISTS history_tasks(watch TEXT PRIMARY KEY, last_attempt REAL, last_success REAL,
                next_run REAL NOT NULL, cursor INTEGER DEFAULT 0, status TEXT DEFAULT 'pending',
                message TEXT DEFAULT '等待自动查询历史成交', total INTEGER, read_count INTEGER DEFAULT 0, query TEXT);
              INSERT OR IGNORE INTO guard(id) VALUES(1);
            ''')
            stored=db.execute("SELECT data FROM settings WHERE id=1").fetchone()
            self.settings=json.loads(stored[0]) if stored else dict(provider="ebay", daily=True, usd_hkd=None)
            self.settings.setdefault('history_enabled',True)
            if db.execute("SELECT 1 FROM history_tasks WHERE status='running'").fetchone():
                db.execute("UPDATE jobs SET status='error',finished=?,message='历史任务中断；需人工检查后恢复' WHERE status='running' AND message='官方历史成交自动查询'",(time.time(),))
                db.execute("UPDATE history_tasks SET status='error',message='历史任务中断，需检查后恢复' WHERE status='running'")
                db.execute("UPDATE guard SET paused=1,reason='历史查询任务中断；需人工检查后恢复' WHERE id=1")
        self.refresh_matches()
        self.queue_history()

    def queue_history(self, ident=None, force=False):
        with self.lock,self.db() as db:
            watches=db.execute('SELECT id FROM watches WHERE active=1'+(' AND id=?' if ident else ''),(ident,) if ident else ()).fetchall()
            if ident and not watches:raise ValueError('跟踪任务不存在')
            for watch in watches:
                db.execute('INSERT OR IGNORE INTO history_tasks(watch,next_run) VALUES(?,?)',(watch['id'],time.time()))
                if force:
                    db.execute("UPDATE history_tasks SET next_run=0,cursor=0,status='pending',read_count=0,message='已排队重新查询历史成交' WHERE watch=? AND status!='running'",(watch['id'],))

    def refresh_matches(self):
        """Recheck stored evidence after rule fixes, preserving owner review and schedules."""
        with self.lock,self.db() as db:
            for watch in db.execute("SELECT id,spec FROM watches").fetchall():
                spec=json.loads(watch['spec'])
                known=next((c for c in CARDS if c['en']==spec.get('en') and c['edition']==spec.get('edition')),None)
                if known and not spec.get('identity_override'):
                    for field in ('tokens','query','catalog_id'):
                        if field in known:spec[field]=known[field]
                    if not spec['group'].startswith('raw-'):
                        spec['query']+=' '+spec['group'].replace('-',' ')+(' '+spec['label'].replace('-',' ') if spec.get('label') else '')
                    db.execute("UPDATE watches SET spec=? WHERE id=?",(json.dumps(spec,ensure_ascii=False),watch['id']))
                elif spec.get('en') and spec.get('group'):
                    group=spec['group']
                    rebuilt=inventory_spec(dict(id='rule-refresh',name=spec['en'],no=spec['number'],edition=spec['edition'],kind='raw' if group.startswith('raw-') else group.split('-')[0].lower(),grade=group.replace('-',' '),condition=group[4:] if group.startswith('raw-') else '',designation=spec.get('label')))
                    for field in ('tokens','query','catalog_id','identity_error'):
                        if field in rebuilt:spec[field]=rebuilt[field]
                        else:spec.pop(field,None)
                    db.execute('UPDATE watches SET spec=? WHERE id=?',(json.dumps(spec,ensure_ascii=False),watch['id']))
                group=spec.get('group','')
                update_identity_error(spec,spec.get('name',''),'raw' if group.startswith('raw-') else group.split('-')[0].lower(),group,spec.get('label',''))
                db.execute("UPDATE watches SET spec=? WHERE id=?",(json.dumps(spec,ensure_ascii=False),watch['id']))
                if spec.get('identity_error'):
                    db.execute("UPDATE history_tasks SET message=? WHERE watch=? AND status='identity'",(spec['identity_error'],watch['id']))
                else:
                    db.execute("UPDATE history_tasks SET status='pending',message='匹配資料已核對，歷史查詢已排隊',cursor=0,next_run=0 WHERE watch=? AND status='identity'",(watch['id'],))
                    if json.loads(watch['spec']).get('identity_error'):
                        db.execute("UPDATE watches SET message='匹配資料已核對，等候採集',next_run=0 WHERE id=?",(watch['id'],))
                for record in db.execute("SELECT item,sold,data FROM sales WHERE watch=?",(watch['id'],)).fetchall():
                    row=json.loads(record['data'])
                    if row.get('reason')=='店主人工核对':continue
                    row['group']=infer_group(row['title'])
                    row['status'],row['reason']=classify(row,spec)
                    db.execute("UPDATE sales SET data=? WHERE watch=? AND item=? AND sold=?",(json.dumps(row,ensure_ascii=False),watch['id'],record['item'],record['sold']))

    @contextmanager
    def db(self):
        db=sqlite3.connect(self.db_path, timeout=20); db.row_factory=sqlite3.Row
        try:
            with db:yield db
        finally:db.close()

    def config(self, data):
        provider=data.get("provider")
        if provider not in ("ebay", "compsapi", "browser"): raise ValueError("数据源无效")
        rate=data.get("usd_hkd")
        if rate is not None:
            rate=float(rate)
            if not 1 < rate < 20: raise ValueError("请输入有效的 USD/HKD 汇率")
        key=data.get("api_key")
        with self.lock:
            changed=provider!=self.settings["provider"] or bool(isinstance(key,str) and key.strip())
            if isinstance(key,str) and key.strip(): self.api_key=key.strip()
            if data.get("clear_key"): self.api_key=""
            self.settings=dict(provider=provider,daily=data.get("daily") is True,usd_hkd=rate,browser_once=data.get("browser_once",True) is True,
                               history_enabled=data.get('history_enabled',self.settings.get('history_enabled',True)) is True)
            with self.db() as db:
                db.execute("INSERT OR REPLACE INTO settings VALUES(1,?)", (json.dumps(self.settings),))
                if changed:db.execute("UPDATE watches SET next_run=? WHERE active=1 AND last_success IS NULL",(time.time(),))

    def sync(self, inventory, identity_overrides=()):
        if not isinstance(inventory,list) or len(inventory)>1000: raise ValueError("库存格式或数量无效")
        grouped={}
        for item in inventory:
            if not isinstance(item,dict): raise ValueError("库存格式无效")
            spec=inventory_spec(item)
            if spec["id"] not in grouped: grouped[spec["id"]]=[spec,[]]
            grouped[spec["id"]][1].append(spec["stock_id"])
        with self.lock, self.db() as db:
            db.execute("UPDATE watches SET active=0")
            for ident,(spec,stock_ids) in grouped.items():
                existing=db.execute("SELECT spec FROM watches WHERE id=?",(ident,)).fetchone()
                if existing:
                    saved=json.loads(existing[0])
                    if saved.get("identity_override"):spec=saved
                spec["stock_ids"]=stock_ids
                db.execute("INSERT INTO watches(id,spec,next_run,count) VALUES(?,?,?,?) ON CONFLICT(id) DO UPDATE SET spec=excluded.spec,active=1,count=excluded.count", (ident,json.dumps(spec,ensure_ascii=False),time.time(),len(stock_ids)))
        for override in identity_overrides:
            ident = override["id"]
            if ident not in grouped:
                continue
            with self.lock, self.db() as db:
                spec = json.loads(db.execute("SELECT spec FROM watches WHERE id=?", (ident,)).fetchone()[0])
            if override["group"] != spec["group"]:
                continue
            fields = (("english_name", "en"), ("number", "number"), ("edition", "edition"), ("label", "label"))
            if not spec.get("identity_error") and all((override.get(k) or "") == (spec.get(v) or "") for k,v in fields):
                continue
            try:
                self.identity(ident, override)
            except ValueError:
                # A busy watch or invalid correction must not block the other inventory tasks.
                continue
        self.queue_history()

    def identity(self, ident, data):
        name=str(data.get("english_name", "")).strip()
        number=str(data.get("number", "")).strip()
        edition=str(data.get("edition", "")).strip()
        issues=identity_issues(name,number,edition)
        if name and not re.fullmatch(r"[A-Za-z0-9 .'-]{2,120}",name):
            issues.append("英文卡名格式無效，請使用 2 至 120 個英文字母、數字、空格或 . ' -")
        if number and not re.fullmatch(r"[A-Za-z0-9/ -]{1,40}",number):
            issues.append("卡號格式無效，請核對卡面印刷的編號（例如 79/110）")
        if edition and not 5<len(edition)<=180:
            issues.append("系列／版本與語言合計長度須為 6 至 180 個字元")
        with self.lock,self.db() as db:
            if ident in self.busy:raise ValueError("采集中，请完成后再修改匹配资料")
            watch=db.execute("SELECT spec FROM watches WHERE id=?",(ident,)).fetchone()
            if not watch:raise ValueError("任务不存在")
            old=json.loads(watch[0]);group=old["group"]
            if group not in GROUPS:issues.append("請核對庫存中的裸卡卡況或評級")
            label=str(data.get("label") or "")
            if group.startswith("CGC-") and label not in ("pristine","gem-mint","legacy-perfect","legacy-gem-mint"):
                issues.append("CGC 盒標等級無法識別，請重新選擇" if label else "缺少 CGC 盒標等級")
            if issues:raise ValueError("；".join(issues))
            spec=inventory_spec(dict(id="manual-identity",name=name,no=number,edition=edition,kind="raw" if group.startswith("raw-") else group.split("-")[0].lower(),grade=group.replace("-"," "),condition=group[4:] if group.startswith("raw-") else "",designation=label))
            if spec.get("identity_error"):raise ValueError(spec["identity_error"])
            spec.update(id=ident,name=old["name"],stock_ids=old["stock_ids"],stock_id=old["stock_id"],identity_override=True)
            # Old matches must be reclassified against the corrected identity.
            from market.core import classify
            for record in db.execute("SELECT item,sold,data FROM sales WHERE watch=?",(ident,)).fetchall():
                row=json.loads(record["data"]);row["status"],row["reason"]=classify(row,spec)
                row.pop("verified_at",None)
                db.execute("UPDATE sales SET data=? WHERE watch=? AND item=? AND sold=?",(json.dumps(row,ensure_ascii=False),ident,record["item"],record["sold"]))
            db.execute("UPDATE watches SET spec=?,last_success=NULL,next_run=?,message='匹配资料已更新，等待重新采集' WHERE id=?",(json.dumps(spec,ensure_ascii=False),time.time(),ident))
        self.queue_history(ident,True)

    def fx_rate(self, currency, day):
        sold = dt.date.fromisoformat(day)
        if sold > dt.datetime.now(dt.timezone.utc).date():
            raise ValueError("future sale date")
        with self.db() as db:
            row = db.execute("SELECT data FROM fx_rates WHERE currency=? AND day=?", (currency, day)).fetchone()
        if row:
            return json.loads(row[0])
        start = (sold - dt.timedelta(days=7)).isoformat()
        data = json.loads(fetch(f"https://api.frankfurter.dev/v2/rates?base={currency}&quotes=HKD&from={start}&to={day}"))
        rates = [r for r in data if r.get("base")==currency and r.get("quote")=="HKD"
                 and start <= r.get("date","") <= day and isinstance(r.get("rate"),(float,int)) and 0 < r["rate"] < float("inf")]
        if not rates:
            raise ValueError("historical rate unavailable")
        fx = max(rates, key=lambda r:r["date"])
        with self.db() as db:
            db.execute("INSERT OR IGNORE INTO fx_rates VALUES(?,?,?)", (currency,day,json.dumps(fx)))
            return json.loads(db.execute("SELECT data FROM fx_rates WHERE currency=? AND day=?", (currency,day)).fetchone()[0])

    def rows(self, watch):
        with self.db() as db:
            return [json.loads(r[0]) for r in db.execute("SELECT data FROM sales WHERE watch=? ORDER BY sold DESC",(watch,))]

    def snapshot(self, legacy=False):
        with self.lock, self.db() as db:
            watches=[]
            for w in db.execute("SELECT * FROM watches WHERE active=1 ORDER BY rowid"):
                spec=json.loads(w["spec"]); rows=self.rows(w["id"])
                if legacy:rows=[r for r in rows if r["currency"] in ("USD","HKD")]
                # CGC label designations are separate comparables, never blend gold Pristine with Gem Mint.
                comparable=[r for r in rows if r["group"]==spec["group"] and (not spec["group"].startswith("CGC-") or r.get("label")==spec["label"])]
                summary=summarize(comparable)
                fresh=bool(w["last_success"] and time.time()-w["last_success"]<DAY*1.5)
                # Last check age and last sale age are different: retain old prices and moves.
                candidates=[r for r in comparable if r['status']=='review' and identity_match(r,spec)[0]]
                pending_latest=max(candidates,key=lambda r:r['sold_at']) if candidates else None
                coverage=db.execute("SELECT p.data FROM pages p JOIN jobs j ON j.id=p.job WHERE j.watch=? ORDER BY j.id DESC LIMIT 1",(w['id'],)).fetchone()
                history=db.execute('SELECT * FROM history_tasks WHERE watch=?',(w['id'],)).fetchone()
                watches.append(dict(id=w["id"],spec=spec,count=w["count"],last_attempt=w["last_attempt"],last_success=w["last_success"],next_run=w["next_run"],message=w["message"],busy=w["id"] in self.busy,summary=summary,fresh=fresh,records=len(rows),review=sum(r["status"]=="review" for r in comparable),diagnostics=diagnostics(rows,spec),coverage=json.loads(coverage[0]) if coverage else None,pending_latest=pending_latest,history=dict(history) if history else None))
            jobs=[dict(j) for j in db.execute("SELECT * FROM jobs ORDER BY id DESC LIMIT 20")]
            protection=dict(db.execute("SELECT * FROM guard WHERE id=1").fetchone())
            recent=[r[0] for r in db.execute("SELECT started FROM jobs WHERE started>? ORDER BY started",(time.time()-DAY,))]
            protection["requests_24h"]=len(recent)
            protection["next_allowed"]=protection["last_request"]+180
            return dict(settings={**self.settings,"has_key":bool(self.api_key)},guard=protection,watches=watches,jobs=jobs,server_time=time.time(),bridge=dict(last_seen=self.bridge_seen,connected=bool(self.bridge_seen and time.time()-self.bridge_seen<720)))

    def pause(self, reason):
        with self.lock,self.db() as db:
            db.execute("UPDATE guard SET paused=1,reason=? WHERE id=1",(reason[:400],))

    def daily_open(self):
        """Opening the shop queues unchecked variants once per Shanghai calendar date."""
        with self.lock,self.db() as db:
            if not self.settings['daily']:return
            now=time.time();start=next_shop_day(now)-DAY
            db.execute("UPDATE watches SET next_run=? WHERE active=1 AND COALESCE(last_attempt,0)<? AND next_run>?",(now,start,now))
            db.execute("UPDATE history_tasks SET next_run=?,cursor=0,read_count=0,status='pending',message='今日历史成交更新已排队' WHERE watch IN (SELECT id FROM watches WHERE active=1) AND COALESCE(last_attempt,0)<? AND next_run>? AND status!='running'",(now,start,now))

    def resume(self):
        with self.lock,self.db() as db:
            db.execute("UPDATE guard SET paused=0,reason='' WHERE id=1")
            db.execute("UPDATE jobs SET status='error',finished=?,message='人工检查后结束中断任务' WHERE status='browser-running'",(time.time(),))

    def reserve(self, db):
        guard=db.execute("SELECT * FROM guard WHERE id=1").fetchone()
        if guard["paused"]:raise ValueError("全局采集已暂停："+guard["reason"])
        if time.time()-guard["last_request"]<180:raise ValueError("采集间隔至少 3 分钟；请稍后再试")
        db.execute("UPDATE guard SET last_request=? WHERE id=1",(time.time(),))

    def claim_browser(self):
        with self.lock,self.db() as db:
            self.bridge_seen=time.time()
            if self.busy:return None
            if self.settings["provider"]!="browser" or not self.settings["daily"]:return None
            running=db.execute("SELECT * FROM jobs WHERE status='browser-running' LIMIT 1").fetchone()
            if running:
                if time.time()-running["started"]>600:
                    db.execute("UPDATE guard SET paused=1,reason='浏览器任务中断；需人工检查后恢复' WHERE id=1")
                    db.execute("UPDATE jobs SET status='error',finished=?,message='浏览器任务中断' WHERE id=?",(time.time(),running["id"]))
                return None
            watch=db.execute("SELECT * FROM watches WHERE active=1 AND next_run<=? ORDER BY next_run LIMIT 1",(time.time(),)).fetchone()
            if not watch:return None
            spec=json.loads(watch["spec"])
            if spec.get("identity_error"):
                db.execute("UPDATE watches SET message=?,next_run=? WHERE id=?",(spec["identity_error"],time.time()+DAY,watch["id"]));return None
            try:self.reserve(db)
            except ValueError as exc:
                db.execute("UPDATE watches SET message=? WHERE id=?",(str(exc),watch["id"]))
                return None
            now=time.time()
            job=db.execute("INSERT INTO jobs(watch,started,status,message) VALUES(?,?,'browser-running','浏览器采集执行中')",(watch["id"],now)).lastrowid
            db.execute("UPDATE watches SET last_attempt=?,next_run=?,message='浏览器采集执行中' WHERE id=?",(now,next_shop_day(now),watch["id"]))
            return dict(job=job,id=watch["id"],url=search_url(spec))

    def finish_browser(self, data):
        with self.lock,self.db() as db:
            job=db.execute("SELECT * FROM jobs WHERE id=? AND status='browser-running'",(data.get("job"),)).fetchone()
            if not job:raise ValueError("浏览器任务已结束或不存在")
            if time.time()-job["started"]>600:raise ValueError("浏览器任务已过期")
            error=data.get("error")
            rows=data.get("items")
            if not error and (not isinstance(rows,list) or not 0<len(rows)<=60):error="未取得可验证的首屏成交；需人工检查页面"
            if error:
                message="浏览器采集暂停："+str(error)[:250]
                db.execute("UPDATE guard SET paused=1,reason=? WHERE id=1",(message,))
                db.execute("UPDATE watches SET message=? WHERE id=?",(message,job["watch"]))
                db.execute("UPDATE jobs SET status='error',finished=?,message=? WHERE id=?",(time.time(),message,job["id"]));return
            meta=data.get('meta')
            if isinstance(meta,dict):
                count=meta.get('result_count')
                safe=dict(result_count=count if type(count) is int and 0<=count<=1000000 else None,
                          related_results=meta.get('related_results') is True,read_records=len(rows))
                if 'photo_count' in meta:safe['photo_count']=sum(bool(isinstance(r,dict) and r.get('seller_image')) for r in rows)
                db.execute("INSERT OR REPLACE INTO pages VALUES(?,?)",(job['id'],json.dumps(safe)))
        added,invalid=self.ingest(job["watch"],rows,"ebay-browser")
        with self.lock,self.db() as db:
            if invalid==len(rows):
                message="浏览器返回记录全部无效，已暂停；需要人工检查币种、日期和页面结构"
                db.execute("UPDATE guard SET paused=1,reason=? WHERE id=1",(message,))
                db.execute("UPDATE jobs SET status='error',finished=?,message=? WHERE id=?",(time.time(),message,job["id"]));return
            message=f"已读取浏览器首屏 {len(rows)} 笔，新增 {added} 笔，无效 {invalid} 笔；展示价与议价记录待核实。"
            db.execute("UPDATE watches SET last_success=?,message=? WHERE id=?",(time.time(),message,job["watch"]))
            db.execute("UPDATE jobs SET status='success',finished=?,message=? WHERE id=?",(time.time(),message,job["id"]))
            if self.settings.get("browser_once",True):db.execute("UPDATE guard SET paused=1,reason='单次浏览器验证已结束；自动采集保持暂停，需人工确认后才继续' WHERE id=1")

    def collect(self, ident, force=False):
        with self.lock, self.db() as db:
            watch=db.execute("SELECT * FROM watches WHERE id=? AND active=1",(ident,)).fetchone()
            if not watch: raise ValueError("跟踪任务不存在")
            if ident in self.busy: return
            if self.settings["provider"]=="browser":
                if force:db.execute("UPDATE watches SET next_run=0 WHERE id=?",(ident,))
                return
            self.reserve(db)
            if force and watch["last_attempt"] and time.time()-watch["last_attempt"]<60: raise ValueError("请等待 60 秒再重试，避免重复请求")
            self.busy.add(ident)
        threading.Thread(target=self._collect,args=(dict(watch),),daemon=True).start()

    def _collect(self, watch):
        ident=watch["id"]; spec=json.loads(watch["spec"]); now=time.time()
        with self.lock:
            provider=self.settings["provider"]; api_key=self.api_key
        with self.db() as db:
            job=db.execute("INSERT INTO jobs(watch,started,status,message) VALUES(?,?,'running','正在采集')",(ident,now)).lastrowid
            db.execute("UPDATE watches SET last_attempt=?,next_run=?,message='正在采集' WHERE id=?",(now,next_shop_day(now),ident))
        success=False
        try:
            if spec.get("identity_error"): raise ValueError(spec["identity_error"])
            if provider=="compsapi":
                if not api_key: raise ValueError("等待配置 CompsAPI 密钥；每日任务已保留")
                url="https://api.compsapi.com/v1/sold?"+urlencode(dict(q=spec["query"],days=30,size=240,page=1,site="US"))
                payload=json.loads(fetch(url,{"X-API-Key":api_key,"Accept":"application/json"}))
                items=payload.get("items")
                if not isinstance(items,list): raise ValueError("成交接口返回结构变化，未导入数据")
                # Actual-price claims are the provider's; preserve source for review.
                items=[{**x,"price_confirmed":True} for x in items if isinstance(x,dict)]
                more=payload.get("next_page")
            else:
                html=fetch(search_url(spec))
                if re.search(r"pardon our interruption|captcha|verify you|sign in to see|robot check",html,re.I):
                    raise ValueError("eBay 要求登录或验证；未绕过验证，未采集到新成交")
                parser=SoldHTML();parser.feed(html);items=parser.rows;more=True
                if not items: raise ValueError("未读到可验证的成交记录（可能需登录或页面结构变化）；不能视为零成交")
            added,invalid=self.ingest(ident,items,provider)
            message=f"采集完成：读取 {len(items)} 条，新增 {added} 条，无效 {invalid} 条。"+("仅首批结果，样本不完整。" if more else "")
            success=True
        except (ValueError, TypeError, KeyError, json.JSONDecodeError) as exc:
            message=str(exc)[:400]
            if re.search(r"HTTP (401|403|429)|登录|验证|captcha|challenge",message,re.I):self.pause(message)
        except Exception:
            message="采集发生异常，保留已有成交记录；请查看数据源设置。"
        finally:
            with self.lock, self.db() as db:
                db.execute("UPDATE watches SET message=?,last_success=CASE WHEN ? THEN ? ELSE last_success END WHERE id=?",(message,success,time.time(),ident))
                db.execute("UPDATE jobs SET finished=?,status=?,message=? WHERE id=?",(time.time(),"success" if success else "error",message,job))
                self.busy.discard(ident)

    def ingest(self, ident, items, source="import"):
        if not isinstance(items,list) or len(items)>5000: raise ValueError("最多导入 5000 笔 JSON 成交")
        with self.lock, self.db() as db:
            found=db.execute("SELECT spec FROM watches WHERE id=?",(ident,)).fetchone()
            if not found: raise ValueError("任务不存在")
            spec=json.loads(found[0]); added=invalid=0
            for item in items:
                try: row=normalize(item,spec,source)
                except (ValueError,TypeError,KeyError,OverflowError): invalid+=1;continue
                row["id"]=row["item_id"]+"@"+row["sold_at"]
                existing=db.execute("SELECT data FROM sales WHERE watch=? AND item=? AND sold=?",(ident,row["item_id"],row["sold_at"])).fetchone()
                if existing:
                    old=json.loads(existing[0])
                    improved_photo=row.get("seller_image") and row.get("seller_image")!=old.get("seller_image") and row["evidence_version"]>=old.get("evidence_version",0)
                    if old.get("reason")!="店主人工核对" and (improved_photo or row["evidence_version"]>old.get("evidence_version",0)):
                        db.execute("UPDATE sales SET data=? WHERE watch=? AND item=? AND sold=?",(json.dumps(row,ensure_ascii=False),ident,row["item_id"],row["sold_at"]))
                    continue
                db.execute("INSERT INTO sales VALUES(?,?,?,?)",(ident,row["item_id"],row["sold_at"],json.dumps(row,ensure_ascii=False)));added+=1
            return added,invalid

    def review(self, ident, sale_id, action, group, label=None):
        with self.lock,self.db() as db:
            for record in db.execute("SELECT item,sold,data FROM sales WHERE watch=?",(ident,)):
                row=json.loads(record["data"])
                if row["id"]!=sale_id: continue
                if action not in ("include","exclude"): raise ValueError("操作无效")
                if action=="include":
                    watch=db.execute("SELECT spec FROM watches WHERE id=?",(ident,)).fetchone()
                    valid,reason=language_compatible(row,json.loads(watch[0]))
                    if not valid:raise ValueError(reason)
                    if row.get("price_basis")=="displayed_conversion":raise ValueError("页面换算价不能直接确认为原币成交，请另行导入核实后的 USD 金额")
                    if group not in GROUPS or group=="raw-unknown": raise ValueError("请先确认卡况或评级")
                    if group.startswith("CGC-") and label not in ("pristine","gem-mint","legacy-perfect","legacy-gem-mint"): raise ValueError("请确认 CGC 标签体系")
                    row.update(group=group,label=label,price_confirmed=True)
                row.update(status="included" if action=="include" else "excluded",reason="店主人工核对",verified_at=dt.datetime.now(UTC).isoformat())
                db.execute("UPDATE sales SET data=? WHERE watch=? AND item=? AND sold=?",(json.dumps(row,ensure_ascii=False),ident,record["item"],record["sold"]));return
            raise ValueError("成交记录不存在")

    def claim_history(self):
        """One public search page per lease, sharing the eBay protection circuit."""
        with self.lock,self.db() as db:
            if self.cloud_config or not self.settings['daily'] or not self.settings.get('history_enabled',True) or self.busy:return None
            if db.execute("SELECT 1 FROM jobs WHERE status='browser-running'").fetchone():return None
            watch=db.execute('SELECT w.*,h.cursor,h.read_count,h.last_attempt AS history_last_attempt,h.query AS history_query FROM watches w JOIN history_tasks h ON h.watch=w.id WHERE w.active=1 AND h.next_run<=? ORDER BY h.next_run LIMIT 1',(time.time(),)).fetchone()
            if not watch:return None
            spec=json.loads(watch['spec'])
            if spec.get('identity_error'):
                db.execute("UPDATE history_tasks SET status='identity',message=?,next_run=? WHERE watch=?",(spec['identity_error'],next_shop_day(time.time()),watch['id']))
                return None
            try:self.reserve(db)
            except ValueError:return None
            now=time.time();ident=watch['id'];self.busy.add(ident)
            job=db.execute("INSERT INTO jobs(watch,started,status,message) VALUES(?,?,'running','官方历史成交自动查询')",(ident,now)).lastrowid
            db.execute("UPDATE history_tasks SET status='running',last_attempt=?,next_run=?,query=?,message='正在自动查询官方历史成交' WHERE watch=?",(now,next_shop_day(now),query_for(spec),ident))
            reset=not watch['history_last_attempt'] or watch['history_last_attempt']<next_shop_day(now)-DAY or watch['history_query']!=query_for(spec)
            return dict(job=job,id=ident,spec=spec,page=0 if reset else watch['cursor'],read_count=0 if reset else watch['read_count'])

    def run_history(self,task):
        ident=task['id'];ok=False;added=invalid=0
        try:
            raw=fetch(history_url(task['spec'],task['page']),{'Accept':'application/json'})
            if re.search(r'captcha|pardon our interruption|verify you are|too many requests|access denied',raw,re.I):
                raise ValueError('历史数据源要求验证或限流；已暂停，不自动重试')
            items,meta=history_page(json.loads(raw),task['page'])
            rows=[]
            for item in items:
                try:rows.append(normalize_sale(item,task['spec']))
                except (ValueError,TypeError,KeyError,OverflowError):invalid+=1
            if items and not rows:raise ValueError('历史成交记录全部无效；已停止，需检查接口结构')
            with self.lock,self.db() as db:
                had_reference=db.execute("""SELECT 1 FROM sales WHERE watch=?
                    AND json_extract(data,'$.source')='fanatics-history'
                    AND json_extract(data,'$.status')='included' LIMIT 1""",(ident,)).fetchone() is not None
                for row in rows:
                    old=db.execute('SELECT data FROM sales WHERE watch=? AND item=? AND sold=?',(ident,row['item_id'],row['sold_at'])).fetchone()
                    if old and json.loads(old[0]).get('reason')=='店主人工核对':continue
                    db.execute('INSERT OR REPLACE INTO sales VALUES(?,?,?,?)',(ident,row['item_id'],row['sold_at'],json.dumps(row,ensure_ascii=False)))
                    added+=not bool(old)
                    # Retain provenance, but avoid counting a manual seed and its live record twice.
                    for previous in db.execute("SELECT item,sold,data FROM sales WHERE watch=? AND item LIKE 'archive:%'",(ident,)).fetchall():
                        seeded=json.loads(previous['data'])
                        if seeded['url']==row['url'] and seeded.get('reason')!='店主人工核对':
                            seeded.update(superseded_by=row['id'],status='excluded',reason='已被自动历史接口的同一拍品记录替代')
                            db.execute('UPDATE sales SET data=? WHERE watch=? AND item=? AND sold=?',(json.dumps(seeded,ensure_ascii=False),ident,previous['item'],previous['sold']))
                for legacy in db.execute("SELECT item,sold,data FROM sales WHERE watch=? AND item LIKE 'archive:%'",(ident,)).fetchall():
                    row=json.loads(legacy['data'])
                    if row.get('reason')=='店主人工核对':continue
                    row['legacy_reference_only']=True
                    row['status'],row['reason']=classify(row,task['spec'])
                    db.execute('UPDATE sales SET data=? WHERE watch=? AND item=? AND sold=?',(json.dumps(row,ensure_ascii=False),ident,legacy['item'],legacy['sold']))
                saved=[json.loads(r[0]) for r in db.execute('SELECT data FROM sales WHERE watch=?',(ident,))]
                automatic=[r for r in saved if r['source']=='fanatics-history' and r['status']=='included']
                dates={r['sold_at'][:10] for r in automatic}
                summary=summarize(automatic)
                oldest_seen=min((r['sold_at'] for r in rows),default=None)
                reached_latest=summary['latest'] and oldest_seen and oldest_seen<=summary['latest']['sold_at']
                more=meta['more'] and (not reached_latest or (had_reference and summary['previous'] is None))
                count=task['read_count']+len(items)
                message=f"官方历史查询：本页 {len(items)} 笔，新增 {added} 笔，无效 {invalid} 笔；已有 {len(dates)} 个可用成交日。"+(('已取得最近成交，正在查詢上一個可比成交日。' if reached_latest else '本頁未找到相符的已付款成交，會繼續查看下一頁。') if more else '已保存；无时间窗口限制。' if dates else '已查完本次结果，未找到符合版本、语言、评级／卡况及已付款要求的成交。')
                db.execute("UPDATE history_tasks SET last_success=?,next_run=?,cursor=?,status=?,message=?,total=?,read_count=? WHERE watch=?",
                           (time.time(),time.time()+180 if more else next_shop_day(time.time()),task['page']+1 if more else 0,'pending' if more else 'ready',message,meta['total'],count,ident))
            ok=True
        except (ValueError,TypeError,KeyError,json.JSONDecodeError) as exc:
            message=str(exc)[:400]
            if re.search(r'HTTP (401|403|429)|验证|限流|结构|全部无效',message,re.I):self.pause(message)
            with self.lock,self.db() as db:db.execute("UPDATE history_tasks SET status='error',message=? WHERE watch=?",(message,ident))
        except Exception:
            message='历史查询异常，保留已有价格；下一营业日再检查'
            with self.lock,self.db() as db:db.execute("UPDATE history_tasks SET status='error',message=? WHERE watch=?",(message,ident))
        finally:
            with self.lock,self.db() as db:
                db.execute('UPDATE jobs SET finished=?,status=?,message=? WHERE id=?',(time.time(),'success' if ok else 'error',message,task['job']))
                self.busy.discard(ident)

    def scheduler(self):
        while not self.stopping.wait(5):
            task=self.claim_history()
            if task:
                self.run_history(task)
                continue
            with self.lock:
                if not self.settings["daily"] or self.busy or self.settings["provider"]=="browser": continue
                with self.db() as db:
                    next_watch=db.execute("SELECT id FROM watches WHERE active=1 AND next_run<=? ORDER BY next_run LIMIT 1",(time.time(),)).fetchone()
                if next_watch:
                    try:self.collect(next_watch[0])
                    except ValueError:pass

    def link_cloud(self,data):
        host=str(data.get('host','')).rstrip('/');token=str(data.get('token',''))
        if host not in ('https://slabpilot-sync.shawn-0318.workers.dev','https://slabpilot-store.slabpilot-hk-hezi413.workers.dev') or not re.fullmatch(r'[!-~]{8,500}',token):raise ValueError('请使用店铺共享服务及同步连接码')
        cfg=dict(host=host,token=token)
        with self.lock:
            if cfg!=self.cloud_config:
                self.cloud_path.write_text(json.dumps(cfg),encoding='utf8');self.cloud_config=cfg

    def cloud_call(self,path,data=None):
        cfg=self.cloud_config
        request=urllib.request.Request(cfg['host']+'/v1/shop'+path,
                    data=json.dumps(data,ensure_ascii=False).encode() if data is not None else None,
                    headers={'Authorization':'Bearer '+cfg['token'],'Content-Type':'application/json','User-Agent':'SlabPilot-Desktop/0.4'})
        opener=urllib.request.build_opener(urllib.request.ProxyHandler({}),NoRedirect())
        with opener.open(request,timeout=20) as result:
            payload=result.read(8_000_001)
            if len(payload)>8_000_000:raise ValueError('云端响应过大')
            return json.loads(payload)

    def ebay_progress(self):
        now=time.time()
        result={}
        with self.lock,self.db() as db:
            guard=db.execute('SELECT paused FROM guard WHERE id=1').fetchone()
            for row in db.execute("""SELECT w.id,w.next_run,w.last_success,j.status FROM watches w
                    LEFT JOIN jobs j ON j.watch=w.id AND j.started=w.last_attempt
                    WHERE w.active=1"""):
                if row['status'] in ('browser-running','running'):
                    status='running'
                elif row['next_run']<=now or not row['status']:
                    if guard['paused'] or not self.settings['daily']:status='paused'
                    elif self.settings['provider']=='browser' and (not self.bridge_seen or now-self.bridge_seen>720):status='waiting'
                    else:status='queued'
                elif row['status']=='success':status='complete'
                else:status='failed'
                result[row['id']]=status
        return result

    def cloud_bridge(self):
        """Outbound only. Cloud inventory drives the local eBay collector; no cookies leave Edge."""
        sent={};seen_resume=0
        while not self.stopping.wait(20):
            if not self.cloud_config:continue
            try:
                remote=self.cloud_call('/bridge/pull')
                items=remote.get('items');guard=remote.get('guard',{})
                if not isinstance(items,list):continue
                targets=items+remote.get('intake_queries',[])
                if targets or remote.get('revision',0)>0 or 'intake_queries' in remote:self.sync(targets,remote.get('identity_overrides',()))
                if remote.get('resume_at',0)>seen_resume:
                    self.resume();seen_resume=remote['resume_at']
                with self.lock,self.db() as db:
                    local=db.execute('SELECT * FROM guard WHERE id=1').fetchone()
                    db.execute('UPDATE guard SET last_request=? WHERE id=1',(max(local['last_request'],guard.get('last_request',0)),))
                    if guard.get('paused') and not local['paused']:db.execute('UPDATE guard SET paused=1,reason=? WHERE id=1',('云端暂停：'+str(guard.get('reason',''))[:300],))
                ack=[]
                for ident in remote.get('requests',[]):
                    try:self.collect(ident,True);ack.append(ident)
                    except ValueError:pass
                rows=[];hashes={}
                progress=self.ebay_progress()
                snapshot=self.snapshot()
                for watch in snapshot['watches']:
                    for row in self.rows(watch['id']):
                        if row['source'] not in ('ebay-browser','ebay','fanatics-history'):continue
                        fingerprint=hashlib.sha256(json.dumps(row,sort_keys=True).encode()).hexdigest()
                        cache_key=watch['id']+row['id']
                        if sent.get(cache_key)!=fingerprint:
                            if len(rows)>=100:
                                if progress.get(watch['id'])=='complete':progress[watch['id']]='running'
                                continue
                            rows.append(dict(watch=watch['id'],row=row));hashes[cache_key]=fingerprint
                self.cloud_call('/bridge',dict(rows=rows,guard=snapshot['guard'],ack=ack,ebay_progress=progress))
                sent.update(hashes);self.cloud_seen=time.time()
            except (OSError,ValueError,urllib.error.URLError,KeyError,TypeError):
                # Sync outage never clears a pause or discards the local database.
                continue

def serve(port,db_path,collector_only=False):
    market=Market(db_path)
    class Handler(SimpleHTTPRequestHandler):
        def __init__(self,*args,**kwargs):super().__init__(*args,directory=str(ROOT/"dist"),**kwargs)
        def log_message(self,*args): pass
        def end_headers(self):
            self.send_header("Cache-Control","no-store")
            self.send_header("X-Content-Type-Options","nosniff")
            super().end_headers()
        def reply(self,status,data):
            payload=json.dumps(data,ensure_ascii=False,allow_nan=False).encode()
            self.send_response(status);self.send_header("Content-Type","application/json; charset=utf-8");self.send_header("Content-Length",str(len(payload)));self.end_headers();self.wfile.write(payload)
        def allowed(self):
            return self.headers.get("Host") in (f"127.0.0.1:{port}",f"localhost:{port}")
        def cloud_proxy(self,path,body=None):
            if not market.cloud_config:return self.reply(503,dict(message='共享服务尚未配置'))
            try:return self.reply(200,market.cloud_call(path,body))
            except urllib.error.HTTPError as exc:
                try:data=json.loads(exc.read(1000000))
                except ValueError:data=dict(message='共享服务请求失败')
                return self.reply(exc.code,data)
            except (OSError,ValueError):return self.reply(502,dict(message='共享服务暂不可用，本机数据已保留'))
        def do_GET(self):
            if not self.allowed():return self.reply(403,dict(message="只接受本机访问"))
            path=urlsplit(self.path).path
            if collector_only and path not in ('/api/market','/api/market/hkd','/api/market/browser-pairing'):
                return self.reply(200 if path=='/' else 404,dict(service='SlabPilot personal collector'))
            if path.startswith('/api/shop/'):return self.cloud_proxy(path[len('/api/shop'):])
            if path=='/api/market/cloud-status':return self.reply(200,dict(configured=bool(market.cloud_config),host=market.cloud_config['host'] if market.cloud_config else None))
            if path=='/api/market/cloud-pairing':return self.reply(200,market.cloud_config or dict(host='https://slabpilot-sync.shawn-0318.workers.dev',token=''))
            fx=re.fullmatch(r"/api/market/fx/([A-Z]{3})/(\d{4}-\d\d-\d\d)",path)
            if fx:
                try:return self.reply(200,market.fx_rate(*fx.groups()))
                except (ValueError,OSError,TypeError,AttributeError):return self.reply(503,dict(message="歷史匯率暫未取得"))
            if path in ("/api/market","/api/market/hkd"):return self.reply(200,market.snapshot(legacy=path=="/api/market"))
            if path=="/api/market/browser-pairing":return self.reply(200,dict(token=market.browser_token))
            match=re.fullmatch(r"/api/market/(hkd/)?([a-f0-9]{20})/sales",path)
            if match:return self.reply(200,dict(rows=[r for r in market.rows(match[2]) if match[1] or r["currency"] in ("HKD","USD")]))
            if path.startswith("/api/"):return self.reply(404,dict(message="此本地服务未配置该接口"))
            if "/server/" in path:return self.reply(404,dict(message="Not found"))
            return super().do_GET()
        def do_POST(self):
            if not self.allowed():return self.reply(403,dict(message="只接受本机访问"))
            origin=self.headers.get("Origin")
            path=urlsplit(self.path).path
            if path in ("/api/market/browser/claim","/api/market/browser/finish"):
                if not re.fullmatch(r"chrome-extension://[a-p]{32}",origin or "") or not secrets.compare_digest(self.headers.get("X-SlabPilot-Bridge", ""),market.browser_token):return self.reply(403,dict(message="浏览器桥接未配对"))
                try:
                    size=int(self.headers.get("Content-Length", "0"))
                    if not 0<size<=500000:raise ValueError("请求大小无效")
                    data=json.loads(self.rfile.read(size))
                    if not isinstance(data,dict):raise ValueError("请求格式无效")
                    if path.endswith("/claim"):return self.reply(200,dict(task=market.claim_browser()))
                    market.finish_browser(data);return self.reply(200,dict(ok=True))
                except (ValueError,TypeError) as exc:return self.reply(400,dict(message=str(exc)))
            if collector_only:return self.reply(403,dict(message='Collector accepts paired browser tasks only'))
            if origin and origin not in (f"http://127.0.0.1:{port}",f"http://localhost:{port}"):return self.reply(403,dict(message="来源无效"))
            if urlsplit(self.path).path=="/recognition/v1/cards/recognize":
                # Preserve existing scan destination; the local port is not on the Worker's browser CORS allowlist.
                try:
                    size=int(self.headers.get("Content-Length", "0"))
                    if not 0<size<=3*1024*1024 or self.headers.get("Content-Type")!="image/jpeg":return self.reply(400,dict(error="photo"))
                    auth=self.headers.get("Authorization", "")
                    if not re.fullmatch(r"Bearer [!-~]{1,1000}",auth):return self.reply(401,dict(error="shop_access"))
                    req=urllib.request.Request("https://slabpilot-recognition.slabpilot-hk-hezi413.workers.dev/v1/cards/recognize",data=self.rfile.read(size),headers={"Authorization":auth,"Content-Type":"image/jpeg"})
                    opener=urllib.request.build_opener(urllib.request.ProxyHandler({}),NoRedirect())
                    try:
                        with opener.open(req,timeout=70) as res:status=res.status;result=res.read(20000)
                    except urllib.error.HTTPError as exc:status=exc.code;result=exc.read(20000)
                    return self.reply(status,json.loads(result))
                except Exception:return self.reply(502,dict(error="provider"))
            if self.headers.get("Content-Type", "").split(";")[0]!="application/json":return self.reply(415,dict(message="需要 JSON 请求"))
            try:
                length=int(self.headers.get("Content-Length", "0"))
                if not 0<length<=4_000_000:raise ValueError("请求大小无效")
                data=json.loads(self.rfile.read(length))
                if not isinstance(data,dict):raise ValueError("请求格式无效")
                path=urlsplit(self.path).path
                if path.startswith('/api/shop/'):return self.cloud_proxy(path[len('/api/shop'):],data)
                if path=="/api/market/settings":market.config(data)
                elif path=="/api/market/resume":market.resume()
                elif path=="/api/market/daily-open":market.daily_open()
                elif path=="/api/market/sync":market.sync(data.get("items"))
                elif path=="/api/market/identity":market.identity(str(data.get("id", "")),data)
                elif path=="/api/market/collect":market.collect(str(data.get("id", "")),True)
                elif path=="/api/market/history":market.queue_history(str(data.get('id','')),True)
                elif path=="/api/market/cloud-link":market.link_cloud(data)
                elif path=="/api/market/import":
                    added,invalid=market.ingest(str(data.get("id", "")),data.get("items"))
                    return self.reply(200,dict(added=added,invalid=invalid))
                elif path=="/api/market/review":market.review(data.get("id"),data.get("sale_id"),data.get("action"),data.get("group"),data.get("label"))
                else:return self.reply(404,dict(message="接口不存在"))
                return self.reply(200,dict(ok=True))
            except (ValueError, TypeError, KeyError) as exc:return self.reply(400,dict(message=str(exc)[:400]))
            except Exception:return self.reply(500,dict(message="本地服务异常"))
        def do_OPTIONS(self):
            origin=self.headers.get("Origin", "")
            if not self.allowed() or not re.fullmatch(r"chrome-extension://[a-p]{32}",origin):return self.reply(403,dict(message="来源无效"))
            self.send_response(204);self.send_header("Access-Control-Allow-Origin",origin)
            self.send_header("Access-Control-Allow-Methods","POST, OPTIONS")
            self.send_header("Access-Control-Allow-Headers","Content-Type, X-SlabPilot-Bridge")
            self.send_header("Access-Control-Allow-Private-Network","true");self.end_headers()
    server=ThreadingHTTPServer(("127.0.0.1",port),Handler)
    threading.Thread(target=market.scheduler,daemon=True).start()
    threading.Thread(target=market.cloud_bridge,daemon=True).start()
    print(f"SlabPilot daily market: http://127.0.0.1:{port}/#market",flush=True)
    try:server.serve_forever()
    finally:market.stopping.set();server.server_close()

if __name__=="__main__":
    parser=argparse.ArgumentParser();parser.add_argument("--port",type=int,default=8765);parser.add_argument("--db",type=Path,default=ROOT/".local"/"market.sqlite3")
    parser.add_argument("--collector-only",action="store_true")
    args=parser.parse_args();serve(args.port,args.db,args.collector_only)
