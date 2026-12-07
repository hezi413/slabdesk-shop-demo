// Fixed HKD demo sales for the exact edition and grade in intakeCatalog.
const comparableSales={
  pikachu:[["eBay","2026-12-03",18000],["SNKRDUNK","2026-12-02",17450],["Heritage Auctions","2026-11-30",18600]],
  blastoise:[["Heritage Auctions","2026-12-03",82000],["eBay","2026-12-01",79500],["SNKRDUNK","2026-11-29",83800]],
  mewtwo:[["SNKRDUNK","2026-12-03",54000],["Heritage Auctions","2026-12-01",55200],["eBay","2026-11-28",52200]]
};
function realCard(c){return c?.source==="scan"||c?.source==="psa"}
function entryKey(c){return c.kind==="raw"?c.uid:c.kind==="cgc"?"cgc-"+c.cert:c.cert}
function identityText(c){return c.kind==="raw"?dual("Raw","裸卡")+" · "+c.condition:[c.grade,c.designation].filter(Boolean).join(" · ")}
const auctionSamples = {
  pikachu: [
    {lot:"307300350355", date:"2026-12-03", usd:2126.10, record:"/cert/87184070/psa"},
    {lot:"800603646798", date:"2026-09-09", usd:2950, record:"/cert/92605517/psa"},
    {lot:"287552955287", date:"2026-09-06", usd:2850, record:"/cert/83146653/psa"}
  ],
  blastoise: [
    {lot:"406863055674", date:"2026-04-27", usd:10700, record:"/cardfacts/non-sports-cards/1999-nintendo-pokemon-game/blastoise-holo-1st-edition-2/605247"},
    {lot:"286958283828", date:"2025-12-01", usd:8350, record:"/cardfacts/non-sports-cards/1999-nintendo-pokemon-game/blastoise-holo-1st-edition-2/605247"}
  ],
  mewtwo: [
    {lot:"800849325919", date:"2026-11-05", usd:8350, record:"/cert/28272162/psa"},
    {lot:"900034101778", date:"2026-11-02", usd:11100, record:"/cert/28272162/psa"}
  ]
};
const sampleUsdHkd=7.80;
function sampleHkd(sale){return Math.round(sale.usd*sampleUsdHkd*100)/100}
function sampleCardKey(card){
  if(!realCard(card))return intakeCatalog.some(c=>c.id===card.id&&c.grade===card.grade)?card.id:"";
  if(card.kind!=="psa"&&card.source!=="psa")return "";
  const name=String(card.name).trim().toLowerCase(), edition=String(card.edition).trim().toLowerCase();
  const number=String(card.cardNumber).replace(/\s/g,"").toLowerCase();
  if(!/\b(english|en)\b|英文|英版/.test(edition))return "";
  if(/japanese|日版|日文|celebrations|classic collection|精靈寶可夢經典|reprint|reverse holo|base set ii|world champ|base set 2|proxy|replica|復刻|复刻|重印|unlimited|無限版/.test(edition))return "";
  if(card.grade==="PSA 10"&&/^(?:#|svp)?0?85$/.test(number)&&/^(?:pikachu(?: with (?:grey|gray) felt hat|\/(?:grey|gray) felt hat)?|梵高皮卡丘|van gogh pikachu)$/.test(name)&&/black star promo|\bsvp\b|scarlet.{1,6}violet.*promo/.test(edition)&&/felt hat|van gogh|梵高/.test(name+" "+edition))return "pikachu";
  if(card.grade!=="PSA 9"||!/(?:base set\b|基本系列)/.test(edition)||!/(?:1st|first) edition|初版/.test(edition)||!/\bholo(?:graphic)?\b|閃卡/.test(edition))return "";
  if(["blastoise","水箭龜","水箭龟"].includes(name)&&/^#?0*2(?:\/102)?$/.test(number))return "blastoise";
  if(["mewtwo","超夢","超梦"].includes(name)&&/^#?0*10(?:\/102)?$/.test(number))return "mewtwo";
  return "";
}
function salesFor(card){return auctionSamples[sampleCardKey(card)]||[]}
const intakeQuotes=new Map();
let intakeLoading=false,intakeScope='';
function intakeIdentity(c){
  return Object.fromEntries(['name','cardNumber','edition','kind','grade','condition','designation'].map(k=>[k,c[k]||(k==='kind'&&c.source==='psa'?'psa':'')]));
}
function intakeQuote(c){return intakeQuotes.get(JSON.stringify(intakeIdentity(c)))}
function intakeStatus(c){
  if(!ShopSync.configured())return dual('Connect shop','請連接店舖');
  switch(intakeQuote(c)?.lookup){
    case 'complete':return dual('No matching sales','暫無相符成交');
    case 'identity':return dual('Check card details','請核對卡牌資料');
    case 'offline':return dual('Connection unavailable','連線暫時中斷');
    case 'waiting':return dual('Waiting for connection','等待連線');
    case 'paused':case 'failed':return dual('Search paused','查詢已暫停');
    case 'fx':return dual('HKD rate unavailable','匯率待更新');
    default:return dual('Searching…','查詢中…');
  }
}
const saleKey=s=>'live-'+s.item_id+'@'+s.date;
function liveIntakeSales(c){
  const sales=intakeQuote(c)?.sales||[];
  const saved=c.selectedSale;
  return saved&&Number.isFinite(saved.hkd)&&!sales.some(s=>saleKey(s)===saleKey(saved))?[...sales,saved]:sales;
}
function liveIntakeOptions(c){
  const sales=liveIntakeSales(c);
  if(!sales.length)return '<p>'+intakeStatus(c)+'</p>';
  const lowest=Math.min(...sales.filter(s=>s.hkd!=null).map(s=>s.hkd));
  return '<h3>'+dual('Recent eBay sales','近期 eBay 成交')+'</h3>'+sales.map(s=>{
    const id=saleKey(s),selected=id===c.sale;
    return '<button class="sale-option" data-sale="'+esc(id)+'" aria-pressed="'+selected+'" '+(s.hkd==null?'disabled':'')+'><span><b>eBay</b><small>'+esc(s.date)+'</small></span><span><strong>'+money(s.hkd)+'</strong><small>'+[s.hkd===lowest?dual('Lowest','最低價'):'',selected?dual('Selected','已選'):''].filter(Boolean).join(' · ')+'</small></span></button>';
  }).join('');
}
async function refreshIntakeQuotes(){
  if(page!=='intake'||intakeLoading||document.hidden||!ShopSync.configured())return;
  intakeLoading=true;
  try{
    const scope=await ShopSync.priceCacheKey();
    if(scope!==intakeScope){intakeQuotes.clear();intakeScope=scope}
    const keys=[...new Set(intakeCards().filter(realCard).map(c=>JSON.stringify(intakeIdentity(c))))].filter(k=>Date.now()-(intakeQuotes.get(k)?.updated||0)>=14000);
    for(let start=0;start<keys.length;start+=32){
      const batch=keys.slice(start,start+32);
      try{
        const {quotes}=await ShopSync.api('/market/intake-prices',{cards:batch.map(k=>JSON.parse(k))});
        const results=await Promise.all(quotes.map(async q=>{
          const sales=await Promise.all(q.sales.map(CounterPrices.convert));
          return {sales,lookup:sales.length&&sales.every(s=>s.hkd==null)?'fx':q.lookup};
        }));
        if(results.length!==batch.length)throw Error('Incomplete intake response');
        if(scope!==await ShopSync.priceCacheKey())return;
        batch.forEach((k,i)=>intakeQuotes.set(k,{...results[i],updated:Date.now()}));
      }catch{batch.forEach(k=>intakeQuotes.set(k,{sales:intakeQuotes.get(k)?.sales||[],lookup:'offline',updated:Date.now()}))}
    }
    if(keys.length&&page==='intake'){
      const list=$('#intake-prices');
      if(list){list.innerHTML=intakeListRows(intakeCards());localize(list)}
      const options=$('#intake-sales'),card=intakeCards().find(c=>entryKey(c)===detailId);
      if(options&&card){options.innerHTML=liveIntakeOptions(card);localize(options)}
    }
  }finally{intakeLoading=false}
}
setInterval(refreshIntakeQuotes,15000);
document.addEventListener('visibilitychange',refreshIntakeQuotes);
function auctionSection(card){
  const sales=salesFor(card);
  if(!sales.length)return "";
  const note=dual("Historical eBay auctions recorded by PSA. Tap a sale to use its value. Demo conversion: US$1 = HK$7.80.","PSA 收錄的 eBay 歷史拍賣。點選一筆作參考價。示範換算：US$1 = HK$7.80。");
  return '<h3>'+dual("eBay auction results","eBay 拍賣成交")+'</h3><p class="smallnote">'+note+'</p>'+sales.map(sale=>{
    const id="ebay-"+sale.lot;
    const amount=sale.usd.toLocaleString("en-US",{minimumFractionDigits:2,maximumFractionDigits:2});
    return '<button class="sale-option" data-sale="'+id+'" aria-pressed="'+(card.sale===id)+'"><span><b>eBay</b><small>'+sale.date+'</small></span><span><strong>US$'+amount+'</strong><small>≈ '+money(sampleHkd(sale))+(card.sale===id?' · '+dual('Selected','已選'):'')+'</small></span></button><p class="smallnote"><a rel="external" href="https://www.psacard.com'+sale.record+'">'+dual("PSA record","PSA 紀錄")+'</a> · <a rel="external" href="https://www.ebay.com/itm/'+sale.lot+'">eBay #'+sale.lot+'</a></p>';
  }).join("");
}
function readIntakeEntry(row){
  const cert=typeof row==="string"?row:row?.cert;
  const card=intakeCatalog.find(c=>entryKey(c)===cert);
  if(card&&!realCard(row)){
    const historical=salesFor(card).find(sale=>"ebay-"+sale.lot===row?.sale);
    if(historical)return {...card,sale:row.sale,reference:sampleHkd(historical)};
    const chosen=comparableSales[card.id]?.find(([p,d])=>p+"@"+d===row?.sale);
    return {...card,sale:chosen?row.sale:null,reference:chosen?chosen[2]:card.reference};
  }
  if(realCard(row)&&typeof row.name==="string"&&typeof row.grade==="string"){
    if(row.kind==="raw"? !/^raw-[a-z0-9-]+$/.test(row.uid):!/^\d{1,20}$/.test(cert))return;
    const selected=salesFor(row).find(sale=>"ebay-"+sale.lot===row.sale);
    const chosen=row.selectedSale;
    const latest=intakeQuote(row)?.sales.find(s=>Number.isFinite(s.hkd));
    return {...row,reference:chosen&&saleKey(chosen)===row.sale&&Number.isFinite(chosen.hkd)?chosen.hkd:selected?sampleHkd(selected):latest?.hkd??null};
  }
}
function intakeDetails(cert){
  const card=intakeCards().find(c=>entryKey(c)===cert);if(!card)return;
  if(realCard(card)){
    modal(dual("Select reference price","選擇參考價"),'<h3>'+esc(card.name)+' · '+esc(identityText(card))+'</h3><p>'+esc(card.edition)+' · '+esc(card.cardNumber)+'</p><p>'+esc(card.cert)+'</p><div id="intake-sales">'+liveIntakeOptions(card)+'</div>',"intakeDetails",cert);return;
  }
  const sales=card.source==="psa"?[]:comparableSales[card.id]||[];
  const lowest=Math.min(...sales.map(entry=>entry[2]));
  const rows=sales.map(([platform,date,price])=>{
    const id=platform+"@"+date;
    return `<button class="sale-option" data-sale="${id}" aria-pressed="${card.sale===id}"><span><b>${platform}</b><small>${date}</small></span><span><strong>${money(price)}</strong><small>${[price===lowest?dual("Lowest","最低價"):"",card.sale===id?dual("Selected","已選"):""].filter(Boolean).join(" · ")}</small></span></button>`;
  });
  modal(dual("Select reference price","選擇參考價"),`<h3>${esc(translate(card.name))} · ${esc(card.grade)}</h3><p class="sub">${esc(card.edition||series(card)+" · "+cardNumber({...card,no:card.no||"085"}))} · ${esc(cert)}</p><p>${dual("Current reference","目前參考價")} <b>${card.reference===null?translate("暂无参考价"):money(card.reference)}</b></p>`+
    auctionSection(card)+(sales.length?'<p class="smallnote">'+dual("Recent simulated sales for this edition and grade. Tap a sale to use its price.","以下為同版本、同評級的近期模擬成交。點選一筆即可採用該價格。")+'</p>'+rows.join(""):'<p>暂无参考价</p>'),"intakeDetails",cert);
}
function chooseSale(id){
  if(dialog!=="intakeDetails")return;
  const cards=intakeCards(),card=cards.find(c=>entryKey(c)===detailId);
  if(!card)return;
  if(realCard(card)){
    const sale=liveIntakeSales(card).find(s=>saleKey(s)===id);
    if(!sale||!Number.isFinite(sale.hkd))return;
    card.sale=id;card.selectedSale=sale;
    try{saveIntake(cards,true)}catch{return error(dual('Could not save the selection','未能儲存所選成交'))}
    closeModal();render();return;
  }
  const historical=salesFor(card).some(sale=>"ebay-"+sale.lot===id);
  if(!historical&&!comparableSales[card.id]?.some(([p,d])=>p+"@"+d===id))return;
  card.sale=id;saveIntake(cards);closeModal();render();
}
function intakeRow(c){
  const historical=salesFor(c).find(sale=>"ebay-"+sale.lot===c.sale);
  const live=c.selectedSale||intakeQuote(c)?.sales.find(s=>Number.isFinite(s.hkd));
  const origin=historical?"eBay · "+historical.date:live?'eBay · '+live.date:!realCard(c)?dual("Simulated","模擬行情"):"";
  const price=c.reference===null?intakeStatus(c):money(c.reference);
  return `<div class="stock intake-row"><button class="intake-open" data-intake="${esc(entryKey(c))}">${realCard(c)?"":thumbnail(c)}<span><b>${esc(translate(c.name))}</b><small>${esc(identityText(c))} ${esc(c.cert)}</small></span><strong>${price}${origin?"<small>"+origin+"</small>":""}</strong> ›</button><button class="remove" aria-label="${dual("Remove","移除")} ${esc(entryKey(c))}" data-act="batchRemove:${esc(entryKey(c))}">×</button></div>`;
}
document.addEventListener("click",e=>{
  const el=e.target.closest("[data-intake],[data-sale]");if(!el)return;
  if(el.dataset.intake)intakeDetails(el.dataset.intake);else chooseSale(el.dataset.sale);
});
