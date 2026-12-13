"use strict";
const $ = s => document.querySelector(s);
const key = "slabdesk-store-demo-v1";
const glyphs = {home:"M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z",tag:"M3 4h8l10 10-7 7L3 10z M7 7h.1",log:"M5 3h14v18H5z M8 8h8 M8 12h8 M8 16h5",cards:"M5 4h12v15H5z M9 1h11v15",pulse:"M2 12h5l3-8 4 16 3-8h5",scan:"M3 8V3h5 M16 3h5v5 M21 16v5h-5 M8 21H3v-5 M5 12h14",wallet:"M3 6h17v13H3z M14 10h7v5h-7z",clock:"M12 3a9 9 0 1 0 .01 0 M12 7v5l3 2",search:"M10 3a7 7 0 1 0 .01 0 M16 16l5 5",monitor:"M3 4h18v13H3z M12 17v4 M7 21h10",play:"M7 4l12 8-12 8z",store:"M3 9l2-6h14l2 6 M4 10v11h16V10 M9 21v-7h6v7",check:"M4 12l5 5L20 6",swap:"M4 8h15l-4-4 M20 16H5l4 4"};
glyphs.market=glyphs.pulse;
glyphs.prediction="M3 3v17h18 M6 15l5-6 4 3 6-8 M16 4h5v5";
function ico(k){return '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true"><path d="'+glyphs[k]+'"/></svg>'}
function esc(s){return String(s).replace(/[&<>"']/g,t=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[t]))}
const localeKey = "slabdesk-language";
function preferredLanguage() {
  try {
    const saved = localStorage.getItem(localeKey);
    if (saved === "en" || saved === "zh-HK") return saved;
  } catch {}
  return /^zh(?:-|$)/i.test(navigator.language) ? "zh-HK" : "en";
}
let language = preferredLanguage();
const translate = text => SlabLocale.translate(text, language);
const money = n => n==null?"—":"HK$" + Number(n).toLocaleString(language, {maximumFractionDigits:2});
function localize(root) {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const node = walker.currentNode;
    if (node.parentElement?.closest("[data-literal]")) continue;
    const result = translate(node.data);
    if (result !== node.data) node.data = result;
  }
  for (const element of root.querySelectorAll("[aria-label], [alt], [placeholder], [title]")) {
    for (const attr of ["aria-label", "alt", "placeholder", "title"]) {
      if (element.hasAttribute(attr)) element.setAttribute(attr, translate(element.getAttribute(attr)));
    }
  }
}
function languageControl() {
  const label = language === "en" ? "Language" : "語言";
  return '<label class="role language"><select id="language" data-literal aria-label="'+label+'">' +
    '<option lang="en" value="en" '+(language==="en"?"selected":"")+'>English</option>' +
    '<option lang="zh-HK" value="zh-HK" '+(language==="zh-HK"?"selected":"")+'>繁體中文（香港）</option></select></label>';
}
const round=n=>Math.round((n+Number.EPSILON)*100)/100;
const clock=t=>new Date(t).toLocaleTimeString(language,{hour:"2-digit",minute:"2-digit",hour12:false});
const names={home:"门店总览",intake:"店家收卡",market:"行情",prediction:"预测与建议",review:"滑动审价",tag:"柜台价签",log:"操作记录"};
const vanGoghReference = 18000;
const vanGoghShopPrice = round(vanGoghReference * 1.1);
const catalog=[
 ["pikachu","梵高皮卡丘","085","B-03",17600,vanGoghReference,vanGoghShopPrice],
 ["charizard","喷火龙","004","A-01",10200000,10700000,11770000],
 ["blastoise","水箭龟","002","A-02",1100000,1050000,1210000],
 ["mewtwo","超梦","010","A-04",680000,700000,770000],
 ["venus","独角虫","069","B-06",60,60,66]
];
catalog[4][1]="铁壳蛹";catalog[4][2]="045";
function item(i){const [id,name,no,loc,before,latest,price]=catalog[i];const now=Date.now();return {id,name,no,loc,cert:"DEMO-"+String(10001+i),grade:"PSA 10",price,shown:price,markup:10,mode:"电子",status:"已同步",pending:i===2,history:[{amount:before,t:now-86400000},{amount:latest,t:now-3600000}],next:0}}
const previousDemoPrices = {
  pikachu:[100,100,110], charizard:[800,840,924],
  blastoise:[500,400,550], mewtwo:[300,309,340]
};
function upgradeDemoPrices(card){
  const old=previousDemoPrices[card.id];
  if(!old || card.grade!=="PSA 10" || card.history.length!==2) return;
  if(!card.history.every((sale,i)=>sale.amount===old[i])) return;
  const fixture=catalog.find(row=>row[0]===card.id);
  card.history[0].amount=fixture[4];
  card.history[1].amount=fixture[5];
  if(card.price===old[2]){
    card.price=fixture[6];
    if(card.shown===old[2])card.shown=card.price;
  }
}
function repairAcceptedBlastoisePrice(card,events){
  // The old review suggested 400 + 10%. Its sale history may already be upgraded.
  if(card.id!=="blastoise" || card.grade!=="PSA 10" || card.pending || card.price!==440)return;
  const baseline=catalog.find(row=>row[0]===card.id);
  if(card.history.length<2 || card.history[0].amount!==baseline[4] || card.history[1].amount!==baseline[5])return;
  const lastEdit=events?.find(e=>e.msg?.startsWith(card.name+" · ") && /老板手动改价|老板同意建议价|自动调价/.test(e.msg));
  if(lastEdit && !lastEdit.msg.includes("老板同意建议价"))return;
  card.price=round(baseline[5]*1.1);
  if(card.mode==="纸" && card.shown!==card.price)card.status="待换签";
}
function fresh(){if(location.hostname==="slabpilot-store.slabpilot-hk-hezi413.workers.dev")return {v:1,priceRevision:2,items:[],events:[]};return {v:1,priceRevision:2,items:[0,1,2,3].map(item),events:[{t:Date.now(),msg:"演示库存已载入，水箭龟有一条跌价提醒。"}]}}
function read(){try{const x=JSON.parse(localStorage.getItem(key));if(x?.v===1&&Array.isArray(x.items)){
    for(const card of x.items){
      if(card.id==="pikachu"){
        card.name=catalog[0][1];card.no=catalog[0][2];
      }
      upgradeDemoPrices(card);
      if((x.priceRevision||0)<2)repairAcceptedBlastoisePrice(card,x.events);
      if(card.mode==="电子"){card.shown=card.price;card.status="已同步"}
      delete card.due;delete card.fail;
    }
    x.priceRevision=Math.max(2,x.priceRevision||0);
    return x
  }}catch{}return fresh()}
let state=read(),role="老板",page=location.hash==="#prediction"?"prediction":location.hash==="#market"?"market":location.hash==="#labels"?"tag":location.hash==="#intake"?"intake":"home",sort="all",query="",dialog=null,detailId=null,toastTimer;
const byId=id=>state.items.find(x=>x.id===id);
function liveSalePrice(c){
 if(mobileMarketCard(c))return marketFigure(c,"latest");
 return typeof SlabMarket==='undefined'?'—':SlabMarket.latestPrice(c);
}
function mobileMarketCard(c){return typeof CounterPrices!=="undefined"&&realCard(c)&&(typeof SlabMarket==="undefined"||ShopSync.configured())}
function pendingReview(c){return !!c&&(mobileMarketCard(c)?CounterPrices.needsReview(c):c.pending)}
function acknowledgeReview(c){if(mobileMarketCard(c))CounterPrices.acknowledge(c)}
function latest(c){if(mobileMarketCard(c))return CounterPrices.latest(c);return c.history.at(-1)?.amount??null}
function delta(c){if(mobileMarketCard(c))return CounterPrices.change(c);const last=c.history.at(-2)?.amount??latest(c);return last?(latest(c)-last)/last*100:0}
function pct(n){return (n>0?"+":"")+Number(n.toFixed(1))+"%"}
function suggested(c){return round(latest(c)*(1+c.markup/100))}
function queue(){return state.items.filter(pendingReview)}
function activity(msg){state.events.unshift({t:Date.now(),msg});state.events.length=Math.min(100,state.events.length)}
function save(){try{localStorage.setItem(key,JSON.stringify(state));if(typeof ShopSync!=="undefined")ShopSync.changed()}catch{}}
function toast(msg){clearTimeout(toastTimer);$("#toast").textContent=translate(msg);$("#toast").style.display="block";toastTimer=setTimeout(()=>$("#toast").style.display="none",2600)}
function thumbnail(c){if(realCard(c))return '<img class="tiny" alt="" src="'+esc(c.thumb)+'">';return '<img class="tiny" alt="" src="'+c.id+'.png">'}
function badge(c){return '<span class="taggrade">'+esc(c.grade)+'</span>'}
function stat(c){if(c.history.length<2)return "—";const x=delta(c);return '<span class="'+(x<0?"neg":x>0?"pos":"sub")+'">'+pct(x)+'</span>'}
function status(c){return '<span class="pill '+(c.status==="待换签"?"warn":"")+'">'+esc(c.status)+'</span>'}
function button(s,act,cl="",icon=""){return '<button class="btn '+cl+'" data-act="'+act+'">'+(icon?ico(icon):"")+s+'</button>'}
function series(c){
  if(realCard(c))return c.edition;
  if(c.id==="pikachu")return "SV Black Star Promos";
  if(["charizard","blastoise","mewtwo"].includes(c.id))return language==="zh-HK"?"Base Set · 初版閃卡":"Base Set · 1st Edition Holo";
  return "Base Set";
}
function cardNumber(c){if(realCard(c))return "#"+c.no;return c.id==="pikachu"?"SVP "+c.no:"#"+c.no+" / 102"}
function slab(c){if(realCard(c))return '<div class="slab"><img alt="" src="'+esc(c.thumb)+'"></div>';return '<div class="slab"><div class="slablabel"><span>'+(c.id==="pikachu"?"SVP":"BASE SET")+' #'+esc(c.no)+'</span><span>'+esc(c.grade)+'</span></div><img src="'+c.id+'.png" alt="'+esc(c.name)+'演示卡图"></div>'}
const species={
 pikachu:{en:"Van Gogh Pikachu",dex:"025",type:"电",color:"#f4cd45",light:"#fff4b9"},
 charizard:{en:"Charizard",dex:"006",type:"火",color:"#ffae79",light:"#ffe4c9"},
 blastoise:{en:"Blastoise",dex:"009",type:"水",color:"#92c8e7",light:"#deeff9"},
 mewtwo:{en:"Mewtwo",dex:"150",type:"超能力",color:"#bdb2de",light:"#eee7fa"},
 venus:{en:"Kakuna",dex:"014",type:"虫",color:"#b6cd79",light:"#e7f1d1"}
};
let featured="pikachu";
function palette(c){const s=species[c.id]||{color:"#bfd2c6",light:"#edf4ee"};return 'style="--tint:'+s.color+';--wash:'+s.light+';"'}
function focus(){
 const c=byId(featured)||state.items[0],s=species[c.id]||{en:""},next=queue()[0];
 const options=state.items.map(x=>'<button type="button" data-feature="'+x.id+'" class="specimen '+(x.id===c.id?'selected':'')+'" aria-label="'+esc(x.name)+'" aria-pressed="'+(x.id===c.id)+'">'+thumbnail(x)+'<span>'+esc(x.name)+'</span></button>').join("");
 const action=role==="老板"?"打开审价卡片":"查看审价队列";
 const hero='<article class="exhibit feature" '+palette(c)+'><div class="watermark" aria-hidden="true">'+esc(c.no)+'</div><div class="illustration"><i class="ringball" aria-hidden="true"></i>'+slab(c)+'</div><div class="hero-copy"><div class="type-label"><span class="ball"></span>'+esc(series(c))+'</div><h2>'+esc(c.name)+'</h2><div class="species-en">'+(language==="zh-HK"?s.en:"")+'</div><div class="hero-id">'+badge(c)+'<span>'+esc(cardNumber(c))+'</span></div><div class="hero-prices"><div><small>最近成交</small><strong>'+liveSalePrice(c)+'</strong></div><div><small>门店售价</small><strong>'+money(c.price)+'</strong></div></div>'+(realCard(c)?"":button("模拟成交","simulate:"+c.id,"primary","pulse"))+'</div><div class="roster">'+options+'</div></article>';
 const preview=next?'<div class="pending-identity"><div class="pending-thumb">'+thumbnail(next)+'</div><div><div class="pending-name">'+esc(next.name)+' '+badge(next)+'</div><span class="sub">'+(realCard(next)?"":"英版 · ")+esc(series(next))+' · '+cardNumber(next)+'</span><div class="drop">'+pct(delta(next))+' <span>成交跌幅</span></div></div></div><div class="comparison"><div><small>当前售价</small><strong>'+money(next.price)+'</strong></div><span class="compare-rule"></span><div><small>建议售价</small><strong>'+money(suggested(next))+'</strong></div></div>':'<div class="cleared">'+ico("check")+'<b>待审卡片已处理完</b></div>';
 return '<div class="focus">'+hero+'<section class="queuebox"><div class="cardtitle"><h2>待审跌价</h2><span class="queue-count">'+queue().length+' 张</span></div>'+preview+button(next?action:"查看审价队列","reviews","review-open","cards")+'</section></div>'
}
function rail(){
 $("#side").innerHTML='<div class="brand"><span class="brand-ball" aria-hidden="true"></span>Slab<span>Pilot</span></div><nav>'+Object.entries(names).map(([id,name])=>'<button class="nav '+(page===id?"active":"")+'" data-nav="'+id+'">'+ico(id==="intake"?"scan":id==="review"?"cards":id)+name+(id==="review"&&page==="review"&&queue().length?'<span class="count">'+queue().length+'</span>':"")+'</button>').join("")+'</nav><div class="store-id">'+ico("store")+' 一号卡店</div>';
 $("#bar").innerHTML='<div class="toptools"><button class="textbtn" data-cloud="settings">'+dual("Shop connection","店舖連線")+'</button><label class="role"><select id="role" aria-label="切换门店身份"><option value="老板" '+(role==="老板"?"selected":"")+'>老板</option><option value="店员" '+(role==="店员"?"selected":"")+'>店员</option></select></label>'+languageControl()+'</div>';
}
function heading(title,caption,buttons){return '<div class="heading"><div><h1>'+title+'</h1></div><div class="actions">'+buttons+'</div></div>'}
function metrics(){
 const items=[["在柜总售价",money(state.items.reduce((v,c)=>v+c.price,0)),"wallet"],["架上库存",state.items.length+" 张","cards"],["等待审价",queue().length+" 张","pulse"],["待更新价签",state.items.filter(c=>c.status==="待换签").length+" 张","tag"]];
 return '<div class="band">'+items.map(([name,val,k])=>'<div class="metric"><span class="metric-icon">'+ico(k)+'</span><div><div class="metrichead">'+name+'</div><div class="num">'+val+'</div></div></div>').join("")+'</div>'
}
function reviewCard(c){return '<div class="review" id="swipe" data-id="'+c.id+'" '+palette(c)+' aria-label="可向左、右或上方滑动的审价卡片"><span class="swipehint"></span><div class="review-art"><i class="ringball"></i>'+slab(c)+'</div><div class="review-body"><div class="review-name"><h3>'+esc(c.name)+'</h3>'+badge(c)+'</div><div class="meta">'+(realCard(c)?"":"英版 · ")+esc(series(c))+' · '+esc(cardNumber(c))+'　/　柜位 '+esc(c.loc)+'</div><div class="prices"><div><small class="sub">当前售价</small><b>'+money(c.price)+'</b></div><div><small class="sub">建议售价</small><b>'+money(suggested(c))+'</b></div></div><p class="sub">最近成交 '+money(latest(c))+'（'+pct(delta(c))+'），定价调整 '+pct(c.markup)+'。</p></div></div>'}
document.addEventListener("click",e=>{const pick=e.target.closest("[data-feature]");if(pick){featured=pick.dataset.feature;render()}});

function sortChange(c){const value=mobileMarketCard(c)?delta(c):SlabMarket.change(c);return Number.isFinite(value)?value:-Infinity}
function tableRows(){let items=state.items.filter(c=>[c.name,SlabLocale.translate(c.name,"en"),SlabLocale.translate(c.name,"zh-HK"),c.cert,c.no,c.loc,c.grade,series(c),c.id==="pikachu"?"Van Gogh 梵高 SVP 085":""].some(value=>value.toLowerCase().includes(query.trim().toLowerCase())));if(sort!=="all")items.sort((a,b)=>sort==="up"?(sortChange(b)-sortChange(a)):(sortChange(a)-sortChange(b)));return items.length?items.map(c=>'<tr tabindex="0" data-card="'+c.id+'"><td><div class="row">'+thumbnail(c)+'<div><b>'+esc(c.name)+'</b><div class="meta">'+esc(series(c))+' · '+esc(cardNumber(c))+'</div></div></div></td><td>'+badge(c)+'</td><td>'+esc(c.loc)+'</td><td class="money">'+liveSalePrice(c)+'</td><td>'+(mobileMarketCard(c)?marketFigure(c,"change"):typeof SlabMarket==='undefined'?'—':SlabMarket.moveCell(c))+'</td><td class="money">'+money(c.price)+'</td><td>'+(pendingReview(c)?'<span class="pill warn">待审价</span>':status(c))+'</td><td><button class="textbtn" data-act="detail:'+c.id+'">详情</button></td></tr>').join(""):'<tr><td colspan="8" class="empty">暂无匹配的评级卡</td></tr>'}
function inventory(){return '<section class="panel"><div class="panelhead"><div class="cardtitle"><h2>评级卡库存</h2><span class="meta">'+state.items.length+' 张在柜</span></div><div class="toolbar"><div class="seg">'+[["all","全部库存"],["up","涨幅优先"],["down","跌幅优先"]].map(([v,k])=>'<button class="sort '+(sort===v?"on":"")+'" data-sort="'+v+'">'+k+'</button>').join("")+'</div><label class="search">'+ico("search")+'<input id="query" value="'+esc(query)+'" placeholder="搜索卡名或证书号" aria-label="搜索库存"></label></div></div><div class="tablewrap"><table class="table"><thead><tr>'+["评级卡","评级","柜位","最近成交","涨跌幅","门店售价","状态",""].map(s=>'<th>'+s+'</th>').join("")+'</tr></thead><tbody id="rows">'+tableRows()+'</tbody></table></div></section>'}
function reviews(){const c=queue()[0];return heading("滑动审价","PRICE REVIEW",button("模拟成交","simulate:pikachu","","play"))+(c&&role==="老板"?'<section style="max-width:540px;margin:0 auto"><div class="cardtitle subhead"><b>待审队列</b><span class="pill warn">'+queue().length+' 张</span></div>'+reviewCard(c)+'<div class="actions" style="justify-content:center;margin-top:15px">'+button("左滑 · 保留","keep:"+c.id)+button("上滑 · 修改","edit:"+c.id)+button("右滑 · 同意","accept:"+c.id,"primary")+'</div></section>':'<section class="panel empty">'+(role==="老板"?"待审队列已清空。模拟一笔下跌成交，即可继续演示。":"当前为店员视图。切换至老板身份即可审价。")+'</section>')}
function devices(){return heading("柜台价签","COUNTER DISPLAY",button("独立显示窗口","window","","monitor"))+'<p class="smallnote">本页模拟柜面显示。改价后电子价签立即同步，纸签由店员确认。</p><div class="grid">'+state.items.map(c=>'<section class="device"><div class="cardtitle"><b>'+esc(c.loc)+'</b>'+status(c)+'</div><div class="eink"><div class="meta">SLABPILOT　|　'+esc(identityText(c))+'</div><b>'+esc(c.name)+' · '+esc(cardNumber(c))+'</b><div class="num">'+money(c.shown)+'</div><div class="meta">'+(realCard(c)?"":"英版 · ")+esc(series(c))+(c.cert?' · '+esc(c.cert):'')+'</div></div><div class="sub">系统售价 '+money(c.price)+' · '+c.mode+'价签</div><div class="actions safebtn">'+(c.status==="待换签"?button("确认已换签","ack:"+c.id,"primary"):"")+button("切换为"+(c.mode==="纸"?"电子":"纸")+"签","mode:"+c.id)+'</div></section>').join("")+'</div>'}
// Simulation fixtures for cards brought into the shop. Certificates identify slabs.
const intakeCatalog = [
  {cert:"DEMO-101", id:"pikachu", name:"梵高皮卡丘", grade:"PSA 10", reference:vanGoghReference},
  {cert:"DEMO-102", id:"blastoise", name:"水箭龟", no:"002", grade:"PSA 9", reference:82000},
  {cert:"DEMO-103", id:"pikachu", name:"梵高皮卡丘", grade:"PSA 10", reference:vanGoghReference},
  {cert:"DEMO-104", id:"mewtwo", name:"超梦", no:"010", grade:"PSA 9", reference:54000}
];
const intakeStorage = "slabdesk-intake-cny-v1";
let intakeFallback = [];
let intakeNotice = "";
function intakeCards(){
  let codes=intakeFallback;
  try {
    const stored=JSON.parse(localStorage.getItem(intakeStorage));
    if(Array.isArray(stored)) codes=stored;
  } catch {}
  return codes.map(readIntakeEntry).filter(Boolean);
}
function saveIntake(cards,requireStorage=false){
  const entries=cards.map(card=>realCard(card)?card:card.sale?{cert:card.cert,sale:card.sale}:card.cert);
  try {localStorage.setItem(intakeStorage,JSON.stringify(entries))} catch(e){if(requireStorage)throw e}
  intakeFallback=entries;
}
function intakePanel(){
  const cards=intakeCards();
  if(cards.some(realCard))setTimeout(refreshIntakeQuotes,0);
  const next=intakeCatalog.find(card=>!cards.some(row=>entryKey(row)===card.cert));
  return heading(dual("Card intake","店舖收卡"),"",button(dual("Service settings","辨識服務設定"),"scanSetup"))+
    '<div class="batch-layout"><section class="batch-scan panel"><span class="batch-symbol">'+ico("scan")+'</span><h2>'+dual("Scan a card","掃描卡牌")+'</h2><p class="sub">'+dual("Raw, PSA or CGC. Check the details before adding the card.","支援裸卡、PSA 及 CGC。核對卡牌資料後即可加入清單。")+'</p>'+
    button(dual("Capture and identify","拍攝並辨識"),"realScan","primary fullwidth","scan")+(typeof startPhotoUpload==="function"?button(dual("Upload photo","上傳圖片"),"uploadPhoto:intake","fullwidth"):"")+
    button("打开相机扫描 PSA 条码","psaCamera","fullwidth","scan")+
    '<button style="margin-top:8px" class="btn fullwidth" data-act="batchNext" '+(next?"":"disabled")+'>'+ico("scan")+(next?'模拟扫下一张 PSA 卡':'演示卡已全部扫入')+'</button>'+
    '<label for="batch-code">扫码枪 / 手动输入 PSA 证书号</label><form id="batch-form"><input id="batch-code" class="field" placeholder="DEMO-101" autocomplete="off" maxlength="80"><button class="btn">查询并加入</button></form>'+
    '<small class="meta">DEMO-101 至 DEMO-104 为模拟卡档。市场参考价使用演示行情。</small><div id="batch-notice" role="status" class="batch-note">'+esc(intakeNotice)+'</div><div id="batch-verify">'+(lastOfficialCert?officialLink(lastOfficialCert):'')+'</div></section>'+
    '<section class="panel batch-sheet"><div class="panelhead cardtitle"><h2>本次收卡清单</h2>'+(cards.length?'<button class="textbtn" data-act="batchReset">新建清单</button>':'')+'</div>'+
    '<div id="intake-prices">'+intakeListRows(cards)+'</div></section></div>';
}
function intakeListRows(cards){
  const priced=cards.filter(card=>card.reference!==null);
  const total=priced.reduce((sum,card)=>sum+card.reference,0);
  const rows=cards.map(card=>{
    const id=esc(entryKey(card)), scanned=realCard(card);
    const identity=card.source==="scan"?identityText(card):card.grade;
    const meta=[card.cert,card.cardNumber,card.edition].filter(Boolean).map(esc).join(" · ");
    return '<li class="batch-row" id="batch-'+id+'"><div class="row">'+(scanned?"":thumbnail(card))+'<div><button class="textbtn intake-card" data-intake="'+id+'"><strong>'+esc(card.name)+'</strong></button> <span class="taggrade">'+esc(identity)+'</span><div class="meta">'+meta+'</div></div></div><span class="batch-price">'+(card.reference===null?intakeStatus(card):money(card.reference))+'</span><button class="textbtn" data-act="batchRemove:'+id+'" aria-label="'+dual("Remove ","移除 ")+id+'">'+dual("Remove","移除")+'</button></li>';
  }).join("");
  return (rows?'<div class="batch-cols"><span>评级卡 / 证书编号</span><span>市场参考价</span><span></span></div><ul class="batch-rows">'+rows+'</ul>':'<div class="empty">'+dual("Scan the first card to start your list.","掃描第一張卡以建立清單。")+'</div>')+
    '<footer class="batch-total"><div><span>总张数</span><b id="batch-count">'+cards.length+' 张</b></div><div><span>市场参考价合计</span><b id="batch-sum">'+money(total)+'</b></div></footer>'+
    (priced.length<cards.length?'<p class="batch-coverage">共 '+cards.length+' 张，已估 '+priced.length+' 张。合计仅包含有参考价的卡。</p>':'');
}
function showIntakeNotice(message){
  intakeNotice=message;
  const notice=$("#batch-notice");
  if(notice) notice.textContent=translate(message);
}
let cameraSession=null;
let scanEpoch=0;
let lastOfficialCert="";
function parsePsaCode(raw){
  const value=String(raw).trim();
  if(/^\d{1,15}$/.test(value)) return value;
  try {
    const url=new URL(value);
    if(!["https:","http:"].includes(url.protocol)||!["psacard.com","www.psacard.com"].includes(url.hostname.toLowerCase()))return "";
    return url.pathname.match(/^\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?cert\/(\d{1,15})(?:\/[^/]*)?\/?$/i)?.[1]||"";
  }catch{return ""}
}
function officialLink(cert){
  return '<a class="textbtn" target="_blank" rel="noopener noreferrer" href="https://www.psacard.com/cert/'+cert+'">到 PSA 官网查证 '+cert+'</a>';
}
function stopCamera(){
  if(!cameraSession)return;
  const session=cameraSession;
  cameraSession=null;
  session.controller?.abort();session.stream?.getTracks().forEach(track=>track.stop());
  clearTimeout(session.timer);
}
async function openPsaCamera(){
  stopCamera();
  modal("扫描 PSA 条码",cameraPreview()+'<p id="psa-feedback" class="note" role="status">将评级盒标签上的条码或 PSA 查证二维码对准镜头。</p><button class="btn fullwidth" data-act="close">结束扫描</button>',"psaCamera");
  const session={};cameraSession=session;
  try{
    const stream=await navigator.mediaDevices.getUserMedia({audio:false,video:{facingMode:{ideal:"environment"},width:{ideal:1280}}});
    if(session!==cameraSession){stream.getTracks().forEach(t=>t.stop());return}
    session.stream=stream;
    const video=$("#psa-video");
    video.srcObject=stream;await video.play();
    if(session!==cameraSession)return;
    video.parentElement.classList.add("ready");
    const reader=new ZXingBrowser.BrowserMultiFormatReader();
    const canvas=document.createElement("canvas");
    const context=canvas.getContext("2d",{willReadFrequently:true});
    let last="",lastSeen=0;
    const frame=async()=>{
      if(session!==cameraSession)return;
      if(video.readyState>=2 && video.videoWidth){
        canvas.width=video.videoWidth;canvas.height=video.videoHeight;
        context.drawImage(video,0,0);
        let code="";
        try{code=reader.decodeFromCanvas(canvas).getText()}catch{}
        if(code){
          if(code!==last || Date.now()-lastSeen>1400){last=code;await scanIntake(code,false)}
          lastSeen=Date.now();
        }
      }
      if(session===cameraSession)session.timer=setTimeout(frame,220);
    };
    frame();
  }catch{
    if(session!==cameraSession)return;
    stopCamera();
    $(".scan-warm span").textContent=dual("Camera unavailable","無法開啟相機");
    $("#psa-feedback").textContent=translate("摄像头无法打开。请检查相机权限，或关闭此窗口后用扫码枪、手动输入证书号。");
  }
}
async function scanIntake(raw,focusInput){
  const epoch=scanEpoch;
  const value=raw.trim().toUpperCase();
  let card=intakeCatalog.find(c=>c.cert===value);
  const cert=card?.cert || parsePsaCode(raw);
  const notice=(msg)=>{
    showIntakeNotice(msg);
    if($("#psa-feedback"))$("#psa-feedback").textContent=translate(msg);
  };
  if(!cert){notice("无法识别为 PSA 证书号或 PSA 查证链接。");return}
  lastOfficialCert=card?"":cert;
  if(intakeCards().some(c=>entryKey(c)===cert)){
    notice(cert+" 已在清单中，仅计一次。");
    if($("#batch-code"))$("#batch-code").value="";
    return;
  }
  if(!card){
    notice("正在查询 PSA 证书 "+cert+"…");
    try{
      if(location.protocol==="file:")throw new Error("离线版只能读取演示卡档。真实证书请使用在线版或到 PSA 官网查证。");
      const response=await fetch("/api/psa/"+cert,{cache:"no-store"});
      const data=await response.json();
      if(!response.ok || data.source!=="psa" || data.cert!==cert)throw new Error(data.message||"未取得 PSA 评级卡记录。");
      card=data;
    }catch(err){
      if(epoch!==scanEpoch)return;
      notice(err instanceof SyntaxError?"PSA 官方查询暂不可用。":err.message);
      if($("#batch-verify"))$("#batch-verify").innerHTML=officialLink(cert);
      if($("#batch-verify"))localize($("#batch-verify"));
      return;
    }
  }
  if(epoch!==scanEpoch)return;
  const cards=intakeCards();
  if(!cards.some(c=>entryKey(c)===cert))saveIntake([...cards,card]);
  const message="已扫入 "+card.name+" · "+cert;
  intakeNotice=message;lastOfficialCert="";
  if(page==="intake"){
    render();notice(message);
    if(focusInput)$("#batch-code")?.focus({preventScroll:true});
  }
}

document.addEventListener("submit",event=>{
  if(event.target.id!=="batch-form") return;
  event.preventDefault();
  scanIntake($("#batch-code").value,true);
});
window.addEventListener("storage",event=>{
  if(event.key===intakeStorage && page==="intake"){intakeNotice="";render()}
});

function render(){
  document.documentElement.lang=language;
  document.title=language==="en"?"SlabPilot · Graded card desk":"SlabPilot · 鑑定卡工作台";
  document.body.classList.toggle("predicting",page==="prediction");
  if(page==="prediction"){
    rail();
    SlabPrediction.show();
  }else renderScreen();
  if(dialog==="detail"){
    const card=byId(detailId);
    if(card&&$("#detail-shop-price"))$("#detail-shop-price").textContent=money(card.price);
    if(card&&$("#detail-label-price"))$("#detail-label-price").textContent=money(card.shown);
  }
  for(const id of ["#side","#bar","#app"])localize($(id));
  if(typeof SlabMarket!=="undefined"&&(!ShopSync.configured()||page==="market"))SlabMarket.syncStock();
}
function renderScreen(){rail();if(page==="market"){if(typeof SlabMarket!=="undefined")$("#app").innerHTML=SlabMarket.view();return}if(page==="intake"){$("#app").innerHTML=intakePanel();return}$("#app").innerHTML=page==="home"?heading("门店总览","STORE OVERVIEW",button("模拟成交","simulate:pikachu","","pulse")+button("扫码入库","scan","","scan").replace('class="btn ','class="btn primary '))+(state.items.length?focus():'')+metrics()+inventory():page==="review"?reviews():page==="tag"?devices():heading("操作记录","ACTIVITY LOG",button("重置演示","reset"))+'<section class="panel">'+state.events.map(e=>'<div class="event"><time>'+clock(e.t)+'</time><p>'+esc(e.msg)+'</p></div>').join("")+'</section>';if(page==="review"&&role==="老板")bindSwipe()}
function navigate(p){
  if(p==="prediction"||page==="prediction"){
    const hash={prediction:"#prediction",market:"#market",tag:"#labels",intake:"#intake"}[p]||"";
    history.replaceState(null,"",location.pathname+location.search+hash);
  }
  page=p;closeModal();render();window.scrollTo(0,0)
}
function closeModal(){if(dialog==="psaCamera"||dialog==="photoUpload"){stopCamera();scanEpoch++}dialog=null;detailId=null;$("#overlay").innerHTML="";document.body.style.overflow=""}
function modal(title,body,kind,id){dialog=kind;detailId=id;$("#overlay").innerHTML='<div class="shade"><section class="modal" role="dialog" aria-modal="true" aria-label="'+title+'"><div class="cardtitle"><h2>'+title+'</h2><button class="close" aria-label="关闭" data-act="close">×</button></div>'+body+'<p class="err" id="error" role="alert"></p></section></div>';localize($("#overlay"));document.body.style.overflow="hidden";$(".modal .close").focus()}
function details(c){if(mobileMarketCard(c))return stockDetails(c);modal(realCard(c)?dual("Card details","卡牌詳情"):"评级卡详情",'<div class="detailpic">'+thumbnail(c)+'<div><h3>'+esc(c.name)+' '+badge(c)+'</h3><p class="sub">'+(realCard(c)?"":"英版 · ")+esc(series(c))+' · '+esc(cardNumber(c))+' · '+esc(c.loc)+'</p><p class="sub">'+esc(identityText(c))+(c.cert?' · '+esc(c.cert):'')+'</p></div></div><div class="details">'+[["门店售价",money(c.price)],["最近成交",liveSalePrice(c)],["柜面显示",money(c.shown)]].map(a=>'<div><small class="sub">'+a[0]+'</small><b>'+a[1]+'</b></div>').join("")+'</div><div class="cardtitle"><b>定价规则</b><span class="pill">'+pct(c.markup)+'</span></div><p class="smallnote">同版同评级、同币种的成交创新高，按此规则自动上调。</p><div class="actions">'+(role==="老板"?button("设置溢价 / 折扣","rule:"+c.id)+button("直接改价","edit:"+c.id,"primary"):"") +button(dual('Sale history','查詢成交'),'market:'+c.id)+'</div><h3 style="margin-top:20px">'+(realCard(c)?dual("Recent sales","近期成交"):"近期模拟成交")+'</h3><ul class="sales">'+c.history.slice(-4).reverse().map(v=>'<li><span>'+new Date(v.t).toLocaleDateString(language)+' '+clock(v.t)+' · '+c.grade+'</span><b>'+money(v.amount)+'</b></li>').join("")+'</ul>'+(realCard(c)?dual("Pricing pending","待接入行情"):button("模拟新成交","simulate:"+c.id,"fullwidth","play")),"detail",c.id)}
function priceModal(c,isRule){modal(isRule?"设置定价规则":"修改门店售价",'<b>'+esc(c.name)+' · '+c.grade+'</b><label for="amount">'+(isRule?"相对成交价的调整比例（%）":"新售价（元）")+'</label><input class="field" type="number" id="amount" step="0.01" value="'+(isRule?c.markup:c.pending?suggested(c):c.price)+'"><p class="smallnote">'+(isRule?'填 10 表示溢价 10%，填 −10 表示九折。保存后用于计算建议价和下一次创新高调价。':'确认后立即写入门店库存，并更新该卡的价签任务。')+'</p><div class="actions">'+button("取消","close")+button("确认保存",(isRule?"saverule:":"saveprice:")+c.id,"primary")+'</div>',isRule?"rule":"price",c.id)}
function simulate(c){if(!c||realCard(c))return;const high=Math.max(...c.history.filter(h=>h.t>=Date.now()-30*86400000).map(h=>h.amount));const up=round(high*1.2);const down=round(latest(c)*(11/12));modal("模拟一笔成交",'<label for="simcard">选择库存卡</label><select class="field" id="simcard">'+state.items.filter(x=>!realCard(x)).map(x=>'<option value="'+x.id+'" '+(x.id===c.id?"selected":"")+'>'+esc(x.name)+' · '+x.grade+' · '+esc(x.loc)+'</option>').join("")+'</select><div class="details"><div><small class="sub">最近成交</small><b>'+money(latest(c))+'</b></div><div><small class="sub">30 日最高</small><b>'+money(high)+'</b></div><div><small class="sub">门店售价</small><b>'+money(c.price)+'</b></div></div><label>快速填入成交价</label><div class="simopts">'+button("创新高 "+money(up),"fill:"+up)+button("下跌 "+money(down),"fill:"+down)+'</div><label for="amount">成交金额（元）</label><input id="amount" class="field" type="number" min=".01" step=".01" value="'+up+'"><label for="simgrade">成交评级</label><select id="simgrade" class="field"><option>PSA 10</option><option>PSA 9</option><option>BGS 10</option></select><p class="smallnote">示例行情只影响本机的门店库存。</p>'+button("录入模拟成交","trade:"+c.id,"primary fullwidth"),"simulate",c.id)}
function scan(){modal("扫码入库",button(dual("Scan a card","拍攝真卡入庫"),"stockCamera","primary fullwidth","scan")+(typeof startPhotoUpload==="function"?button(dual("Upload photo","上傳圖片"),"uploadPhoto:stock","fullwidth"):"")+button(dual("Service settings","辨識服務設定"),"scanSetup:stock")+'<p class="sub">用演示码载入评级盒卡档，也可直接输入证书编号。</p><label for="cert">证书编号</label><input class="field" id="cert" placeholder="例如 DEMO-10005"><div class="actions">'+button("扫新卡演示码","sample")+button("扫已有库存","duplicate")+'</div><div id="scanned"></div><div class="actions">'+button("识别卡档","lookup","primary")+'</div>',"scan")}
function lookup(){const cert=$("#cert").value.trim().toUpperCase();const have=cert&&state.items.find(x=>x.cert===cert);if(have){details(have);toast("已定位原库存，没有重复入库");return}if(cert!=="DEMO-10005"){error("未找到演示卡档，请选择“扫新卡演示码”。");return}modal("确认评级卡入库",'<div class="detailpic"><img src="venus.png" alt=""><div><h3>铁壳蛹 · PSA 10</h3><p class="sub">英版 Base Set #045 · '+cert+'</p></div></div><label for="loc">柜位</label><input class="field" id="loc" maxlength="24" value="B-06"><label for="amount">初始售价（元）</label><input class="field" id="amount" type="number" step=".01" value="66"><div class="actions">'+button("保存入库","add","primary")+'</div>',"add")}
function error(s){$("#error").textContent=translate(s)}
function getAmount(rule=false){const el=$("#amount"),v=Number(el.value);if(!el.value.trim()||!Number.isFinite(v)||(rule?(v<=-100||v>1000):(v<=0||v>99999999))){error(rule?"请输入大于 −100 且不超过 1000 的比例。":"请输入大于 0 且小于一亿元的金额。");return null}return round(v)}
function sendLabel(c){
  if(c.mode==="电子"){c.shown=c.price;c.status="已同步"}
  else c.status="待换签"
}
function reprice(c,v,why){acknowledgeReview(c);c.pending=false;const old=c.price;c.price=v;if(v!==old){sendLabel(c);activity(c.name+" · "+why+"，"+money(old)+" 改为 "+money(v)+"。")}else activity(c.name+" · "+why+"，保留 "+money(v)+"。")}
function trade(c,v,grade){if(realCard(c))return dual("Pricing pending","待接入行情");if(grade!==c.grade){activity(c.name+" · "+grade+" 成交 "+money(v)+"，与库存评级不同，已跳过。");return "评级不同，库存行情与售价均未改变"}const previous=latest(c),now=Date.now(),high=Math.max(...c.history.filter(h=>h.t>=now-30*86400000).map(h=>h.amount));c.history.push({t:now,amount:v});activity(c.name+" · 模拟成交 "+money(v));if(v>high&&suggested(c)>c.price){reprice(c,suggested(c),"30 日成交创新高自动调价");return "成交创新高，店价已调至 "+money(c.price)}if(v<previous){c.pending=true;activity(c.name+" · 已发送跌价提醒，店价仍为 "+money(c.price));return "已加入待审队列，店价保持 "+money(c.price)}if(v>previous)c.pending=false;return "已更新可比成交记录"}
function bindSwipe(){const card=$("#swipe");if(!card)return;let start=null;card.onpointerdown=e=>{if(e.button!==0)return;start=[e.clientX,e.clientY];card.setPointerCapture(e.pointerId);card.style.transition="none"};function gesture(dx,dy){if(dy<0&&-dy>Math.abs(dx)&&-dy>48)return "edit";if(Math.abs(dx)>52&&Math.abs(dx)>Math.abs(dy))return dx>0?"accept":"keep";return ""}function clear(){start=null;card.style.transition="";card.style.transform="";card.querySelector(".swipehint").textContent=""}card.onpointermove=e=>{if(!start)return;const dx=e.clientX-start[0],dy=e.clientY-start[1];card.style.transform="translate("+Math.max(-80,Math.min(80,dx/2))+"px,"+Math.max(-55,Math.min(25,dy/2))+"px) rotate("+dx/40+"deg)";card.querySelector(".swipehint").textContent=translate(({edit:"修改",keep:"保留",accept:"同意"})[gesture(dx,dy)]||"")};card.onpointerup=e=>{if(!start)return;const g=gesture(e.clientX-start[0],e.clientY-start[1]);clear();if(g)act(g+":"+card.dataset.id)};card.onpointercancel=clear}
function act(cmd){const [a,id]=cmd.split(":"),c=byId(id);if(["edit","rule","saveprice","saverule","accept","keep"].includes(a)&&role!=="老板")return toast("请切换至老板身份审价");
 switch(a){
 case "market":return SlabMarket.open(id);
 case "uploadPhoto":return startPhotoUpload(id);
 case "realScan":return startRealScan();
 case "scanSetup":return scannerSettings(id||"intake");
 case "psaCamera":return openPsaCamera();
 case "batchNext":{
   const used=intakeCards();
   const next=intakeCatalog.find(card=>!used.some(row=>entryKey(row)===card.cert));
   if(next)scanIntake(next.cert,false);
   return;
 }
 case "batchRemove":
   saveIntake(intakeCards().filter(card=>entryKey(card)!==id));
   intakeNotice="已移除 "+id;
   render();return;
 case "batchReset":return modal("新建收卡清单？",'<p>确认后将清空本次清单，开始扫描下一批评级卡。</p><div class="actions">'+button("取消","close")+button("新建清单","batchClear","primary")+'</div>',"batchReset");
 case "batchClear":scanEpoch++;lastOfficialCert="";saveIntake([]);intakeNotice="";closeModal();render();return;
 case "close":return closeModal();
 case "reviews":return navigate("review");
 case "simulate":if(c&&!realCard(c))return simulate(c);return;
 case "detail":return details(c);
 case "edit":return page==="review" && pendingReview(c)?reviewPriceModal(c):priceModal(c,false);
 case "applyReviewRate":if(!applyReviewRate(c))return;break;
 case "rule":return priceModal(c,true);
 case "fill":$("#amount").value=id;return;
 case "trade":{const v=getAmount();if(v===null)return;toast(trade(c,v,$("#simgrade").value));break}
 case "accept":case "keep":if(!pendingReview(c))return;if(a==="accept")reprice(c,suggested(c),"老板同意建议价");else{acknowledgeReview(c);c.pending=false;activity(c.name+" · 老板保留原价 "+money(c.price))}toast(a==="accept"?"已采用建议价":"已保留原价");break;
 case "saveprice":case "saverule":{const rule=a==="saverule",v=getAmount(rule);if(v===null)return;if(rule){c.markup=v;activity(c.name+" · 定价规则调整为 "+pct(v))}else reprice(c,v,"老板手动改价");toast("已保存");break}
 case "stockCamera":return startRealScan("stock");
 case "scan":return scan();
 case "sample":case "duplicate":$("#cert").value=a==="sample"?"DEMO-10005":(state.items.find(x=>x.cert)?.cert||"");return lookup();
 case "lookup":return lookup();
 case "add":{const v=getAmount(),loc=$("#loc").value.trim();if(v===null)return;if(!loc)return error("请输入柜位。");if(byId("venus"))return details(byId("venus"));const x=item(4);Object.assign(x,{price:v,shown:v,loc});state.items.push(x);activity(x.name+" · 扫码入库，柜位 "+loc+"，售价 "+money(v));toast("已加入门店库存");break}
 case "ack":if(c.mode==="纸"){c.shown=c.price;c.status="已换签";activity(c.name+" · 店员已确认纸签 "+money(c.shown))}break;
 case "mode":c.mode=c.mode==="纸"?"电子":"纸";sendLabel(c);activity(c.name+" · 切换为"+c.mode+"价签");break;
 case "window":window.open(location.href.split("#")[0]+"#labels","_blank","noopener");return;
 case "reset":return modal("重置本机演示？","<p>库存、规则、价签和操作记录将恢复到演示初始值。</p><div class='actions'>"+button("取消","close")+button("确认重置","doreset","primary")+"</div>","reset");
 case "doreset":state=fresh();query="";sort="all";page="home";role="老板";toast("已恢复演示数据");break;
 default:return}
 save();closeModal();render()}
document.addEventListener("click",e=>{const el=e.target.closest("[data-act],[data-nav],[data-sort],[data-card]");if(!el){if(e.target.classList.contains("shade"))closeModal();return}if(el.dataset.act)act(el.dataset.act);else if(el.dataset.nav)navigate(el.dataset.nav);else if(el.dataset.sort){sort=el.dataset.sort;render()}else if(el.dataset.card)details(byId(el.dataset.card))});
document.addEventListener("change",e=>{if(e.target.id==="language"){
  language=e.target.value;
  try{localStorage.setItem(localeKey,language)}catch{}
  closeModal();$("#toast").style.display="none";render();$("#language").focus();return
}if(e.target.id==="role"){role=e.target.value;closeModal();render()}if(e.target.id==="simcard")simulate(byId(e.target.value))});
document.addEventListener("input",e=>{if(e.target.id==="query"){query=e.target.value;$("#rows").innerHTML=tableRows();localize($("#rows"))}});
document.addEventListener("keydown",e=>{if(e.key==="Escape")closeModal();if(e.key==="Enter"&&e.target.id==="cert")lookup();if(e.key==="Enter"&&e.target.dataset.card)details(byId(e.target.dataset.card));if(dialog&&e.key==="Tab"){const elems=[...$(".modal").querySelectorAll("button,input,select")];if(!elems.length)return;if(e.shiftKey&&document.activeElement===elems[0]){e.preventDefault();elems.at(-1).focus()}else if(!e.shiftKey&&document.activeElement===elems.at(-1)){e.preventDefault();elems[0].focus()}}});
window.addEventListener("storage",e=>{if(e.key===localeKey && e.newValue!==language){language=preferredLanguage();closeModal();$("#toast").style.display="none";render()}if(e.key===key){state=read();render();if(dialog==="detail"&&detailId&&byId(detailId))details(byId(detailId))}});
save();render();
