const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
(async()=>{
  let timer,interval,opened=0,signals=0,saved=0,changed=0,form,html='';
  const listeners={},stock={id:'shelf-psa9',name:'Shelf card',kind:'psa',grade:'PSA 9',price:80,markup:10,loc:'A1',cert:'never-send'};
  let summary={current:200,previous:100,current_date:'2026-06-01',previous_date:'2025-12-01',age_days:188,current_count:1,previous_count:1,change:100,alert:true,currency:'HKD',price_basis:'displayed_conversion',basis_label:'HKD reference',reference_key:'sale-1',status:'ready'};
  const history={status:'pending',message:'Automatic history queued',next_run:1};
  const watch=()=>({id:'watch-9',spec:{name:'Shelf card',group:'PSA-9',stock_ids:[stock.id]},summary,history,ebay_requested:ebayRequested,records:2,last_success:1,last_attempt:1,fresh:false});
  let extraWatches=[],ebayRequested=false,bridgeConnected=false,paused=false,lastToast="",ebayCalls=0,cloud=false;
  const snapshot=()=>({settings:{provider:'browser',cloud,daily:true,history_enabled:true,browser_once:false,usd_hkd:null},watches:[watch(),...extraWatches],jobs:[],guard:{paused},bridge:{connected:bridgeConnected}});
  const context={URL,Date,Event,AbortSignal,language:'en',page:'home',role:'老板',state:{items:[stock]},
    document:{hidden:false,addEventListener(name,f){listeners[name]=f}},window:{dispatchEvent(){signals++}},
    setTimeout(f){timer=f;return 1},clearTimeout(){timer=null},setInterval(f){interval=f},
    render(){},save(){saved++},navigate(){},toast(message){lastToast=message},closeModal(){},error(message){throw Error(message)},
    money:n=>'HK$'+n,round:n=>Math.round(n*100)/100,byId:()=>stock,
    reprice(c,value){changed++;c.price=value},
    modal(title,body){html=body;form={stock:{value:stock.id},price:{value:''}}},$:()=>form,
    fetch:async(url,options)=>{
      if(url.includes('/fx/JPY/'))return {ok:true,json:async()=>({date:'2026-12-06',base:'JPY',quote:'HKD',rate:0.048734})};
      if(url.endsWith('/collect')){ebayCalls++;ebayRequested=true}
      if(url.endsWith('/sync'))assert.equal(JSON.parse(options.body).items[0].cert,undefined);
      if(url.endsWith('/daily-open'))opened++;
      return{ok:true,json:async()=>snapshot()};
    }};
  vm.createContext(context);vm.runInContext(fs.readFileSync(__dirname+'/../dist/market.js','utf8'),context);
  const api=vm.runInContext('SlabMarket',context);
  await timer();
  assert.equal(opened,1);assert.ok(signals);
  assert.match(api.priceCell(stock),/200/);assert.match(api.priceCell(stock),/2026-06-01/);
  assert.match(api.priceCell(stock),/Automatic history queued/);
  assert.match(api.moveCell(stock),/100\.0%/);assert.ok(api.needsReview(stock));
  assert.match(api.dashboard(),/Shelf card/);assert.match(api.dashboard(),/review first/);
  cloud=true;await interval();api.view();
  await listeners.click({target:{closest:()=>({dataset:{market:'collect'}})}});
  await interval();
  assert.equal(ebayCalls,1);assert.match(lastToast,/Waiting for the desktop collector/);
  assert.match(api.view(),/eBay check queued/);
  paused=true;await interval();
  await listeners.click({target:{closest:()=>({dataset:{market:'collect'}})}});
  assert.equal(ebayCalls,1);assert.match(lastToast,/Collection is paused/);
  ebayRequested=false;paused=false;cloud=false;await interval();
  await interval();await interval();assert.equal(opened,1); // Reopening/polling never makes a second daily request.
  api.view();
  const click=action=>listeners.click({target:{closest:()=>({dataset:{market:action}})}});
  click('ack');assert.equal(saved,1);assert.equal(api.needsReview(stock),false);
  summary={...summary,current:220,reference_key:'new-sale'};await interval();assert.equal(api.needsReview(stock),true);
  api.view();click('price');assert.match(html,/2026-06-01/);
  assert.equal(form.price.value,242); // HKD stays HKD, without another FX conversion.
  await form.onsubmit({preventDefault(){}});assert.equal(changed,1);assert.equal(stock.price,242);
  assert.equal(api.needsReview(stock),false);
  summary={...summary,current:102000,currency:'USD',basis_label:'Fanatics includes premium',current_sources:[{source:'historical-archive',venue:'Fanatics Collect',url:'https://www.fanaticscollect.com/weekly/verified-lot',payment_status:'Paid'}]};await interval();
  assert.match(api.priceCell(stock),/Historical backfill/);assert.match(api.priceCell(stock),/Fanatics includes premium/);
  assert.match(api.priceCell(stock),/Source marks Paid/);assert.match(api.priceCell(stock),/https:\/\/www.fanaticscollect.com/);
  summary.current_sources[0].payment_status='unknown';assert.match(api.priceCell(stock),/Payment unverified/);
  summary.current_sources[0].source='fanatics-history';summary.current_sources[0].payment_status='Paid';
  assert.match(api.priceCell(stock),/Automatic history \/ source/);assert.doesNotMatch(api.priceCell(stock),/Historical backfill/);
  summary={...summary,current:null,previous:null,change:null,alert:false,status:'no_price',reference_key:''};await interval();
  assert.match(api.priceCell(stock),/No reference yet/);assert.equal(api.needsReview(stock),false);
  const reasons=['议价金额未公开','成交語言待確認','未确认已付款','自訂<原因>',''];
  extraWatches=reasons.map((reason,i)=>({...watch(),id:'pending-'+i,pending_latest:{reason}}));
  await interval();
  const rows=()=>Array.from(api.view().matchAll(/<tr class="market-watch [^>]*>([\s\S]*?)<\/tr>/g),m=>m[1]);
  const english=rows();
  assert.equal(english.length,6);assert.doesNotMatch(english[0],/not disclosed/);
  assert.match(english[1],/Accepted offer amount not disclosed/);
  assert.match(english[2],/Card language unconfirmed in sale record/);
  assert.match(english[3],/Payment not confirmed/);assert.match(english[4],/自訂&lt;原因&gt;/);
  assert.match(english[5],/No review reason provided/);
  context.language='zh-HK';const hk=rows();
  assert.match(hk[1],/議價成交金額未公開/);assert.match(hk[2],/成交記錄未確認卡牌語言/);
  assert.doesNotMatch(hk[2],/議價/);assert.match(hk[3],/成交記錄未確認已付款/);
  extraWatches[0]={...extraWatches[0],
    pending_latest:{sold_at:'2026-06-02T15:00:00Z',amount:999,reason:'议价金额未公开'},
    summary:{...summary,current:150,current_date:'2026-06-01',latest:{sold_at:'2026-06-01T19:00:00Z',amount:178,currency:'HKD'}}};
  await interval();const fallback=rows()[1];
  assert.match(fallback,/HK\$178/);assert.match(fallback,/最近可用成交 · 2026-06-01/);
  assert.match(fallback,/較新記錄：議價成交金額未公開/);assert.doesNotMatch(fallback,/999/);
  summary={...summary,current:369656,currency:'JPY',current_date:'2026-12-06',latest:{amount:325458,currency:'JPY',sold_at:'2026-12-06',source:'ebay-browser'}};
  await interval();assert.equal(api.latestPrice(stock),'HK$15,860.87');
  console.log('UI: old sale prices, 100% rise, shop-price gap, daily idempotency, review acknowledgment, and HKD repricing passed.');
})().catch(error=>{console.error(error);process.exitCode=1});
