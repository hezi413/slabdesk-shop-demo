"use strict";
const CounterPrices=(()=>{
  const fields=['name','no','cardNumber','edition','grade','kind','condition','designation'];
  const identity=card=>JSON.stringify(fields.map(key=>card[key]??''));
  const rates=new Map();
  let quotes=new Map(),loading=false,scope='',offline=false;
  function quote(card){
    const value=quotes.get(card.id);
    return value?.identity===identity(card)?value:null;
  }
  function lookupText(card){
    const value=quote(card);
    const price=value?.sales[0]?.hkd;
    if(price!=null)return money(price);
    if(!ShopSync.configured())return dual('Connect shop','請連接店舖');
    if(offline)return dual('Connection unavailable','連線暫時中斷');
    if(value?.sales.length)return dual('HKD rate unavailable','匯率待更新');
    switch(value?.lookup){
      case 'queued':return dual('Queued','已排隊查詢');
      case 'running':return dual('Searching…','查詢中…');
      case 'complete':return dual('No matching sales','暫無相符成交');
      case 'waiting':return dual('Waiting for connection','等待連線');
      case 'paused':return dual('Search paused','查詢已暫停');
      case 'failed':return dual('Search interrupted','查詢中斷');
      case 'identity':return dual('Check card details','請核對卡牌資料');
      case 'unknown':return dual('Awaiting query status','等待查詢狀態');
      default:return dual('Syncing…','同步中…');
    }
  }
  function reviewKey(card){
    const latest=quote(card)?.sales[0];
    if(latest?.hkd==null)return null;
    return JSON.stringify([latest.item_id||'',latest.date,latest.currency,latest.amount]);
  }
  function needsReview(card){
    const result=quote(card);
    return result?.change<0 && reviewKey(card)!==card.marketReview?.ebay_sale;
  }
  function acknowledge(card){
    if(needsReview(card))card.marketReview={...card.marketReview,ebay_sale:reviewKey(card)};
  }
  async function convert(row){
    if(!row)return null;
    if(row.currency==='HKD')return {...row,hkd:row.amount};
    const key=row.currency+'/'+row.date;
    if(!rates.has(key))rates.set(key,ShopSync.api('/market/fx/'+key).then(fx=>{
      if(fx.base!==row.currency||fx.quote!=='HKD'||!Number.isFinite(fx.rate)||fx.rate<=0)throw Error('FX unavailable');
      return fx.rate;
    }).catch(()=>{rates.delete(key);return null}));
    const rate=await rates.get(key);
    return {...row,hkd:rate==null?null:Math.round(row.amount*rate*100)/100};
  }
  function repaint(){
    for(const el of document.querySelectorAll('[data-market-field]')){
      const card=byId(el.dataset.marketCard);
      if(!card)continue;
      const price=quote(card);
      if(el.dataset.marketField==='latest'){
        el.textContent=lookupText(card);
        el.classList.toggle('lookup-state',price?.sales[0]?.hkd==null);
      }
      else{
        const change=price?.change;
        el.textContent=formatStockChange(change);
        el.classList.toggle('stock-loss',change<0);
        el.classList.toggle('stock-gain',change>0);
      }
    }
    if(page==='review'||(page==='home'&&!document.activeElement?.matches('input,select,textarea')&&!document.querySelector('.stock-wrap.revealed')))render();
    if(dialog==='detail'){
      const card=byId(detailId),list=document.querySelector('#stock-ebay-sales');
      if(card&&list){list.innerHTML=stockSaleRows(card);for(const [id,value] of [['detail-shop-price',card.price],['detail-label-price',card.shown]]){const el=document.getElementById(id);if(el)el.textContent=money(value)}}
    }
  }
  async function refresh(){
    if(loading||document.hidden||typeof ShopSync==='undefined'||!ShopSync.configured())return;
    loading=true;
    try{
      const shop=await ShopSync.priceCacheKey();
      if(scope!==shop){
        scope=shop;quotes=new Map();
        try{quotes=new Map(JSON.parse(localStorage.getItem(shop)||'[]'))}catch{}
        repaint();
      }
      const {groups}=await ShopSync.api('/market/counter-prices');
      const next=new Map();
      for(const group of groups){
        const [sales,previous]=await Promise.all([Promise.all(group.sales.map(convert)),convert(group.previous)]);
        const current=sales[0]?.hkd;
        const change=current!=null&&previous?.hkd>0?(current/previous.hkd-1)*100:null;
        for(const stock of group.stock)next.set(stock.id,{identity:JSON.stringify(stock.identity),sales,change,lookup:group.lookup||'unknown'});
      }
      if(shop!==await ShopSync.priceCacheKey())return;
      const data=JSON.stringify([...next]);
      const restored=offline;
      offline=false;
      if(data===JSON.stringify([...quotes])&&!restored)return;
      quotes=next;
      try{localStorage.setItem(shop,data)}catch{}
      repaint();
     }catch{if(!offline){offline=true;repaint()}}finally{loading=false}
  }
  document.addEventListener('visibilitychange',refresh);
  window.addEventListener('slab-inventory-synced',refresh);
  setInterval(refresh,15000);
  setTimeout(refresh,0);
  return {convert,lookupText,needsReview,acknowledge,latest:c=>quote(c)?.sales[0]?.hkd??null,sales:c=>quote(c)?.sales||[],change:c=>quote(c)?.change??NaN};
})();
