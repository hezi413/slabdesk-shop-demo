"use strict";
// Separate from demo histories: only owner-confirmed actions update shop prices.
const SlabMarket = (() => {
  let snapshot=null, errorMessage="", selected="", syncTimer, lastStock="", polling=false, syncBusy=false, nextSyncRetry=0, openedDay="";
  const h=value=>String(value??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&#39;"}[c]));
  const text=(zh,en)=>language==="en"?en:zh;
  const time=value=>value?new Date(value*1000).toLocaleString(language):"—";
  const usd=(value,currency="USD")=>value==null?"—":(currency==="HKD"?"HK$":currency==="USD"?"US$":h(currency)+" ")+Number(value).toLocaleString(language,{maximumFractionDigits:2});
  const percent=value=>value==null?"—":(value>0?"+":"")+value.toFixed(1)+"%";
  const groupName=g=>g?.startsWith("raw-")?text("裸卡 ","Raw ")+g.slice(4):g?.replace("-"," ")||"—";
  async function api(path,body){
    if(path==='')path='/hkd';
    if(/^\/[a-f0-9]{20}\/sales$/.test(path))path='/hkd'+path;
    if(typeof ShopSync!=="undefined"&&ShopSync.configured())return ShopSync.api('/market'+path,body);
    if(typeof location!=="undefined"&&location.hostname==='slabpilot.invalid')throw Error(text('请在共享连接设置填写店舖連線碼','Enter the shop token in shared connection settings'));
    const response=await fetch("/api/market"+path,{method:body?"POST":"GET",headers:body?{"Content-Type":"application/json"}:{},body:body?JSON.stringify(body):undefined,signal:AbortSignal.timeout(12000)});
    let data;try{data=await response.json()}catch{throw Error(text("請用本地行情服務開啟此頁：python -m market.server","Start the market server: python -m market.server"))}
    if(!response.ok)throw Error(data.message||"Request failed");return data;
  }
  const stock=()=>state.items.map(c=>Object.fromEntries(["id","name","no","cardNumber","edition","grade","kind","condition","designation"].map(k=>[k,c[k]])));
  function syncStock(immediate=false){
    clearTimeout(syncTimer);
    const synchronize=async()=>{
      const items=stock(),signature=JSON.stringify(items);
      if(lastStock===signature||syncBusy||Date.now()<nextSyncRetry)return;
      syncBusy=true;
      try{await api("/sync",{items});lastStock=signature;await checkDay();window.dispatchEvent(new Event('slab-market-ready'));await refresh()}catch(e){nextSyncRetry=Date.now()+30000;errorMessage=e.message;if(page==="market")render()}finally{syncBusy=false}
    };
    if(immediate)synchronize();else syncTimer=setTimeout(synchronize,250);
  }
  let languageTools;
  const legacyFields=/补全英文卡名、卡号、系列、版本与语言|補全英文卡名、卡號、系列、版本與語言|第一版采集英文版|English 语言标记/;
  function identityNotice(spec,message){
    if(!spec||!message||!languageTools||!(message===spec?.identity_error||legacyFields.test(message)))return message;
    const issues=languageTools.identityIssues(spec);
    if(issues.length)return issues.map(i=>text(i.hk,i.en)).join(text("；"," "));
    if(!legacyFields.test(message))return message;
    if(languageTools.one(spec.edition)==="English"&&!/English|英文|英版/i.test(spec.edition)){
      return text("已識別為英文。請在「匹配資料」儲存一次，以更新舊語言標記。","Detected English. Save the matching identity to update the old language marker.");
    }
    return text("卡牌資料已齊；服務仍回報缺少資料。請開啟「匹配資料」重新儲存核對。","All fields are present, but the service still flags missing details. Open matching identity and save to recheck.");
  }
  function legacyIdentityMessage(message,lang){
    if(!legacyFields.test(message||""))return message;
    if(lang&&lang!=="English")return text("資料已填齊。此行情服務仍要求英文版，請保留實際卡面語言並更新行情服務。","Fields are complete. This market service still requires English. Keep the printed language and update the service.");
    return text("行情服務仍未接受這份完整資料。請店舖管理員更新行情服務。","The market service still rejects these complete details. Ask the shop administrator to update the service.");
  }
  async function refresh(reportFailure=false){
    try{const next=await api("");
      const oldRateCount=fxRates.size;
      await Promise.all(next.watches.flatMap(w=>[loadRate(latestSale(w.summary)),loadRate(w.summary.previous!=null?{currency:w.summary.currency,sold_at:w.summary.previous_date}:null)]));
      if(!languageTools&&next.watches.some(w=>w.spec?.identity_error||legacyFields.test(w.message)||legacyFields.test(w.history?.message)))languageTools=await loadCardLanguages();const changed=!!errorMessage||JSON.stringify({...next,server_time:0})!==JSON.stringify(snapshot?{...snapshot,server_time:0}:null);snapshot=next;errorMessage="";if((changed||fxRates.size!==oldRateCount)&&['market','home','stock'].includes(page))render();
      if((changed||fxRates.size!==oldRateCount)&&page==="prediction")SlabPrediction.refreshStock();
      return next}
    catch(e){errorMessage=e.message;if(page==="market"||(page==="home"&&typeof CounterPrices==="undefined"))render();if(page==="prediction")SlabPrediction.refreshStock();if(reportFailure===true)throw e}
  }
  function watchFor(c){return snapshot?.watches.find(w=>w.spec.stock_ids.includes(c.id))}
  function cell(c){
    const w=watchFor(c);
    if(!w)return '<span class="sub">'+text("等待建立跟蹤","Tracking pending")+'</span>';
    const s=w.summary,label=w.busy?text("採集中","Collecting"):w.spec.identity_error?identityNotice(w.spec,w.spec.identity_error):s.alert?text("行情變動 ","Price move ")+percent(s.change):s.current!=null?hkdPrice(latestSale(s)):text("等待成交資料","Awaiting sales");
    return '<button class="textbtn" data-act="market:'+w.id+'">'+h(label)+'</button>';
  }
  const shopDay=ms=>new Date(ms+8*3600000).toISOString().slice(0,10);
  async function checkDay(){
    const today=shopDay(Date.now());if(openedDay===today)return;
    await api('/daily-open',{});openedDay=today;
    window.dispatchEvent(new Event('slab-market-ready'));
  }
  const date=value=>value?String(value).slice(0,10):'—';
  const fxRates=new Map(),fxRequests=new Map(),fxRetry=new Map();
  function latestSale(s){
    return s?.latest||(s?.current!=null?{amount:s.current,currency:s.currency,sold_at:s.current_date}:null);
  }
  const rateKey=r=>r.currency+'/'+date(r.sold_at);
  function rateFor(r){
    if(!r)return null;
    return r.currency==='HKD'?{rate:1,date:date(r.sold_at)}:fxRates.get(rateKey(r));
  }
  function hkdAmount(r){
    const fx=rateFor(r);
    return fx&&r.amount!=null?Math.round(r.amount*fx.rate*100)/100:null;
  }
  function hkdPrice(r){
    if(!r||r.amount==null)return '—';
    const amount=hkdAmount(r);
    return amount==null?text('待換算港幣','HKD rate pending')+' ('+usd(r.amount,r.currency)+')':usd(amount,'HKD');
  }
  async function loadRate(r){
    if(!r?.sold_at||!r.currency||rateFor(r))return;
    const key=rateKey(r);
    if(!/^[A-Z]{3}\/\d{4}-\d{2}-\d{2}$/.test(key)||Date.now()<(fxRetry.get(key)||0))return;
    if(fxRequests.has(key))return fxRequests.get(key);
    const request=api('/fx/'+key).then(fx=>{
      if(fx.base!==r.currency||fx.quote!=='HKD'||!Number.isFinite(fx.rate)||fx.rate<=0||!fx.date||fx.date>date(r.sold_at))throw Error('Invalid rate');
      fxRates.set(key,fx);
    }).catch(()=>fxRetry.set(key,Date.now()+60000)).finally(()=>fxRequests.delete(key));
    fxRequests.set(key,request);
    return request;
  }
  function fxNote(r){
    const fx=rateFor(r);
    return usd(r.amount,r.currency)+(r.currency!=='HKD'&&fx?' · 1 '+h(r.currency)+' = HK$'+h(fx.rate)+' · Frankfurter · '+h(fx.date):'');
  }
  const shopReference=w=>hkdAmount(latestSale(w?.summary));
  function needsReview(c,w=watchFor(c)){
    if(!w||w.summary.current==null)return false;
    if(c.marketReview?.reference_key===w.summary.reference_key&&c.marketReview?.shop_price===c.price)return false;
    const ref=shopReference(w);
    return w.summary.alert||(ref!=null&&c.price<ref*.95);
  }
  function referenceSource(s){
    const rows=(s?.current_sources||[]).filter(r=>['historical-archive','fanatics-history'].includes(r.source));
    if(!rows.length)return '';
    return '<div class="meta">'+rows.map(r=>'<a target="_blank" rel="noopener noreferrer" href="'+h(r.url)+'">'+h(r.venue)+' · '+(r.source==='fanatics-history'?text('自動歷史查詢／原頁','Automatic history / source'):text('歷史補錄／原頁','Historical backfill / source'))+'</a> · '+text(r.payment_status==='Paid'?'來源標記已付款':'付款狀態未核實',r.payment_status==='Paid'?'Source marks Paid':'Payment unverified')).join(' · ')+'<br>'+h(s.basis_label)+'</div>';
  }
  function historyStatus(w,alreadyShown){
    if(!snapshot)return "";
    const t=w?.history;
    if(!snapshot.settings.history_enabled)return '<p class="meta">'+text('自動歷史查詢已關閉','Automatic history disabled')+'</p>';
    const message=identityNotice(w?.spec,t?.message)||text('等待建立任務','Queue pending'),lines=[];
    if(message!==alreadyShown)lines.push(text('自動歷史查詢：','Automatic history: ')+h(message));
    if(t?.last_success)lines.push(text('上次成功：','Last success: ')+h(time(t.last_success)));
    if(t?.status==='pending')lines.push(text('排隊時間：','Queued for: ')+h(time(Math.max(t.next_run||0,snapshot.guard?.next_allowed||0))));
    return lines.length?'<p class="meta">'+lines.join('<br>')+'</p>':'';
  }
  function ebayQueueMessage(data){
    if(data?.guard?.paused)return text('eBay 已排隊，採集暫停中','eBay check queued. Collection is paused.');
    if(data?.bridge?.connected===false)return text('eBay 已排隊，等待電腦採集端連線','eBay check queued. Waiting for the desktop collector.');
    return text('eBay 已排隊，等待電腦採集','eBay check queued. Waiting for the desktop collector to pick it up.');
  }
  function collectionStatus(w){
    const message=w.busy?text('採集中','Collecting'):identityNotice(w.spec,w.message);
    const edit=w.spec.identity_error||legacyFields.test(w.history?.message)||legacyFields.test(w.message);
    const button=edit?'<div><button class="textbtn" data-market="identity" data-identity-watch="'+h(w.id)+'">'+text('匹配資料','Matching identity')+'</button></div>':'';
    const ebay=w.ebay_requested?'<p class="meta">'+h(ebayQueueMessage(snapshot))+'</p>':'';
    return h(message)+historyStatus(w,message)+ebay+button;
  }
  const reviewReasons=new Map([
    ['议价金额未公开',['議價成交金額未公開','Accepted offer amount not disclosed']],
    ['议价金额未公开，展示标价不参与涨跌计算',['議價成交金額未公開','Accepted offer amount not disclosed']],
    ['未确认已付款',['成交記錄未確認已付款','Payment not confirmed']],
    ['历史成交尚未确认已付款，不参与价格计算',['成交記錄未確認已付款','Payment not confirmed']],
    ['裸卡卡况未确认',['成交記錄未註明裸卡卡況','Raw card condition unconfirmed']],
    ['成交語言待確認',['成交記錄未確認卡牌語言','Card language unconfirmed in sale record']],
    ['成交金额或方式待核实',['成交金額或交易方式未核實','Sale amount or format unverified']],
    ['成交金额未核实；需要拍卖出价证据或人工核对，不能直接使用标价',['成交金額未核實，需核對出價記錄或實際成交金額','Sale amount unverified; check bids or the actual sale amount']],
    ['换算展示价缺少成交方式证据，不参与参考价计算',['只有換算標價，成交方式未核實','Converted listing price only; sale format unverified']],
    ['CGC 标签等级需核对',['CGC 標籤等級待核對','CGC label grade unconfirmed']],
    ['CGC 标签体系未确认',['CGC 標籤類別未確認','CGC label type unconfirmed']]
  ]);
  function reviewReason(row){
    const reason=String(row.reason||'').trim(),labels=reviewReasons.get(reason);
    return labels?text(...labels):reason||text('來源未提供待核實原因','No review reason provided');
  }
  function earlierSale(w){
    const latest=w?.summary.latest;
    if(!latest)return '';
    const newer=Date.parse(w.pending_latest?.sold_at)>Date.parse(latest.sold_at);
    return '<b>'+hkdPrice(latest)+'</b><div class="meta">'+text('最近可用成交','Latest eligible sale')+' · '+h(date(latest.sold_at))+(latest.url?' · <a target="_blank" rel="noopener noreferrer" href="'+h(latest.url)+'">'+h(latest.venue||(latest.source?.startsWith('ebay')?'eBay':text('成交原頁','Sale record')))+'</a>':'')+'</div>'+
      (newer?'<div class="meta">'+text('較新記錄：','Newer record: ')+h(reviewReason(w.pending_latest))+'</div>':'');
  }
  function priceCell(c){
    const w=watchFor(c),s=w?.summary;
    const markup=(s?.current!=null?'<b>'+hkdPrice(latestSale(s))+'</b><div class="meta">'+date(s.current_date)+' · '+s.age_days+text(' 天前',' days ago')+' · '+s.current_count+text(' 筆',' sales')+'</div>'+referenceSource(s):'<span class="sub">'+(w?.pending_latest?h(reviewReason(w.pending_latest)):text('尚未取得參考價','No reference yet'))+'</span>'+(w?.pending_latest?'<div class="meta">'+date(w.pending_latest.sold_at)+' · '+text('頁面標價（非成交價） ','Listing amount (not sale price) ')+usd(w.pending_latest.amount,w.pending_latest.currency)+'</div>':''));
    return (earlierSale(w)||markup)+historyStatus(w);
  }
  function moveCell(c){
    const s=watchFor(c)?.summary;
    return s?.change!=null?'<span class="'+(s.change>0?'pos':'neg')+'">'+percent(s.change)+'</span><div class="meta">'+text('較 ','vs ')+date(s.previous_date)+'</div>':'<span class="sub">'+text(s?.current!=null?'只有一個成交日':'—',s?.current!=null?'One sale date':'—')+'</span>';
  }
  function dashboard(){
    if(!snapshot)return (typeof ShopSync!=="undefined"?ShopSync.banner():'')+'<section class="panel market-detail"><h2>'+text('架上庫存行情','Shelf price watch')+'</h2><p>'+h(errorMessage||text('正在讀取已保存行情，並檢查今日更新…','Loading saved prices and checking today’s update…'))+'</p></section>';
    const candidates=state.items.filter(c=>needsReview(c));
    const watches=snapshot.watches,today=shopDay(Date.now());
    const checked=watches.filter(w=>[w.last_attempt,w.history?.last_attempt].some(t=>t&&shopDay(t*1000)===today)).length;
    return (typeof ShopSync!=="undefined"?ShopSync.banner():'')+'<section class="panel market-detail" data-literal><div class="panelhead"><div><h2>'+text('架上庫存 · 調價提醒','Shelf inventory · pricing review')+'</h2><p class="meta">'+text('每日首次開啟自動檢查；同一天不重複採集。保留最近已取得的成交，不限七日。','First opening each day queues an update. Saved latest sales remain visible regardless of age.')+'</p></div><button class="btn" data-market="settings">'+text('採集設定','Collector settings')+'</button></div>'+
      '<div class="band">'+[[text('需要核對店價','Review shop price'),candidates.length],[text('已有參考價','With reference price'),watches.filter(w=>w.summary.current!=null).length],[text('今日已嘗試檢查','Checked today'),checked+' / '+watches.length]].map(([a,b])=>'<div class="metric"><div><small>'+a+'</small><div class="num">'+b+'</div></div></div>').join('')+'</div>'+
      (snapshot.guard?.paused?'<p class="market-banner">'+text('採集保護性暫停：','Collection paused: ')+h(snapshot.guard.reason)+' <button class="btn" data-market="resume">'+text('檢查後恢復','Review and resume')+'</button></p>':'')+
      (errorMessage?'<p class="err">'+h(errorMessage)+'</p>':'')+
      (candidates.length?'<div class="market-review-list">'+candidates.sort((a,b)=>(watchFor(b).summary.change||0)-(watchFor(a).summary.change||0)).map(c=>{const w=watchFor(c),s=w.summary,ref=shopReference(w);return '<article class="market-review-item"><div><b>'+h(c.name)+' · '+h(groupName(w.spec.group))+'</b><p>'+text('店價 ','Shop ')+money(c.price)+' · '+text('線上參考 ','Online reference ')+hkdPrice(latestSale(s))+' <b class="'+(s.change>=0?'pos':'neg')+'">'+percent(s.change)+'</b></p><small>'+text('成交日期 ','Sale date ')+date(s.current_date)+' · '+s.age_days+text(' 天前',' days ago')+(ref!=null&&c.price<ref*.95?' · '+text('店價低於參考，優先核價','Shop below reference: review first'):'')+'</small></div><button class="btn primary" data-act="market:'+w.id+'">'+text('核對並調價','Review price')+'</button></article>'}).join('')+'</div>':'<p>'+text('目前沒有新的調價提醒。下方保留每張卡最近的參考價格；金額待核實的記錄會明確標示。','No new pricing review. Latest references remain below; unverified amounts are labelled.')+'</p>')+
      (snapshot.settings.provider==='browser'?'<p class="meta">'+text(snapshot.bridge?.connected?'瀏覽器採集已連接':'等待瀏覽器採集連接',snapshot.bridge?.connected?'Browser collector connected':'Waiting for browser collector')+'</p>':'')+'<p class="smallnote">'+text('參考成交可能較舊，列表顯示最近一筆可用成交的港幣金額；漲跌按同口徑每日中位數比較。不同版本、評級與裸卡卡況分開。僅提醒，改價由店主確認。','Sales may be old. Latest prices show individual sales in HKD. Trends compare daily medians on the same currency and price basis. Variants, grades and raw conditions stay separate. Price changes require owner approval.')+'</p></section>';
  }
  function view(){
    if(!snapshot)return dashboard();
    const watches=snapshot.watches;
    const w=watches.find(x=>x.id===selected)||watches[0];if(w)selected=w.id;
    return '<div data-literal class="market-view"><div class="heading"><div><h1>'+text('庫存最新行情','Latest inventory prices')+'</h1><p class="sub">'+text('看最近成交、發現漲跌、核對店價','Latest sales, market moves and shop pricing')+'</p></div></div>'+dashboard()+
      '<section class="panel"><div class="tablewrap"><table class="table"><thead><tr>'+[text('卡款 / 版本','Card / variant'),text('卡況 / 評級','Condition / grade'),text('最新成交參考','Latest reference'),text('較上次成交','vs prior sale date'),text('成交日期','Sale date'),text('下次檢查','Next check'),text('採集狀態','Collector status')].map(x=>'<th>'+x+'</th>').join('')+'</tr></thead><tbody>'+watches.map(x=>'<tr class="market-watch '+(x.id===selected?'selected':'')+'" data-watch="'+x.id+'" tabindex="0"><td><b>'+h(x.spec.name)+'</b><div class="meta">'+h(x.spec.edition)+'</div></td><td>'+h(groupName(x.spec.group))+'</td><td>'+(earlierSale(x)||hkdPrice(latestSale(x.summary))+referenceSource(x.summary))+(x.summary.current==null&&x.pending_latest?'<div class="meta">'+h(reviewReason(x.pending_latest))+'</div>':'')+'</td><td class="'+(x.summary.change>0?'pos':'neg')+'">'+percent(x.summary.change)+'</td><td>'+date(x.summary.current_date)+(x.summary.age_days!=null?'<div class="meta">'+x.summary.age_days+text(' 天前',' days ago')+'</div>':'')+'</td><td>'+h(snapshot.settings.daily?time(x.next_run):text('已暫停','Paused'))+'</td><td>'+collectionStatus(x)+'</td></tr>').join('')+'</tbody></table></div></section>'+(w?detail(w):'')+'<details class="panel"><summary>'+text('採集紀錄','Collection log')+'</summary>'+snapshot.jobs.map(j=>'<p>'+h(time(j.started))+' · '+h(j.status)+' · '+h(j.message)+'</p>').join('')+'</details></div>';
  }
  function detail(w){
    const s=w.summary,cfg=snapshot.settings;
    const currentDate=s.current_date?date(s.current_date)+' · '+s.age_days+text(' 天前',' days ago')+' · '+s.current_count+text(' 筆',' sales'):'—';
    const pending=w.pending_latest;
    return '<section class="panel market-detail"><div class="panelhead"><div><h2>'+h(w.spec.name)+' · '+h(groupName(w.spec.group))+'</h2><p class="meta">'+text('上次成功檢查：','Last successful check: ')+h(time(Math.max(w.last_success||0,w.history?.last_success||0)))+'</p></div><div class="actions">'+[['history',text('查詢歷史成交','Query sale history')],['collect',text('檢查 eBay','Check eBay')],['sales',text('成交記錄 / 核對','Sales / verify')],['identity',text('匹配資料','Identity')],['import',text('匯入記錄','Import records')]].map(([a,b])=>'<button class="btn" data-market="'+a+'">'+b+'</button>').join('')+'</div></div>'+
      historyStatus(w)+'<div class="details">'+[[text('最新成交參考','Latest sale reference'),hkdPrice(latestSale(s))],[text('成交日期','Sale date'),currentDate],[text('上一成交日參考','Prior sale date reference'),hkdPrice({amount:s.previous,currency:s.currency,sold_at:s.previous_date})+(s.previous!=null?' · '+s.previous_count+text(' 筆',' sales'):'')],[text('價格變動','Price move'),percent(s.change)]].map(([a,b])=>'<div><small>'+a+'</small><b>'+b+'</b></div>').join('')+'</div>'+
      (s.latest?'<p>'+text('最近一筆成交：','Latest individual sale: ')+hkdPrice(s.latest)+' · '+fxNote(s.latest)+' · '+h(time(Date.parse(s.latest.sold_at)/1000))+'</p>':'')+
      (s.previous!=null?'<p>'+text('比較日期：','Compared dates: ')+date(s.previous_date)+' → '+date(s.current_date)+text('；同日多筆取中位數。','; same-day sales use the median.')+'</p>':'')+
      (s.current==null?'<p class="market-banner">'+text('尚未取得可用成交金額；不會填入模擬價格。','No usable sale amount yet; no simulated price is substituted.')+'</p>':'<p class="market-banner">'+h(s.basis_label)+' · '+text('歷史成交不因時間較舊而隱藏；請結合成交日期核價。','Historical prices stay visible. Check their dates when pricing.')+'</p>')+
      referenceSource(s)+(s.current_sources||[]).filter(r=>['historical-archive','fanatics-history'].includes(r.source)).map(r=>'<p class="smallnote">'+h(r.provenance_note)+' · '+text('資料核對日：','Evidence checked: ')+h(r.checked_on)+(r.certificate?' · PSA #'+h(r.certificate):'')+'</p>').join('')+
      (pending?'<p>'+text('最近待核實記錄：','Latest pending record: ')+date(pending.sold_at)+' · '+h(reviewReason(pending))+'<br>'+text('頁面標價（不當作成交價）：','Displayed listing amount (not a verified sale price): ')+usd(pending.amount,pending.currency)+'</p>':'')+
      (!w.fresh?'<p class="smallnote">'+text('尚待完成今日檢查，以上仍顯示已保存的歷史資料。','Today’s check may be pending; saved historical evidence remains visible.')+'</p>':'')+
      '<div class="actions"><button class="btn primary" data-market="price">'+text('調整店價與價簽','Adjust shop price and label')+'</button><button class="btn" data-market="ack" '+(s.current==null?'disabled':'')+'>'+text('已核價，保留店價','Reviewed; keep shop price')+'</button></div>'+diagnostic(w)+'</section>';
  }
  function diagnostic(w){
    const d=w.diagnostics;if(!d)return '';
    const c=w.coverage;
    const archiveNote=d.history_records?'<p>'+text('另有歷史拍賣補錄：','Additional auction archive records: ')+d.history_records+' · '+text('可用：','Eligible: ')+d.history_eligible+text('；不計入搜尋讀取條數或爬取成功次數。','; excluded from search-read counts and collector success counts.')+'</p>':'';
    return '<details class="market-banner"><summary>'+text("採集與匹配詳情","Collection and matching details")+'<p>'+text('自動歷史查詢已保存：','Automatic history records saved: ')+(d.automatic_history_records||0)+' · '+text('符合條件：','Eligible: ')+(d.automatic_history_eligible||0)+'</p>'+Object.entries(d.automatic_history_reasons||{}).map(([reason,n])=>'<p>'+h(reason)+'：'+n+'</p>').join('')+'</summary><p>'+text("已保存搜尋記錄 ","Saved search records: ")+d.read_records+' · '+text("同款同評級標題候選 ","Identity/grade candidates: ")+d.identity_candidates+' · '+text("其他或不符 ","Other/mismatched: ")+d.excluded+'<br>'+text("候選待核實 ","Candidates pending review: ")+d.pending+' · '+text("其中議價 ","Of these, offers: ")+d.offer_pending+' · '+text("可用參考價 ","Eligible reference prices: ")+d.eligible+'</p><p>'+text("採集條數不是同款成交數；60 是每頁讀取上限。標題候選仍需確認語言和成交金額，只有一個成交日也顯示價格，有上一個成交日才計算漲跌。此結果不能證明 eBay 全站沒有同款成交。","Read count is not a count of comparable sales; 60 is the per-page read limit. Candidates still require language and price verification. One sale date provides a price; a prior sale date is required for a change. This does not establish that no comparable sales exist across eBay.")+'</p>'+(c?'<p>'+text("最近搜尋頁顯示結果數（非同款數）：","Latest reported search count (not comparable count): ")+(c.result_count??'—')+' · '+text("本次讀取：","Read this time: ")+c.read_records+(c.related_results?' · '+text("含放寬關鍵詞的相關結果","Includes broadened/related results"):'')+'</p>':'<p>'+text("舊記錄未保存搜尋頁結果數，無法據此判定搜尋是否完整。","Older records lack search coverage metadata; completeness is unknown.")+'</p>')+archiveNote+'<details><summary>'+text("查看篩選原因數量","Filter reason counts")+'</summary>'+Object.entries(d.reasons).map(([reason,n])=>'<p>'+h(reason)+'：'+n+'</p>').join('')+'</details></details>';
  }
  function current(){return snapshot?.watches.find(x=>x.id===selected)}
  async function run(action){
    const w=current();
    try{
      if(action==='retry'){lastStock='';nextSyncRetry=0;syncStock();return refresh()}
      if(action==='settings')return settings();
      if(action==='pairing'){const p=await api('/browser-pairing');return modal(text("瀏覽器配對碼","Browser pairing code"),'<div data-literal><p>'+text("只提供本地採集任務的讀寫權限，請勿分享。擴展尚需你審閱並安裝。","Grants local collector access. Do not share. Review and install the extension first.")+'</p><input class="field" readonly value="'+h(p.token)+'"></div>',"marketPairing")}
      if(action==='resume')return resumeDialog();
      if(action==='collect'){
        if(w.ebay_requested){toast(ebayQueueMessage(snapshot));return}
        const usesDesktop=snapshot.settings.cloud||snapshot.settings.provider==='browser';
        await api('/collect',{id:w.id});
        toast(usesDesktop?ebayQueueMessage(snapshot):text('已送出 eBay 查詢','eBay check submitted'));
        return refresh();
      }
      if(action==='history'){await api('/history',{id:w.id});return refresh()}
      if(action==='sales')return sales(w);
      if(action==='import')return importDialog(w);
      if(action==='identity')return identity(w);
      if(action==='price')return price(w);
      if(action==='ack'){if(role!=="老板")return toast(text('請切換至店主身份','Switch to owner'));for(const c of state.items.filter(c=>w.spec.stock_ids.includes(c.id)))c.marketReview={reference_key:w.summary.reference_key,shop_price:c.price};save();render();return}
    }catch(e){toast(w?.spec?.identity_error&&/卡名|卡號|卡号|語言|语言|盒標|评级|評級/.test(e.message)?identityNotice(w.spec,e.message):e.message)}
  }
  function resumeDialog(){
    modal(text("人工檢查後恢復","Resume after manual review"),'<form id="market-resume" data-literal><p>'+h(snapshot.guard?.reason)+'</p>'+(snapshot.settings.provider==='browser'?'<p>'+text("請先人工檢查 eBay 登入或驗證提示。若擴展已自動停用，請在擴展彈窗重新勾選啟用並儲存，再於此恢復。","First review eBay sign-in or verification manually. If the extension disabled itself, enable it again and save in its popup before resuming here.")+'</p>':'')+'<label><input type="checkbox" required> '+text("我已確認帳號及驗證狀態正常，允許按現有頻率再嘗試；理解仍有受限風險。","I checked account and verification status and allow another attempt under current limits, understanding restriction risk remains.")+'</label><button class="btn primary">'+text("恢復採集","Resume collection")+'</button></form>',"marketResume");
    $('#market-resume').onsubmit=async e=>{e.preventDefault();try{await api('/resume',{});closeModal();await refresh()}catch(e){error(e.message)}};
  }
  function settings(){
    const cfg=snapshot.settings;
    if(cfg.cloud){
      modal(text('共享行情設定','Shared market settings'),'<form id="cloud-market-settings" data-literal><p>'+text('手机和电脑共享库存及价格；Fanatics 历史查询由云端每日执行。eBay 登录采集仍需要电脑 Edge 和本地服务在线。','Inventory and prices are shared. Fanatics history runs daily in the cloud; eBay requires the desktop collector and Edge.')+'</p><label><input type="checkbox" name="daily" '+(cfg.daily?'checked':'')+'> '+text('每日自动更新','Daily automatic updates')+'</label><label><input type="checkbox" name="history_enabled" '+(cfg.history_enabled?'checked':'')+'> '+text('自动查询历史成交','Automatic sale history')+'</label><label>USD/HKD<input class="field" name="rate" type="number" step="0.0001" value="'+(cfg.usd_hkd??'')+'"></label><button class="btn primary">'+text('保存共享設定','Save shared settings')+'</button></form>','cloudMarketSettings');
      document.querySelector('#cloud-market-settings').onsubmit=async e=>{e.preventDefault();try{const f=e.target;await api('/settings',{daily:f.daily.checked,history_enabled:f.history_enabled.checked,usd_hkd:f.rate.value?Number(f.rate.value):null});closeModal();await refresh()}catch(e){error(e.message)}};
      return;
    }
    modal(text("每日採集設定","Daily collector settings"),'<form id="market-settings" data-literal><label>'+text("數據源","Data source")+'<select class="field" name="provider"><option value="ebay" '+(cfg.provider==='ebay'?'selected':'')+'>'+text("eBay 公開成交頁（無密鑰，可能被拒絕）","eBay sold pages (no key; access may be denied)")+'</option><option value="compsapi" '+(cfg.provider==='compsapi'?'selected':'')+'>CompsAPI</option><option value="browser" '+(cfg.provider==="browser"?"selected":"")+'>Edge browser bridge</option></select></label><button type="button" class="btn" data-market="pairing">'+text("瀏覽器配對碼","Browser pairing code")+'</button><p class="smallnote">'+text("全局一次一個任務，日常任務至少間隔 3 分鐘；遇到驗證、限流或拒絕即暫停。不設每日固定次數上限。這些限制不能保證不封號。","One task at a time with a 3-minute minimum gap. No fixed daily count cap. Challenges, rate limits or denials pause collection. These limits do not guarantee account safety.")+'</p><label><input type="checkbox" name="history_enabled" '+(cfg.history_enabled!==false?'checked':'')+'> '+text('自動查詢 Fanatics 歷史成交（無需密鑰）；新卡入庫及每日更新','Query Fanatics history automatically (no key); on entry and daily')+'</label><p class="smallnote">'+text('歷史查詢不限最近幾日，按系列、版本、語言及評級／裸卡卡況匹配，只使用來源確認已付款的成交；平台沒有收錄時會顯示未找到。與 eBay 共用暫停保護和請求間隔。','History has no date cutoff. Match variant, language and grade/raw condition; only source-confirmed paid sales are eligible. No matching archived sale is reported explicitly. Shares the eBay pause protection and request interval.')+'</p><label>CompsAPI API key<input class="field" name="api_key" type="password" autocomplete="off" placeholder="'+text(cfg.has_key?'已配置；留空保留':'尚未配置',cfg.has_key?'Configured; leave blank to keep':'Not configured')+'"></label><p class="meta">'+text("密鑰只保留在本地服務記憶體，重啟後需重新填寫；也可啟動前設定 COMPSAPI_KEY 環境變數。不會寫入瀏覽器或回傳給頁面。","Keys stay in server memory only and must be re-entered after restart, or set COMPSAPI_KEY before startup. Keys are never saved in browser storage or returned to the page.")+'</p><label><input type="checkbox" name="clear_key"> '+text("清除已存密鑰","Clear configured key")+'</label><label><input type="checkbox" name="browser_once" '+(cfg.browser_once!==false?"checked":"")+'> '+text("瀏覽器只驗證一次，完成後自動暫停","Browser single-run verification; pause automatically afterward")+'</label><label><input type="checkbox" name="daily" '+(cfg.daily?'checked':'')+'> '+text("入庫後立即排隊，之後每個營業日首次開啟檢查一次","Queue new cards automatically; check once per Shanghai calendar day")+'</label><label>'+text("USD/HKD 換算匯率（選填，手動設定）","USD/HKD conversion rate (optional, manual)")+'<input class="field" type="number" step="0.0001" min="1.0001" max="19.9999" name="usd_hkd" value="'+(cfg.usd_hkd??'')+'"></label><p class="smallnote">'+text("每個卡款、版本及卡況／評級共用一個任務。CompsAPI 每次讀取最多 240 筆；可能有樣本截斷。第三方成交金額仍需核對。","One task per card variant and condition/grade. CompsAPI reads up to 240 sales per request; results may be incomplete. Verify third-party sale prices.")+'</p><div class="actions"><button class="btn primary">'+text("儲存設定","Save settings")+'</button></div></form>',"marketSettings");
    $('#market-settings').onsubmit=async e=>{e.preventDefault();const f=e.target;try{await api('/settings',{provider:f.provider.value,api_key:f.api_key.value,clear_key:f.clear_key.checked,daily:f.daily.checked,browser_once:f.browser_once.checked,history_enabled:f.history_enabled.checked,usd_hkd:f.usd_hkd.value?Number(f.usd_hkd.value):null});closeModal();await refresh();toast(text("採集設定已儲存","Collector settings saved"))}catch(e){error(e.message)}};
  }
  async function identity(w){
    const langs=await loadCardLanguages(),selected=langs.one(w.spec.edition);
    const isCGC=w.spec.group?.startsWith("CGC-");
    const field=(key,title,value)=>'<label>'+title+'<input class="field" name="'+key+'" value="'+h(value)+'"></label>';
    const cgc=isCGC?'<label>'+text('CGC 盒標等級','CGC label designation')+'<select class="field" name="label"><option value="">—</option>'+['pristine','gem-mint','legacy-perfect','legacy-gem-mint'].map(v=>'<option '+(v===w.spec.label?'selected':'')+'>'+v+'</option>').join('')+'</select></label>':'';
    modal(text("補全匹配資料","Edit matching identity"),'<form id="market-identity" novalidate data-literal>'+
      field('english_name',text('英文卡名','English card name'),w.spec.en)+field('number',text('卡號','Card number'),w.spec.number)+
      field('edition',text('系列／版本','Set / variant'),langs.strip(w.spec.edition))+cardLanguageSelect(langs,selected)+cgc+
      '<p class="smallnote">'+text("修改後會重新核對成交記錄。","Saving rechecks the sale records.")+'</p><button class="btn primary">'+text("儲存匹配資料","Save matching identity")+'</button></form>',"marketIdentity");
    const form=$('#market-identity'),inputs=form.elements;
    for(const el of form.querySelectorAll('input,select')){
      const note=document.createElement('small');note.id='issue-'+el.name;note.className='identity-issue';note.hidden=true;
      el.setAttribute('aria-describedby',note.id);el.after(note);
    }
    let languageEdited=false;
    function draft(){
      return {en:inputs.english_name.value.trim(),number:inputs.number.value.trim(),edition:[langs.strip(inputs.edition.value),inputs.card_language.value].filter(Boolean).join(" · "),group:w.spec.group,label:inputs.label?.value||""};
    }
    function validate(){
      const spec=draft();
      const issues=langs.identityIssues({...spec,name:w.spec.en?'':w.spec.name});
      if(!languageEdited&&!selected&&!inputs.card_language.value){
        const original=langs.identityIssues(w.spec).find(i=>i.field==='card_language');
        if(original){const i=issues.findIndex(i=>i.field==='card_language');if(i>=0)issues[i]=original;}
      }
      for(const el of form.querySelectorAll('input,select')){
        const issue=issues.find(i=>i.field===el.name),note=form.querySelector('#issue-'+el.name);
        el.setAttribute('aria-invalid',String(!!issue));note.hidden=!issue;note.textContent=issue?text(issue.hk,issue.en):'';
      }
      const general=issues.filter(i=>!form.elements.namedItem(i.field)).map(i=>text(i.hk,i.en));
      $('#error').textContent=general.join(text("；"," "));
      return issues;
    }
    form.oninput=form.onchange=e=>{if(e.target.name==='card_language')languageEdited=true;validate()};
    const initial=validate();
    if(!initial.length&&w.spec.identity_error)$('#error').textContent=identityNotice(w.spec,w.spec.identity_error);
    form.onsubmit=async e=>{
      e.preventDefault();const issues=validate();
      if(issues.length){inputs.namedItem(issues[0].field)?.focus();return}
      const spec=draft();
      try{await api('/identity',{id:w.id,english_name:spec.en,number:spec.number,edition:spec.edition,label:spec.label})}
      catch(err){error(legacyIdentityMessage(err.message,inputs.card_language.value));return}
      try{
        const next=await refresh(true);
        if(!form.isConnected)return;
        const saved=next.watches.find(x=>x.id===w.id);
        if(saved?.spec.identity_error){
          const issues=langs.identityIssues(saved.spec);
          error(issues.length?issues.map(i=>text(i.hk,i.en)).join(text("；"," ")):text("服務已接受儲存，但仍保留舊的缺項標記。請管理員更新行情服務，毋須重填。","Saved, but the service still retains an old missing-field flag. Ask the administrator to update the market service."));
          return;
        }
        closeModal();
      }
      catch(err){if(form.isConnected)error(text('已儲存；未能讀取最新查詢狀態。','Saved; could not read the latest query status.')+' '+err.message)}
    };
  }
  async function sales(w){
    const data=await api('/'+w.id+'/sales');
    const fxCell=(r,i)=>'<span data-sale-fx="'+i+'">'+hkdPrice(r)+' · '+fxNote(r)+'</span>';
    modal(text("成交記錄與匹配依據","Sales and matching evidence"),'<div data-literal><p class="smallnote">'+text("只有同版本、同卡況／評級的已納入記錄參與計算。點開原連結核對後，可人工確認或排除。","Only included sales matching the exact variant and condition/grade are used. Check original listings before verifying.")+'</p><div class="market-sales">'+data.rows.map((r,i)=>'<article class="market-sale"><a target="_blank" rel="noopener noreferrer" href="'+h(r.url)+'">'+h(r.title)+'</a><p>'+fxCell(r,i)+' · '+h(r.sold_at.slice(0,10))+' · '+h(groupName(r.group))+' · '+h(r.venue||r.source)+' · '+h(r.sale_format||'unknown')+' · '+(r.bids||0)+' bids'+'</p><p><span class="pill">'+h(r.status)+'</span> '+h(r.reason)+(r.source==='historical-archive'?' · '+h(r.price_basis==='fanatics_premium'?'含买家佣金':'平台 Sold 金额，佣金未单独核实'):'')+(r.price_basis==="displayed_conversion"?' · '+text("換算展示參考價；付款未核實","Converted reference quote; actual payment not verified"):'')+'</p><button class="btn" data-verify="'+h(r.id)+'">'+text("人工核對","Verify")+'</button> <button class="btn" data-exclude="'+h(r.id)+'">'+text("排除","Exclude")+'</button></article>').join('')+(data.rows.length?'':'<p>'+text("尚無成交。採集成功或匯入真實記錄後顯示；不會填入演示價格。","No sales yet. Collect or import real records; demo prices are never inserted here.")+'</p>')+'</div></div>',"marketSales");
    const cells=Array.from(document.querySelectorAll('[data-sale-fx]'));
    async function fillRates(){
      for(let i=0;i<cells.length&&cells[i].isConnected;i+=6){
        await Promise.all(cells.slice(i,i+6).map(async cell=>{
          const r=data.rows[Number(cell.dataset.saleFx)];
          await loadRate(r);
          if(cell.isConnected)cell.innerHTML=hkdPrice(r)+' · '+fxNote(r);
        }));
      }
    }
    void fillRates();
    document.querySelectorAll('[data-verify]').forEach(b=>b.onclick=()=>verify(w,data.rows.find(r=>r.id===b.dataset.verify)));
    document.querySelectorAll('[data-exclude]').forEach(b=>b.onclick=async()=>{try{await api('/review',{id:w.id,sale_id:b.dataset.exclude,action:'exclude'});await refresh();await sales(w)}catch(e){error(e.message)}});
  }
  function verify(w,r){
    const groups=['raw-NM','raw-LP','raw-MP','raw-HP','raw-DMG',...['PSA','CGC'].flatMap(org=>['1','1.5','2','2.5','3','3.5','4','4.5','5','5.5','6','6.5','7','7.5','8','8.5','9','9.5','10'].map(g=>org+'-'+g))];
    modal(text("確認可比成交","Verify comparable sale"),'<form id="market-verify" data-literal><p>'+h(r.title)+'</p><p>'+hkdPrice(r)+' · '+fxNote(r)+' · '+h(r.sold_at.slice(0,10))+'</p><label>'+text("卡況／評級","Condition / grade")+'<select class="field" name="group">'+groups.map(g=>'<option '+(g===r.group?'selected':'')+'>'+g+'</option>').join('')+'</select></label><label>CGC label<select class="field" name="label"><option value="">—</option>'+['pristine','gem-mint','legacy-perfect','legacy-gem-mint'].map(l=>'<option '+(l===r.label?'selected':'')+'>'+l+'</option>').join('')+'</select></label><label><input required type="checkbox"> '+text("我已核對原成交，確認是同卡名、卡號、版本、語言，且以上金額為實際單張成交價。","I checked the original sale: exact card, number, variant, language, and actual price for a single card.")+'</label><div class="actions"><button class="btn primary">'+text("確認納入","Include verified sale")+'</button></div></form>',"marketVerify");
    $('#market-verify').onsubmit=async e=>{e.preventDefault();try{await api('/review',{id:w.id,sale_id:r.id,action:'include',group:e.target.group.value,label:e.target.label.value||null});await refresh();await sales(w)}catch(e){error(e.message)}};
  }
  function importDialog(w){
    modal(text("匯入真實成交 JSON","Import real sales JSON"),'<form id="market-import" data-literal><p>'+text("可匯入你已取得的成交記錄。匯入不會冒充爬取成功，也不會更改每日任務的成功時間。","Import existing sales records. Imports never count as a successful crawl or change the last-success time.")+'</p><p class="meta">'+text("欄位：item_id、title、price、currency（三位幣種代碼）、last_sold（ISO 日期）、price_confirmed（確認實際成交價後才設 true）。CGC 可附 label。","Fields: item_id, title, price, currency (three-letter code), last_sold (ISO date), price_confirmed (true only when verified). CGC may include label.")+'</p><label>JSON<textarea required class="field" rows="10" name="records" placeholder="[]"></textarea></label><button class="btn primary">'+text("匯入並匹配","Import and match")+'</button></form>',"marketImport");
    $('#market-import').onsubmit=async e=>{e.preventDefault();try{const data=await api('/import',{id:w.id,items:JSON.parse(e.target.records.value)});closeModal();await refresh();toast(text('新增 '+data.added+' 筆；無效 '+data.invalid+' 筆','Added '+data.added+'; invalid '+data.invalid))}catch(e){error(e.message)}};
  }
  function price(w){
    if(role!=="老板")return toast(text('請切換至店主身份','Switch to owner'));
    const cards=state.items.filter(c=>w.spec.stock_ids.includes(c.id));
    const ref=shopReference(w);
    modal(text('核對並調整店價','Review and adjust shop price'),'<form id="market-price" data-literal><p>'+text('最新參考：','Latest reference: ')+hkdPrice(latestSale(w.summary))+' · '+date(w.summary.current_date)+'</p><p>'+text('參考價按成交日期折算港幣。建議價依參考價及庫存溢價填入，可修改後確認。沒有可靠參考價時，由你自行填寫店價。','References use historical HKD rates. A reference plus stock markup can prefill a suggestion. Review and edit it; enter your own price if no reliable reference exists.')+'</p><label>'+text('選擇庫存','Stock entry')+'<select class="field" name="stock">'+cards.map(c=>'<option value="'+h(c.id)+'">'+h(c.loc)+' · '+money(c.price)+'</option>').join('')+'</select></label><label>'+text('確認店價（HK$）','Shop price (HK$)')+'<input required class="field" name="price" type="number" min="0.01" max="99999999" step="0.01"></label><button class="btn primary">'+text('確認更新店價與價簽','Confirm shop price and label')+'</button></form>',"marketPrice");
    const form=$('#market-price');const fill=()=>{const c=byId(form.stock.value);form.price.value=round(ref!=null?ref*(1+(Number(c.markup)||0)/100):c.price)};fill();form.stock.onchange=fill;
    form.onsubmit=async e=>{e.preventDefault();const v=Number(form.price.value);if(!Number.isFinite(v)||v<=0||v>99999999)return;try{const currentState=await api('');const currentWatch=currentState.watches.find(x=>x.id===w.id);if(!currentWatch||!currentWatch.spec.stock_ids.includes(form.stock.value)||currentWatch.summary.reference_key!==w.summary.reference_key)throw Error(text('參考價已變更，請重新核對','Reference changed; review again'));const c=byId(form.stock.value);reprice(c,round(v),'庫存成交行情 · 店主確認');c.marketReview={reference_key:w.summary.reference_key,shop_price:c.price};save();closeModal();render();toast(text('已更新店價與價簽','Shop price and label updated'))}catch(e){error(e.message)}};
  }
  document.addEventListener('click',e=>{const b=e.target.closest('[data-market],[data-watch],[data-market-stock]');if(!b)return;if(b.dataset.marketStock){SlabMarket.open(b.dataset.marketStock);return}if(b.dataset.identityWatch)selected=b.dataset.identityWatch;if(b.dataset.watch){selected=b.dataset.watch;render()}else run(b.dataset.market)});
  document.addEventListener('keydown',e=>{if(e.key==='Enter'&&e.target.dataset.marketStock){SlabMarket.open(e.target.dataset.marketStock);return}if(e.key==='Enter'&&e.target.dataset.watch){selected=e.target.dataset.watch;render()}});
  setInterval(async()=>{
    if(polling||document.hidden||(typeof CounterPrices!=="undefined"&&ShopSync.configured()&&page!=="market"&&!(page==="prediction"&&SlabPrediction.showingStock())))return;
    polling=true;
    try{syncStock();await checkDay();await refresh()}
    catch(e){
      const changed=errorMessage!==e.message;
      errorMessage=e.message;
      if(changed&&page==="market")render();
      if(changed&&page==="prediction")SlabPrediction.refreshStock();
    }finally{polling=false}
  },5000);
  document.addEventListener('visibilitychange',()=>{if(!document.hidden){checkDay().then(refresh).catch(()=>{})}});
  function investmentReference(c){
    const w=watchFor(c);
    if(!w||errorMessage||w.spec.identity_error)return null;
    return {summary:w.summary,hkd:hkdAmount({amount:w.summary.current,currency:w.summary.currency,sold_at:w.summary.current_date}),fresh:w.fresh};
  }
  return {view,cell,dashboard,priceCell,moveCell,needsReview,investmentReference,latestPrice(c){return hkdPrice(latestSale(watchFor(c)?.summary))},reference(c){return watchFor(c)?.summary||null},change(c){return watchFor(c)?.summary.change??-Infinity},syncStock,open(id){selected=snapshot?.watches.find(w=>w.id===id||w.spec.stock_ids.includes(id))?.id||id||selected;navigate('market');refresh()}};
})();

SlabMarket.syncStock();
