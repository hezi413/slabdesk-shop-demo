import {languages} from './languages.mjs';
import {validPhoto,readSoldPhoto} from './sold-photo.mjs';
import {identity,normalize,historyUrl,summarize,classify,languageMismatch,inferGroup,nextDay,shopStart} from './market-core.mjs';
const response=(status,data)=>Response.json(data,{status,headers:{'Cache-Control':'no-store'}});
const parse=value=>JSON.parse(value);
const fields=['id','name','no','cardNumber','edition','kind','grade','condition','designation','cert','uid','source','thumb','loc','price','shown','markup','mode','status','pending','history','marketReview'];
export function cleanItem(value){
 if(!value||typeof value!=='object'||Array.isArray(value)||typeof value.id!=='string'||!value.id||value.id.length>180)throw Error('库存编号无效');
 const item={};for(const key of fields)if(Object.hasOwn(value,key))item[key]=value[key];
 if(typeof item.name!=='string'||!item.name||item.name.length>180||!Number.isFinite(item.price)||item.price<0||item.price>99999999)throw Error('卡名或店价无效');
 for(const key of ['no','cardNumber','edition','grade','condition','designation','cert','uid','loc'])if(item[key]!=null&&(typeof item[key]!=='string'||item[key].length>300))throw Error('库存字段无效');
 if(item.thumb&&!/^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(item.thumb))delete item.thumb;
 if(JSON.stringify(item).length>200000)throw Error('单张库存资料过大');
 item.history=Array.isArray(item.history)?item.history.slice(-100):[];
 return item;
}
export class Shop {
 constructor(ctx,env){
  this.ctx=ctx;this.sql=ctx.storage.sql;this.env=env;this.running=false;
  this.ready=ctx.blockConcurrencyWhile(async()=>{
   for(const statement of [
    'CREATE TABLE IF NOT EXISTS items(id TEXT PRIMARY KEY,version INTEGER,data TEXT,watch TEXT,deleted INTEGER DEFAULT 0)',
    'CREATE TABLE IF NOT EXISTS watches(id TEXT PRIMARY KEY,spec TEXT,active INTEGER DEFAULT 1,last_attempt REAL,last_success REAL,next_run REAL,cursor INTEGER DEFAULT 0,read_count INTEGER DEFAULT 0,total INTEGER,message TEXT,status TEXT)',
    'CREATE TABLE IF NOT EXISTS sales(watch TEXT,item TEXT,sold TEXT,data TEXT,PRIMARY KEY(watch,item,sold))',
    'CREATE TABLE IF NOT EXISTS meta(key TEXT PRIMARY KEY,data TEXT)',
    'CREATE TABLE IF NOT EXISTS jobs(id INTEGER PRIMARY KEY AUTOINCREMENT,watch TEXT,started REAL,finished REAL,status TEXT,message TEXT)',
    'CREATE TABLE IF NOT EXISTS mutations(id TEXT PRIMARY KEY,result TEXT,created REAL)',
    'CREATE TABLE IF NOT EXISTS auto_price_queue(watch TEXT PRIMARY KEY, generation TEXT, due INTEGER)',
    'CREATE TABLE IF NOT EXISTS auto_price_applied(item TEXT PRIMARY KEY, sale TEXT)',
    'CREATE TABLE IF NOT EXISTS photo_checks(watch TEXT,item TEXT,sold TEXT,url TEXT,due INTEGER,attempts INTEGER DEFAULT 0,result TEXT,PRIMARY KEY(watch,item,sold))',
    'CREATE INDEX IF NOT EXISTS photo_checks_url ON photo_checks(url)',
    'CREATE TABLE IF NOT EXISTS requests(watch TEXT PRIMARY KEY,created REAL)'])this.sql.exec(statement);
   this.sql.exec('CREATE TABLE IF NOT EXISTS intake_queries(watch TEXT PRIMARY KEY, card TEXT, expires INTEGER)');
   if(!this.get('photo_resolution_v2',false)){
    this.sql.exec('UPDATE photo_checks SET result=NULL,attempts=0,due=0');
    this.set('photo_resolution_v2',true);
   }
   if(!this.get('auto_price_v1',false)){
    for(const w of this.all('SELECT id FROM watches WHERE active=1'))this.queueAutoPrice(w.id);
    this.set('auto_price_v1',true);
   }
   if(!this.get('language_rules_v1',false)){
    for(const watch of this.all('SELECT id,spec FROM watches')){
     const spec=parse(watch.spec),group=spec.group;
     const fresh=await identity({id:'language-update',name:spec.en,no:spec.number,edition:spec.edition,
      kind:group.startsWith('raw-')?'raw':group.split('-')[0].toLowerCase(),
      condition:group.slice(4),grade:group.replace('-',' '),designation:spec.label});
     const oldError=spec.identity_error;
     delete spec.identity_error;
     if(fresh.identity_error)spec.identity_error=fresh.identity_error;
     spec.language=fresh.language;
     this.sql.exec('UPDATE watches SET spec=?,next_run=CASE WHEN ? THEN 0 ELSE next_run END WHERE id=?',
      JSON.stringify(spec),oldError&&!spec.identity_error?1:0,watch.id);
     for(const row of this.rows(watch.id)){
      if(row.reason==='店主人工核对')continue;
      [row.status,row.reason]=classify(row,spec);
      this.sql.exec('UPDATE sales SET data=? WHERE watch=? AND item=? AND sold=?',JSON.stringify(row),watch.id,row.item_id,row.sold_at);
     }
    }
    this.set('language_rules_v1',true);
   }
   if(!this.get('identity_messages_v2',false)){
    for(const watch of this.all('SELECT id,spec FROM watches')){
     const spec=parse(watch.spec);
     if(!spec.identity_error)continue;
     const issues=languages.identityIssues(spec);
     if(issues.length)spec.identity_error=issues.map(i=>i.hk).join('；');
     else delete spec.identity_error;
     this.sql.exec("UPDATE watches SET spec=?,message=CASE WHEN status='identity' THEN ? ELSE message END WHERE id=?",JSON.stringify(spec),spec.identity_error||'',watch.id);
    }
    this.set('identity_messages_v2',true);
   }
   if(!this.get('history_print_evidence_v1',false)){
    for(const w of this.all('SELECT id,spec FROM watches')){
     const spec=parse(w.spec);
     for(const row of this.rows(w.id)){
      if(row.source!=='fanatics-history'||row.reason==='店主人工核对')continue;
      const [status,reason]=classify(row,spec);
      if(status===row.status&&reason===row.reason)continue;
      this.sql.exec('UPDATE sales SET data=? WHERE watch=? AND item=? AND sold=?',JSON.stringify({...row,status,reason}),w.id,row.item_id,row.sold_at);
     }
    }
    this.set('history_print_evidence_v1',true);
   }
   if(!this.get('ebay_sold_rules_v4',false)){
    for(const w of this.all('SELECT id,spec FROM watches')){
     const spec=parse(w.spec);
     for(const r of this.rows(w.id)){
      if(r.source!=='ebay-browser'||r.reason==='店主人工核对')continue;
      [r.status,r.reason]=classify(r,spec);
      this.sql.exec('UPDATE sales SET data=? WHERE watch=? AND item=? AND sold=?',JSON.stringify(r),w.id,r.item_id,r.sold_at);
     }
    }
    this.set('ebay_sold_rules_v4',true);
   }
   let requeued=false;
   if(!this.get('identity_queue_v3',false)){
    for(const w of this.all("SELECT id,spec FROM watches WHERE status='identity'")){
     const spec=parse(w.spec),issues=languages.identityIssues(spec);
     if(issues.length)continue;
     delete spec.identity_error;requeued=true;
     this.sql.exec("UPDATE watches SET spec=?,status='pending',message='匹配資料已核對，歷史查詢已排隊',cursor=0,next_run=0 WHERE id=?",JSON.stringify(spec),w.id);
    }
    this.set('identity_queue_v3',true);
   }
   if(this.all("SELECT id FROM jobs WHERE status='running'").length){this.set('guard',{...this.get('guard',{}),paused:true,reason:'云端任务中断，需人工检查后恢复'});this.sql.exec("UPDATE jobs SET status='error',finished=?,message='任务中断，已保护性暂停' WHERE status='running'",Date.now());}
   if(!this.get('redirect_mode_v1',false)){
    const fixed=this.all("SELECT id FROM watches WHERE active=1 AND status='error' AND message LIKE 'Invalid redirect value%' AND message LIKE '%fetch_redirect_error%'");
    for(const w of fixed)this.sql.exec("UPDATE watches SET status='pending',message='歷史查詢已重新排隊',next_run=0 WHERE id=?",w.id);
    requeued=requeued||fixed.length>0;
    this.set('redirect_mode_v1',true);
   }
   if(requeued)await this.schedule();
  });
 }
 all(sql,...args){return [...this.sql.exec(sql,...args)];}
 get(key,fallback){const row=this.all('SELECT data FROM meta WHERE key=?',key)[0];return row?parse(row.data):fallback;}
 set(key,value){this.sql.exec('INSERT OR REPLACE INTO meta VALUES(?,?)',key,JSON.stringify(value));}
 config(){return this.get('settings',{provider:'browser',daily:true,history_enabled:true,browser_once:false,usd_hkd:null});}
 guard(){return {paused:false,reason:'',last_request:0,...this.get('guard',{})};}
 inventory(){const rows=this.all('SELECT * FROM items');return {revision:this.get('revision',0),items:rows.filter(r=>!r.deleted).map(r=>parse(r.data)),versions:Object.fromEntries(rows.map(r=>[r.id,r.version]))};}
 async changes(body){
  if(!Array.isArray(body.changes)||body.changes.length>32||!/^[-a-zA-Z0-9]{8,100}$/.test(body.mutationId||''))return response(400,{error:'changes'});
  const cached=this.all('SELECT result FROM mutations WHERE id=?',body.mutationId)[0];if(cached)return response(200,parse(cached.result));
  const changes=[];for(const change of body.changes){const item=change.deleted?null:cleanItem(change.item);if(typeof change.id!=='string'||change.id.length>180||item&&item.id!==change.id)throw Error('库存编号无效');changes.push({...change,item,spec:item?await identity(item):null});}
  let result;
  this.ctx.storage.transactionSync(()=>{
   for(const c of changes){const old=this.all('SELECT version,data,deleted FROM items WHERE id=?',c.id)[0];if((old?.version||0)!==(c.baseVersion||0)){result={conflict:true,id:c.id,current:old?{version:old.version,item:old.deleted?null:parse(old.data)}:null};return;}}
   let revision=this.get('revision',0);const versions={};
   for(const c of changes){
    const before=this.all('SELECT watch FROM items WHERE id=? AND deleted=0',c.id)[0];
    if(!c.spec||before?.watch!==c.spec.id){
     this.sql.exec('DELETE FROM auto_price_applied WHERE item=?',c.id);
     if(c.spec)this.queueAutoPrice(c.spec.id);
    }
    revision++;versions[c.id]=revision;this.sql.exec('INSERT OR REPLACE INTO items VALUES(?,?,?,?,?)',c.id,revision,c.deleted?null:JSON.stringify(c.item),c.spec?.id||null,c.deleted?1:0);
    if(c.spec){const old=this.all('SELECT active FROM watches WHERE id=?',c.spec.id)[0];
     if(!c.spec.identity_error&&(!old||!old.active))this.sql.exec('INSERT OR IGNORE INTO requests VALUES(?,?)',c.spec.id,Date.now());
     if(!old)this.sql.exec("INSERT INTO watches(id,spec,next_run,message,status) VALUES(?,?,?,'新卡历史查询已排队','pending')",c.spec.id,JSON.stringify(c.spec),Date.now());}
   }
   this.sql.exec('UPDATE watches SET active=0');
   this.sql.exec('UPDATE watches SET active=1 WHERE id IN (SELECT watch FROM items WHERE deleted=0 UNION SELECT watch FROM intake_queries WHERE expires>?)',Date.now());
   this.set('revision',revision);result={revision,versions};
   this.sql.exec('INSERT INTO mutations VALUES(?,?,?)',body.mutationId,JSON.stringify(result),Date.now());
   this.sql.exec('DELETE FROM mutations WHERE id NOT IN (SELECT id FROM mutations ORDER BY created DESC LIMIT 200)');
  });
  await this.schedule();return response(result.conflict?409:200,result);
 }
 rows(id){return this.all('SELECT data FROM sales WHERE watch=? ORDER BY sold DESC,item ASC',id).map(r=>parse(r.data));}
 comparableSales(watch){
  return this.rows(watch).filter(r=>['ebay-browser','ebay'].includes(r.source)&&r.status==='included');
 }
 previousDay(rows){
  return rows.find(row=>row.sold_at.slice(0,10)<rows[0].sold_at.slice(0,10));
 }
 queueAutoPrice(watch){
  this.sql.exec('INSERT OR REPLACE INTO auto_price_queue VALUES(?,?,0)',watch,crypto.randomUUID());
 }
 async saleHkd(row){
  const rate=row.currency==='HKD'?1:(await this.fxRate(row.currency,row.sold_at.slice(0,10))).rate;
  return Math.round(row.amount*rate*100)/100;
 }
 async applyAutoPrice(job){
  const rows=this.comparableSales(job.watch),last=rows[0],prior=this.previousDay(rows);
  let current,previous;
  if(prior){
   try{[current,previous]=await Promise.all([this.saleHkd(last),this.saleHkd(prior)]);}
   catch{
    this.sql.exec('UPDATE auto_price_queue SET due=? WHERE watch=? AND generation=?',Date.now()+60000,job.watch,job.generation);
    return;
   }
  }
  this.ctx.storage.transactionSync(()=>{
   // Another ingest can replace this job while the FX request is outstanding.
   const queued=this.all('SELECT generation FROM auto_price_queue WHERE watch=?',job.watch)[0];
   if(queued?.generation!==job.generation)return;
   this.sql.exec('DELETE FROM auto_price_queue WHERE watch=?',job.watch);
   if(!prior||!(current>previous&&previous>0))return;
   const sale=JSON.stringify([job.watch,last.item_id,last.sold_at,last.currency,last.amount]);
   let revision=this.get('revision',0),changed=false;
   const stock=this.all('SELECT i.id,i.data,a.sale FROM items i LEFT JOIN auto_price_applied a ON i.id=a.item WHERE i.deleted=0 AND i.watch=?',job.watch);
   for(const entry of stock){
    const card=parse(entry.data);
    if(entry.sale===sale||!['psa','scan'].includes(card.source))continue;
    const markup=card.markup??0;
    if(!Number.isFinite(markup)||markup<=-100||markup>1000)continue;
    const target=Math.round((current*(1+markup/100)+Number.EPSILON)*100)/100;
    this.sql.exec('INSERT OR REPLACE INTO auto_price_applied VALUES(?,?)',entry.id,sale);
    if(!(target>card.price&&target<=99999999))continue;
    card.price=target;card.pending=false;
    if(card.mode==='电子'){card.shown=target;card.status='已同步';}
    else card.status='待换签';
    this.sql.exec('UPDATE items SET data=?,version=? WHERE id=?',JSON.stringify(card),++revision,entry.id);
    changed=true;
   }
   if(changed)this.set('revision',revision);
  });
 }
 async processAutoPrices(){
  const jobs=this.all('SELECT * FROM auto_price_queue WHERE due<=? ORDER BY due,rowid LIMIT 3',Date.now());
  await Promise.all(jobs.map(job=>this.applyAutoPrice(job)));
 }
 lookupContext(){
  const progress=this.get('ebay_progress',{});
  const online=Date.now()-this.get('bridge_seen',0)<120000;
  const paused=this.guard().paused;
  const queued=new Set(this.all('SELECT watch FROM requests').map(r=>r.watch));
  const checking=new Set(this.all('SELECT DISTINCT watch FROM photo_checks WHERE result IS NULL AND (attempts=0 OR due<=?)',Date.now()+120000).map(r=>r.watch));
  const specs=new Map(this.all('SELECT id,spec FROM watches WHERE active=1').map(w=>[w.id,parse(w.spec)]));
  return {progress,online,paused,queued,checking,specs};
 }
 priceGroup(watch,ctx){
  const rows=this.comparableSales(watch);
  const sale=r=>({item_id:r.item_id,date:r.sold_at.slice(0,10),amount:r.amount,currency:r.currency});
  const prior=this.previousDay(rows);
  let lookup=ctx.queued.has(watch)?'queued':ctx.progress[watch]||'unknown';
  if(ctx.checking.has(watch))lookup='running';
  if(ctx.specs.get(watch)?.identity_error)lookup='identity';
  else if(!['complete','failed'].includes(lookup)){
   if(ctx.paused)lookup='paused';
   else if(!ctx.online)lookup='waiting';
  }
  return {lookup,sales:rows.slice(0,4).map(sale),previous:prior?sale(prior):null};
 }
 counterPrices(){
  const groups=new Map(),ctx=this.lookupContext();
  for(const item of this.all('SELECT id,watch,data FROM items WHERE deleted=0 AND watch IS NOT NULL')){
   if(!groups.has(item.watch)){
    groups.set(item.watch,{...this.priceGroup(item.watch,ctx),stock:[]});
   }
   const card=parse(item.data);
   groups.get(item.watch).stock.push({id:item.id,identity:['name','no','cardNumber','edition','grade','kind','condition','designation'].map(key=>card[key]??'')});
  }
  return {groups:[...groups.values()]};
 }
 async intakePrices(cards){
  if(!Array.isArray(cards)||cards.length>32)throw Error('收卡查詢最多 32 張');
  const entries=await Promise.all(cards.map(async c=>{
   const card={};
   for(const field of ['name','cardNumber','edition','kind','grade','condition','designation']){
    if(c?.[field]!=null&&(typeof c[field]!=='string'||c[field].length>300))throw Error('收卡資料無效');
    card[field]=c[field]||'';
   }
   const spec=await identity(card);
   return {card,spec};
  }));
  for(const {card,spec} of entries){
   if(spec.identity_error)continue;
   const now=Date.now(),lease=86400000;
   const prior=this.all('SELECT active FROM watches WHERE id=?',spec.id)[0];
   this.sql.exec('INSERT INTO intake_queries(watch,card,expires) VALUES(?,?,?) ON CONFLICT(watch) DO UPDATE SET expires=excluded.expires WHERE expires<?',spec.id,JSON.stringify({...card,id:'intake-'+spec.id}),now+lease,now+lease/2);
   if(!prior||!prior.active){
    this.sql.exec("INSERT INTO watches(id,spec,next_run,message,status) VALUES(?,?,0,'收卡查價已排隊','pending') ON CONFLICT(id) DO UPDATE SET active=1",spec.id,JSON.stringify(spec));
    this.sql.exec('INSERT OR IGNORE INTO requests VALUES(?,?)',spec.id,now);
   }
  }
  const ctx=this.lookupContext();
  return {quotes:entries.map(({spec})=>spec.identity_error?{lookup:'identity',sales:[]}:this.priceGroup(spec.id,ctx))};
 }
 snapshot(legacy=false){
  const ebayRequests=new Set(this.all('SELECT watch FROM requests').map(r=>r.watch));
  const watches=this.all('SELECT * FROM watches WHERE active=1').map(w=>{
   const spec=parse(w.spec);spec.stock_ids=this.all('SELECT id FROM items WHERE watch=? AND deleted=0',w.id).map(x=>x.id);
   const rows=this.rows(w.id).filter(r=>!legacy||['USD','HKD'].includes(r.currency)),pending=rows.filter(r=>r.status==='review').sort((a,b)=>b.sold_at.localeCompare(a.sold_at))[0]||null;
   return {...w,spec,ebay_requested:ebayRequests.has(w.id),count:spec.stock_ids.length,last_attempt:w.last_attempt/1000||null,last_success:w.last_success/1000||null,next_run:w.next_run/1000,message:w.message,busy:this.running&&w.status==='running',summary:summarize(rows),fresh:!!w.last_success&&Date.now()-w.last_success<129600000,records:rows.length,pending_latest:pending,
    history:{status:w.status,message:w.message,last_attempt:w.last_attempt/1000||null,last_success:w.last_success/1000||null,next_run:w.next_run/1000,cursor:w.cursor,read_count:w.read_count,total:w.total},
    diagnostics:{read_records:rows.filter(r=>r.source!=='fanatics-history').length,identity_candidates:rows.filter(r=>r.status!=='excluded').length,pending:rows.filter(r=>r.status==='review').length,eligible:rows.filter(r=>r.status==='included').length,excluded:rows.filter(r=>r.status==='excluded').length,offer_pending:rows.filter(r=>r.best_offer).length,automatic_history_records:rows.filter(r=>r.source==='fanatics-history').length,automatic_history_eligible:rows.filter(r=>r.source==='fanatics-history'&&r.status==='included').length,reasons:{},automatic_history_reasons:{}}};
  });
  const g=this.guard();return {settings:{...this.config(),has_key:false,cloud:true},guard:{...g,last_request:g.last_request/1000,next_allowed:(g.last_request+180000)/1000},watches,jobs:this.all('SELECT * FROM jobs ORDER BY id DESC LIMIT 20').map(j=>({...j,started:j.started/1000,finished:j.finished/1000||null})),bridge:{connected:Date.now()-this.get('bridge_seen',0)<120000},server_time:Date.now()/1000};
 }
 async schedule(){
  const cfg=this.config(),g=this.guard();if(g.paused||!cfg.daily||!cfg.history_enabled){await this.ctx.storage.deleteAlarm();return;}
  const next=this.all('SELECT MIN(next_run) AS time FROM watches WHERE active=1')[0]?.time;
  if(next!=null)await this.ctx.storage.setAlarm(Math.max(Date.now()+1000,next,g.last_request+180000));
 }
 async alarm(){
  await this.ready;if(this.running)return;const cfg=this.config(),g=this.guard();if(g.paused||!cfg.daily||!cfg.history_enabled)return;
  if(Date.now()<g.last_request+180000){await this.schedule();return;}
  const w=this.all('SELECT * FROM watches WHERE active=1 AND next_run<=? ORDER BY next_run LIMIT 1',Date.now())[0];if(!w){await this.schedule();return;}
  const spec=parse(w.spec),now=Date.now();if(spec.identity_error){this.sql.exec("UPDATE watches SET status='identity',message=?,next_run=? WHERE id=?",spec.identity_error,nextDay(now),w.id);await this.schedule();return;}
  const page=!w.last_attempt||w.last_attempt<shopStart(now)?0:w.cursor;this.running=true;
  this.set('guard',{...g,last_request:now});this.sql.exec("UPDATE watches SET last_attempt=?,next_run=?,status='running',message='云端自动查询历史成交' WHERE id=?",now,nextDay(now),w.id);
  this.sql.exec("INSERT INTO jobs(watch,started,status,message) VALUES(?,?,'running','云端自动历史查询')",w.id,now);const job=this.all('SELECT last_insert_rowid() AS id')[0].id;
  try{
   const res=await fetch(historyUrl(spec,page),{headers:{Accept:'application/json','User-Agent':'SlabPilot/0.4 (coursework price research)'},redirect:'manual',signal:AbortSignal.timeout(30000)});
   if(res.status>=300&&res.status<400)throw Error('來源回傳重新導向（HTTP '+res.status+'），查詢已暫停');
   if(!res.ok)throw Error('HTTP '+res.status);
   const text=await res.text();if(text.length>8000000||/captcha|pardon our interruption|verify you are|too many requests|access denied/i.test(text))throw Error('数据源验证、限流或响应异常');
   const payload=parse(text),meta=payload.page,items=payload._embedded?.SalesRecords||[];
   if(!meta||meta.number!==page||!Number.isInteger(meta.totalElements)||!Number.isInteger(meta.totalPages)||!Array.isArray(items)||items.length>50||!items.length&&meta.totalElements>page*50)throw Error('历史接口结构异常');
   const hadReference=this.rows(w.id).some(r=>r.source==='fanatics-history'&&r.status==='included');
   let invalid=0,oldestSeen=Infinity;for(const item of items){try{const row=normalize(item,spec);oldestSeen=Math.min(oldestSeen,Date.parse(row.sold_at));const old=this.all('SELECT data FROM sales WHERE watch=? AND item=? AND sold=?',w.id,row.item_id,row.sold_at)[0];if(old&&parse(old.data).reason==='店主人工核对')continue;this.sql.exec('INSERT OR REPLACE INTO sales VALUES(?,?,?,?)',w.id,row.item_id,row.sold_at,JSON.stringify(row));}catch{invalid++;}}
   if(items.length&&invalid===items.length)throw Error('历史记录全部无效');
   const summary=summarize(this.rows(w.id).filter(r=>r.source==='fanatics-history'));
   const reachedLatest=summary.latest&&oldestSeen<=Date.parse(summary.latest.sold_at);
   const more=page+1<meta.totalPages&&(!reachedLatest||(hadReference&&summary.previous==null));
   const message=`云端已读取第 ${page+1} 页 ${items.length} 笔；`+(more?(!reachedLatest?'本頁未找到相符的已付款成交，會繼續查看下一頁。':'已取得最近成交，正在查詢上一個可比成交日。'):summary.current!=null?'已取得同款已付款成交。':'本数据源未找到符合版本、语言、评级／卡况及付款要求的成交。');
   this.sql.exec('UPDATE watches SET last_success=?,next_run=?,cursor=?,read_count=?,total=?,status=?,message=? WHERE id=?',Date.now(),more?Date.now()+180000:nextDay(Date.now()),more?page+1:0,(page===0?0:w.read_count)+items.length,meta.totalElements,more?'pending':'ready',message,w.id);
   this.sql.exec("UPDATE jobs SET finished=?,status='success',message=? WHERE id=?",Date.now(),message,job);
  }catch(e){const message=String(e.message).slice(0,350);if(/HTTP (401|403|429)|重新導向|验证|限流|异常|全部无效|JSON/i.test(message))this.set('guard',{...this.guard(),paused:true,reason:message});this.sql.exec("UPDATE watches SET status='error',message=? WHERE id=?",message,w.id);this.sql.exec("UPDATE jobs SET finished=?,status='error',message=? WHERE id=?",Date.now(),message,job);
  }finally{this.running=false;await this.schedule();}
 }
 ebay(row,spec){
  if(!/^\d{9,15}$/.test(row.item_id||'')||!Number.isFinite(row.amount)||row.amount<=0||!/^[A-Z]{3}$/.test(row.currency||'')||!Number.isFinite(Date.parse(row.sold_at))||Date.parse(row.sold_at)>Date.now()+300000)throw Error('eBay 记录无效');
  const item={...row,title:String(row.title||'').slice(0,600),source:'ebay-browser',url:'https://www.ebay.com/itm/'+row.item_id,group:inferGroup(row.title||''),price_confirmed:false,evidence_version:[2,3].includes(row.evidence_version)?row.evidence_version:0};
  delete item.photo_evidence;
  if(!validPhoto(item.seller_image))delete item.seller_image;
  item.id=item.item_id+'@'+item.sold_at;item.price_basis=item.currency==='HKD'?'displayed_conversion':'item_price';[item.status,item.reason]=classify(item,spec);return item;
 }
 queuePhoto(watch,row,spec,old){
  if(!this.env.RECOGNITION||!this.env.RECOGNITION_SHOP_TOKEN)return;
  if(!row.seller_image&&old?.title===row.title&&validPhoto(old.seller_image))row.seller_image=old.seller_image;
  if(!row.seller_image||spec.identity_error||!['成交語言待確認','系列或版本不匹配'].includes(row.reason))return;
  // Only inspect a photo when language and/or a missing finish could make the sale eligible.
  const finish=spec.edition.match(/\b(?:non[- ]?holo|reverse[- ]?holo|holo)\b/i)?.[0]||'';
  if(classify({...row,title:row.title+' '+finish,language:languages.one(spec.edition)},spec)[0]!=='included')return;
  const key=[watch,row.item_id,row.sold_at];
  this.sql.exec('INSERT INTO photo_checks(watch,item,sold,url,due) VALUES(?,?,?,?,0) ON CONFLICT(watch,item,sold) DO UPDATE SET url=excluded.url,due=0,attempts=0,result=NULL WHERE url<>excluded.url',...key,row.seller_image);
  const cached=this.all('SELECT result FROM photo_checks WHERE watch=? AND item=? AND sold=?',...key)[0].result;
  if(cached&&parse(cached)){
   row.photo_evidence=parse(cached);
   [row.status,row.reason]=classify(row,spec);
  }
 }
 async checkNextPhoto(){
  if(this.checkingPhoto||!this.env.RECOGNITION||!this.env.RECOGNITION_SHOP_TOKEN)return;
  const job=this.all('SELECT p.* FROM photo_checks p JOIN watches w ON w.id=p.watch AND w.active=1 WHERE p.result IS NULL AND p.due<=? ORDER BY p.sold DESC LIMIT 1',Date.now())[0];
  if(!job)return;
  this.checkingPhoto=true;
  const key=[job.watch,job.item,job.sold,job.url];
  try{
   this.sql.exec('UPDATE photo_checks SET due=?,attempts=attempts+1 WHERE watch=? AND item=? AND sold=? AND url=?',Date.now()+120000,...key);
   const cached=this.all('SELECT result FROM photo_checks WHERE url=? AND result IS NOT NULL LIMIT 1',job.url)[0];
   const result=cached?parse(cached.result):await readSoldPhoto(job.url,this.env);
   this.ctx.storage.transactionSync(()=>{
    this.sql.exec('UPDATE photo_checks SET result=? WHERE watch=? AND item=? AND sold=? AND url=?',JSON.stringify(result),...key);
    const saved=this.all('SELECT s.data,w.spec FROM sales s JOIN watches w ON w.id=s.watch WHERE s.watch=? AND s.item=? AND s.sold=? AND w.active=1',...key.slice(0,3))[0];
    if(!saved)return;
    const row=parse(saved.data);
    if(row.reason==='店主人工核对'||row.seller_image!==job.url)return;
    const prior=row.status;
    if(result)row.photo_evidence=result;
    else delete row.photo_evidence;
    [row.status,row.reason]=classify(row,parse(saved.spec));
    this.sql.exec('UPDATE sales SET data=? WHERE watch=? AND item=? AND sold=?',JSON.stringify(row),...key.slice(0,3));
    if(prior!==row.status)this.queueAutoPrice(job.watch);
   });
  }catch{
   this.sql.exec('UPDATE photo_checks SET due=? WHERE watch=? AND item=? AND sold=? AND url=?',Date.now()+Math.min(86400000,300000*2**Math.min(job.attempts,9)),...key);
  }finally{this.checkingPhoto=false;}
 }
 async fxRate(base,day){
  const key='fx:'+base+':'+day;
  const cached=this.get(key,null);
  if(cached)return cached;
  const end=Date.parse(day+'T00:00:00Z');
  if(!Number.isFinite(end)||new Date(end).toISOString().slice(0,10)!==day||end>Date.now())throw Error('Invalid FX date');
  const start=new Date(end-7*86400000).toISOString().slice(0,10);
  const result=await fetch('https://api.frankfurter.dev/v2/rates?'+new URLSearchParams({base,quotes:'HKD',from:start,to:day}),{redirect:'manual',signal:AbortSignal.timeout(8000)});
  if(!result.ok)throw Error('Historical FX unavailable');
  const rates=(await result.json()).filter(r=>r.base===base&&r.quote==='HKD'&&r.date>=start&&r.date<=day&&Number.isFinite(r.rate)&&r.rate>0);
  const fx=rates.sort((a,b)=>b.date.localeCompare(a.date))[0];
  if(!fx)throw Error('Historical FX unavailable');
  const saved=this.get(key,null)||fx;
  this.set(key,saved);
  return saved;
 }
 async fetch(request){
  await this.ready;const path=new URL(request.url).pathname.replace(/^\/v1\/shop/,''),method=request.method;
  try{
   let body={};if(method==='POST'){if(Number(request.headers.get('Content-Length'))>2000000)return response(413,{error:'size'});const text=await request.text();if(text.length>2000000)return response(413,{error:'size'});body=parse(text);}
   const fx=path.match(/^\/market\/fx\/([A-Z]{3})\/(\d{4}-\d\d-\d\d)$/);
   if(fx&&method==='GET')return response(200,await this.fxRate(fx[1],fx[2]));
   if(path==='/inventory'&&method==='GET')return response(200,this.inventory());
   if(path==='/inventory/changes'&&method==='POST')return await this.changes(body);
   if(path==='/market/counter-prices'&&method==='GET')return response(200,this.counterPrices());
   if(path==='/market/intake-prices'&&method==='POST')return response(200,await this.intakePrices(body.cards));
   if(['/market','/market/hkd'].includes(path)&&method==='GET')return response(200,this.snapshot(path==='/market'));
   const sales=path.match(/^\/market\/(hkd\/)?([a-f0-9]{20})\/sales$/);if(sales&&method==='GET')return response(200,{rows:this.rows(sales[2]).filter(r=>sales[1]||['USD','HKD'].includes(r.currency))});
   if(path==='/bridge/pull'&&method==='GET'){
    for(const q of this.all('SELECT watch FROM intake_queries WHERE expires<=?',Date.now())){
     this.sql.exec('DELETE FROM intake_queries WHERE watch=?',q.watch);
     if(!this.all('SELECT 1 FROM items WHERE watch=? AND deleted=0 LIMIT 1',q.watch).length){
      this.sql.exec('UPDATE watches SET active=0 WHERE id=?',q.watch);
      this.sql.exec('DELETE FROM requests WHERE watch=?',q.watch);
     }
    }
    const intake_queries=this.all('SELECT card FROM intake_queries q WHERE NOT EXISTS (SELECT 1 FROM items i WHERE i.watch=q.watch AND i.deleted=0)').map(r=>parse(r.card));
    const active=this.all("SELECT id,spec FROM watches WHERE active=1 AND json_extract(spec,'$.identity_override')=1");
    const identity_overrides=active.map(w=>{
     const spec=parse(w.spec);
     return {id:w.id,english_name:spec.en,number:spec.number,edition:spec.edition,group:spec.group,label:spec.label||''};
    });
    const g=this.guard(),guard={...g,last_request:g.last_request/1000,next_allowed:(g.last_request+180000)/1000};
    return response(200,{...this.inventory(),intake_queries,identity_overrides,guard,resume_at:this.get('resume_at',0),requests:this.all('SELECT watch FROM requests').map(r=>r.watch)});
   }
   if(path==='/bridge'&&method==='POST'){
    if(!Array.isArray(body.rows)||body.rows.length>100)return response(400,{error:'rows'});
    const priceWatches=new Set();
    for(const r of body.rows){const w=this.all('SELECT spec FROM watches WHERE id=?',r.watch)[0];if(!w)continue;try{
     let row;
     if(r.row.source==='fanatics-history'){
      const saved=r.row,kind=saved.auction_type||'WEEKLY';
      row=normalize({id:saved.item_id.replace(/^fanatics:/,''),title:saved.title,purchasePrice:saved.amount,soldDate:saved.sold_at,auctionType:kind,gradingService:saved.group?.split('-')[0],grade:saved.group?.startsWith('raw-')?null:Number(saved.group?.split('-')[1]),category:saved.category??(parse(w.spec).catalog_id?.startsWith('base1-')?'':saved.language??''),isComplete:saved.completed,paymentStatus:saved.payment_status,purchasedQuantity:saved.source_quantity,serial:saved.certificate,setName:saved.set_name,listingUuid:saved.url?.match(/\/([0-9a-f-]{36})$/)?.[1]},parse(w.spec));
      if(saved.foreign_language){row.foreign_language=true;[row.status,row.reason]=classify(row,parse(w.spec));}
      row.captured_at=saved.captured_at;row.provenance_note='从电脑已自动采集的官方历史记录同步；'+row.provenance_note;
     }else row=this.ebay(r.row,parse(w.spec));
     const savedRow=this.all('SELECT data FROM sales WHERE watch=? AND item=? AND sold=?',r.watch,row.item_id,row.sold_at)[0],old=savedRow&&parse(savedRow.data);
     if(old?.reason==='店主人工核对')continue;
     if(row.source==='ebay-browser')this.queuePhoto(r.watch,row,parse(w.spec),old);
     this.sql.exec('INSERT OR REPLACE INTO sales VALUES(?,?,?,?)',r.watch,row.item_id,row.sold_at,JSON.stringify(row));
     if(row.source==='ebay-browser')priceWatches.add(r.watch);
    }catch{}}
    for(const watch of priceWatches)this.queueAutoPrice(watch);
    await this.processAutoPrices();
    if(body.guard?.paused&&!this.guard().paused)this.set('guard',{...this.guard(),paused:true,reason:'电脑采集暂停：'+String(body.guard.reason).slice(0,250)});
    if(Number.isFinite(body.guard?.last_request))this.set('guard',{...this.guard(),last_request:Math.max(this.guard().last_request,body.guard.last_request*1000)});
    for(const id of body.ack||[])this.sql.exec('DELETE FROM requests WHERE watch=?',id);
    if(body.ebay_progress && typeof body.ebay_progress==='object' && !Array.isArray(body.ebay_progress)){
     const states=new Set(['queued','running','complete','paused','waiting','failed']);
     const progress=Object.fromEntries(Object.entries(body.ebay_progress).filter(([id,state])=>/^[a-f0-9]{20}$/.test(id)&&states.has(state)));
     if(JSON.stringify(progress)!==JSON.stringify(this.get('ebay_progress',{})))this.set('ebay_progress',progress);
    }
    this.set('bridge_seen',Date.now());await this.schedule();
    if(this.env.RECOGNITION&&this.env.RECOGNITION_SHOP_TOKEN)this.ctx.waitUntil(this.checkNextPhoto());
    return response(200,{ok:true});
   }
   if(method!=='POST')return response(404,{error:'path'});
   if(['/market/sync','/market/daily-open'].includes(path)){await this.schedule();return response(200,{ok:true});}
   if(path==='/market/resume'){this.set('guard',{...this.guard(),paused:false,reason:''});this.set('resume_at',Date.now());this.sql.exec("UPDATE watches SET next_run=?,status='pending' WHERE active=1 AND status='error'",Date.now());}
   else if(path==='/market/settings'){const old=this.config(),rate=body.usd_hkd;if(rate!=null&&(!Number.isFinite(rate)||rate<=1||rate>=20))throw Error('汇率无效');this.set('settings',{...old,daily:body.daily===true,history_enabled:body.history_enabled!==false,usd_hkd:rate??null});}
   else if(['/market/history','/market/collect'].includes(path)){if(!this.all('SELECT id FROM watches WHERE id=? AND active=1',body.id).length)throw Error('库存任务不存在');if(path.endsWith('/collect'))this.sql.exec('INSERT OR REPLACE INTO requests VALUES(?,?)',body.id,Date.now());else this.sql.exec("UPDATE watches SET next_run=0,cursor=0,status='pending',message='历史查询已排队' WHERE id=?",body.id);}
   else if(path==='/market/identity'){const old=this.all('SELECT spec FROM watches WHERE id=?',body.id)[0];if(!old)throw Error('任务不存在');const spec=parse(old.spec),newSpec=await identity({id:'identity-edit',name:body.english_name,no:body.number,edition:body.edition,kind:spec.group.startsWith('raw-')?'raw':spec.group.split('-')[0].toLowerCase(),grade:spec.group.replace('-',' '),condition:spec.group.slice(4),designation:body.label});if(newSpec.identity_error)throw Error(newSpec.identity_error);delete spec.identity_error;delete spec.catalog_id;Object.assign(spec,newSpec,{id:body.id,name:spec.name,identity_override:true});this.sql.exec("UPDATE watches SET spec=?,next_run=0,cursor=0,status='pending',message='匹配資料已核對，歷史查詢已排隊' WHERE id=?",JSON.stringify(spec),body.id);for(const row of this.rows(body.id)){[row.status,row.reason]=classify(row,spec);this.sql.exec('UPDATE sales SET data=? WHERE watch=? AND item=? AND sold=?',JSON.stringify(row),body.id,row.item_id,row.sold_at);}}
   else if(path==='/market/review'){const found=this.rows(body.id).find(r=>r.id===body.sale_id);if(!found||!['include','exclude'].includes(body.action))throw Error('成交不存在');if(body.action==='include'){const w=this.all('SELECT spec FROM watches WHERE id=?',body.id)[0];const mismatch=languageMismatch(found,parse(w.spec));if(mismatch)throw Error(mismatch);}if(body.action==='include'&&found.price_basis==='displayed_conversion')throw Error('换算展示价不能当作原币成交确认');Object.assign(found,{status:body.action==='include'?'included':'excluded',reason:'店主人工核对'});this.sql.exec('UPDATE sales SET data=? WHERE watch=? AND item=? AND sold=?',JSON.stringify(found),body.id,found.item_id,found.sold_at);}
   else return response(404,{error:'该操作仍需在电脑本地服务执行'});
   if(path==='/market/identity'||path==='/market/review')this.queueAutoPrice(body.id);
   await this.schedule();return response(200,{ok:true});
  }catch(e){return response(400,{error:'invalid',message:String(e.message).slice(0,250)});}
 }
}
