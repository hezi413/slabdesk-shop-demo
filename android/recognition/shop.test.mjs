import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import worker from './sync-worker.mjs';
import {Shop} from './shop.mjs';
import {identity,normalize,summarize,historyUrl} from './market-core.mjs';
function context(db=new DatabaseSync(':memory:')){
 const ctx={storage:{sql:{exec(sql,...args){const stmt=db.prepare(sql);return stmt.columns().length?stmt.all(...args):((stmt.run(...args)),[])}},transactionSync(f){db.exec('BEGIN');try{const out=f();db.exec('COMMIT');return out}catch(e){db.exec('ROLLBACK');throw e}},async setAlarm(t){ctx.alarm=t},async deleteAlarm(){ctx.alarm=null}},blockConcurrencyWhile:f=>f()};return ctx;
}
const item=(id='venusaur',grade='PSA 9')=>({id,name:'Venusaur',no:'15/102',edition:'Base Set 1st Edition Holo English',kind:'psa',grade,price:100,history:[],loc:'A1'});
const req=(path,body)=>new Request('https://shop.test/v1/shop'+path,{method:body?'POST':'GET',headers:{'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined});
const change=(card,baseVersion=0)=>({id:card.id,item:card,baseVersion});
test('intake-only search reaches the collector, reuses verified sales and leaves inventory untouched',async()=>{
 const s=new Shop(context(),{}),card={...item(),cardNumber:'15/102'};
 const lookup=async()=>{const r=await s.fetch(req('/market/intake-prices',{cards:[card]}));assert.equal(r.status,200);return (await r.json()).quotes[0]};
 assert.deepEqual((await lookup()).sales,[]);
 const bridge=async()=>(await s.fetch(req('/bridge/pull'))).json();
 const first=await bridge(),watch=first.requests[0];
 assert.equal(first.intake_queries.length,1);assert.equal(first.items.length,0);assert.equal(s.inventory().revision,0);
 const row={title:'1999 English Venusaur Base Set 1st Edition Holo 15/102 PSA 9',item_id:'123456789123',sold_at:'2026-01-01T00:00:00Z',amount:321,currency:'HKD',evidence_version:3,sale_format:'sold'};
 await s.fetch(req('/bridge',{rows:[{watch,row}],ack:[watch],ebay_progress:{[watch]:'complete'}}));
 const quoted=await lookup();assert.equal(quoted.lookup,'complete');assert.equal(quoted.sales[0].amount,321);
 await save(s,[change(card)]);
 assert.equal((await bridge()).intake_queries.length,0);
 await save(s,[{id:card.id,baseVersion:s.inventory().versions[card.id],deleted:true}]);
 assert.equal((await bridge()).intake_queries.length,1);assert.equal((await lookup()).sales[0].amount,321);
 s.sql.exec('UPDATE intake_queries SET expires=0');
 assert.equal((await bridge()).intake_queries.length,0);assert.equal(s.all('SELECT active FROM watches WHERE id=?',watch)[0].active,0);
});
async function save(shop,changes,id=crypto.randomUUID()){const r=await shop.fetch(req('/inventory/changes',{changes,mutationId:id}));return {status:r.status,data:await r.json()};}
const sold=(id='WEEKLY1234567',price='100',date='2026-01-01T12:00:00.000 PST')=>({id,title:'1999 Pokemon Base Set 1st Edition Venusaur #15 PSA 9',purchasePrice:price,soldDate:date,auctionType:'WEEKLY',gradingService:'PSA',grade:9,category:'Pokémon (English)',isComplete:true,paymentStatus:'Paid',purchasedQuantity:0});
test('seller photo supplies missing evidence once and never supplies prices',async()=>{
 const ctx=context(),pending=[];ctx.waitUntil=p=>pending.push(p);
 const img='https://i.ebayimg.com/images/g/example/s-l500.webp';
 const ocr={kind:'psa',grade:'10',name:'Pikachu',cardNumber:'79',language:'English',faceQuote:'Steel Headbutt',printedSetName:'Holon Phantoms',labelPrinting:''};
 let calls=0;
 const s=new Shop(ctx,{RECOGNITION_SHOP_TOKEN:'test',RECOGNITION:{fetch:async(url,init)=>{calls++;assert.match(url,/sales\/read-photo$/);assert.equal(init.headers['Content-Type'],'image/webp');return Response.json(ocr)}}});
 await save(s,[change({...item(),id:'test-card',name:'Pikachu',no:'79/110',edition:'EX Holon Phantoms · Delta Species · Non-Holo · English',grade:'PSA 10'})]);
 const watch=s.snapshot().watches[0].id;
 const row={source:'ebay-browser',item_id:'123456789111',sold_at:'2026-01-01T12:00:00Z',amount:213,currency:'HKD',title:'Pikachu Delta Species EX Holon Phantoms Non-Holo 79/110 PSA 10',seller_image:img,sale_format:'auction',bids:2,evidence_version:3};
 const original=globalThis.fetch;
 globalThis.fetch=async url=>{assert.equal(url,img.replace('s-l500.webp','s-l1600.jpg'));return new Response('image',{headers:{'Content-Type':'image/webp'}})};
 try{
  for(let i=0;i<2;i++){const res=await s.fetch(req('/bridge',{rows:[{watch,row}]}));assert.equal(res.status,200);await Promise.all(pending);}
  const [saved]=s.rows(watch);assert.equal(saved.status,'included');assert.equal(saved.amount,213);assert.equal(saved.title,row.title);assert.equal(calls,1);
  const spec=s.snapshot().watches[0].spec;
  const {classify}=await import('./market-core.mjs');
  for(const change of [{grade:'9'},{cardNumber:'78'},{language:'Japanese'},{printedSetName:'Power Keepers'},{labelPrinting:'Reverse Holo'},{faceQuote:''}]){
   assert.notEqual(classify({...saved,photo_evidence:{...ocr,...change}},spec)[0],'included');
  }
  assert.notEqual(classify({...saved,best_offer:true},spec)[0],'included');
 }finally{globalThis.fetch=original}
});
test('same shop data is shared, per-card conflicts cannot overwrite inventory, requests are idempotent',async()=>{
 const s=new Shop(context(),{});const mutation=crypto.randomUUID(),a=await save(s,[change(item('a'))],mutation);assert.equal(a.status,200);
 assert.deepEqual(await save(s,[change(item('a'))],mutation),a);
 await save(s,[change(item('b'))]);assert.equal(s.inventory().items.length,2);
 assert.equal((await save(s,[change({...item('a'),price:999})])).status,409);assert.equal(s.inventory().items[0].price,100);
 const updated=await save(s,[change({...item('a'),price:120},a.data.versions.a)]);assert.equal(updated.status,200);
 assert.equal((await save(s,[{id:'a',baseVersion:a.data.versions.a,deleted:true}])).status,409);
 assert.equal((await save(s,[{id:'a',baseVersion:updated.data.versions.a,deleted:true}])).status,200);
 assert.deepEqual(s.inventory().items.map(i=>i.id),['b']);assert.ok(s.inventory().versions.a);
 assert.equal(s.snapshot().watches.length,1);assert.equal(s.snapshot().watches[0].count,1);
});
test('mobile entry creates a real history job, no date cutoff, daily schedule survives restart',async()=>{
 const db=new DatabaseSync(':memory:'),ctx=context(db),s=new Shop(ctx,{});await save(s,[change(item())]);assert.ok(ctx.alarm);
 const original=globalThis.fetch;let queried;
 globalThis.fetch=async url=>{queried=url;return Response.json({_embedded:{SalesRecords:[sold(),sold('WEEKLY1234568','50','2025-01-01T12:00:00.000 PST')]},page:{number:0,totalElements:2,totalPages:1}})};
 try{await s.alarm()}finally{globalThis.fetch=original}
 const snapshot=s.snapshot();assert.equal(snapshot.watches[0].summary.current,100);assert.equal(snapshot.watches[0].summary.change,100);assert.equal(snapshot.watches[0].history.status,'ready');assert.ok(snapshot.watches[0].summary.age_days>180);assert.ok(!queried.includes('days='));
 const restored=new Shop(context(db),{});await restored.ready;assert.equal(restored.snapshot().watches[0].summary.current,100);
 const before=s.snapshot().jobs.length;await s.alarm();assert.equal(s.snapshot().jobs.length,before);
});
test('first look skips unmatched pages and stops on the first page with a paid match',async()=>{
 const s=new Shop(context(),{});await save(s,[change(item())]);
 const original=globalThis.fetch,pages=[];
 globalThis.fetch=async url=>{
  const number=Number(new URL(url).searchParams.get('page'));pages.push(number);
  const row=number===0?{...sold(),paymentStatus:'Unpaid'}:sold();
  return Response.json({_embedded:{SalesRecords:[row]},page:{number,totalElements:101,totalPages:3}});
 };
 try{
  await s.alarm();assert.equal(s.snapshot().watches[0].history.cursor,1);
  s.set('guard',{...s.guard(),last_request:0});s.sql.exec('UPDATE watches SET next_run=0');
  await s.alarm();const w=s.snapshot().watches[0];assert.equal(w.summary.latest.amount,100);
  assert.equal(w.summary.previous,null);assert.equal(w.history.status,'ready');
  await s.alarm();assert.deepEqual(pages,[0,1]);
 }finally{globalThis.fetch=original}
});
test('refresh scans past newer pending sales even with two cached sale dates',async()=>{
 const shop=new Shop(context(),{});await save(shop,[change(item())]);
 const original=globalThis.fetch;
 const run=async(number,rows,totalPages)=>{
  shop.set('guard',{...shop.guard(),last_request:0});shop.sql.exec('UPDATE watches SET next_run=0');
  globalThis.fetch=async url=>{
   assert.equal(Number(new URL(url).searchParams.get('page')),number);
   return Response.json({_embedded:{SalesRecords:rows},page:{number,totalElements:totalPages===1?rows.length:51,totalPages}});
  };
  await shop.alarm();return shop.snapshot().watches[0];
 };
 try{
  await run(0,[sold(),sold('WEEKLY1234568','50','2025-12-01T12:00:00.000 PST')],1);
  const pending={...sold('WEEKLY1234569','999','2026-05-01T12:00:00.000 PST'),paymentStatus:'Unpaid'};
  let w=await run(0,[pending],2);assert.equal(w.history.cursor,1);assert.equal(w.summary.latest.amount,100);
  w=await run(1,[sold('WEEKLY1234570','178','2026-04-01T12:00:00.000 PST')],2);
  assert.equal(w.summary.latest.amount,178);assert.equal(w.pending_latest.amount,999);assert.equal(w.history.status,'ready');
 }finally{globalThis.fetch=original}
});
test('paid state, exact grades, raw conditions, language and price bases remain separate',async()=>{
 const spec=await identity(item());assert.equal(normalize(sold(),spec).status,'included');
 for(const bad of [{...sold(),paymentStatus:'Unpaid'},{...sold(),grade:10},{...sold(),title:sold().title.replace('1999','2000')},{...sold(),title:sold().title+' Portuguese'}])assert.notEqual(normalize(bad,spec).status,'included');
 const raw=await identity({id:'raw',name:'Mewtwo V',no:'SWSH223',edition:'Black Star Promos English',kind:'raw',condition:'NM'});
 const record={...sold(),title:'Mewtwo V (SWSH223) [Black Star Promos] Near Mint Holofoil',gradingService:'',grade:null,auctionType:'FIXED',category:'Pok茅mon (English)',purchasedQuantity:1};
 assert.equal(normalize(record,raw).status,'included');assert.equal(normalize({...record,title:record.title.replace('Near Mint','Lightly Played')},raw).status,'excluded');
 const r=normalize(sold(),spec),fixed={...r,price_basis:'fanatics_fixed',sold_at:'2026-01-02T12:00:00Z',amount:200};assert.equal(summarize([r,fixed]).previous,null);
 assert.match(historyUrl(spec),/PSA\+9/);
});
test('403/429/challenge persistently pauses without retries or losing prices',async()=>{
 for(const result of [new Response('',{status:403}),new Response('',{status:429}),new Response('captcha challenge')]){
  const s=new Shop(context(),{});await save(s,[change(item())]);const old=globalThis.fetch;let calls=0;globalThis.fetch=async()=>{calls++;return result};
  try{await s.alarm();await s.alarm()}finally{globalThis.fetch=old}
  assert.equal(calls,1);assert.equal(s.guard().paused,true);
 }
});
test('eBay requests are visible per watch until acknowledged by the desktop bridge',async()=>{
 const shop=new Shop(context(),{});await save(shop,[change(item())]);
 const id=shop.snapshot().watches[0].id;
 const send=(url,body)=>shop.fetch(new Request('https://worker.test/v1/shop'+url,{method:'POST',body:JSON.stringify(body)}));
 assert.equal((await send('/market/collect',{id})).status,200);
 assert.equal(shop.snapshot().watches[0].ebay_requested,true);
 assert.equal(shop.snapshot().bridge.connected,false);
 assert.equal((await send('/bridge',{rows:[],ack:[id]})).status,200);
 assert.equal(shop.snapshot().watches[0].ebay_requested,false);
 assert.equal(shop.snapshot().bridge.connected,true);
});
test('cloud endpoints require shop auth and approved origins; recognition stays compatible',async()=>{
 const request=new Request('https://worker.test/v1/shop/inventory',{headers:{Origin:'https://slabpilot.invalid'}});
 assert.equal((await worker.fetch(request,{SHOP_SCAN_TOKEN:'secret',SHOP:{}})).status,401);
 assert.equal((await worker.fetch(new Request(request,{headers:{Origin:'https://evil.test',Authorization:'Bearer secret'}}),{SHOP_SCAN_TOKEN:'secret',SHOP:{}})).status,403);
 let calls=0;const env={SHOP_SCAN_TOKEN:'secret',SHOP:{idFromName:n=>n,get:()=>({fetch:async()=>{calls++;return Response.json({revision:1,items:[]})}})}};
 const good=await worker.fetch(new Request(request,{headers:{Origin:'https://slabpilot.invalid',Authorization:'Bearer secret'}}),env);assert.equal(good.status,200);assert.equal(calls,1);assert.equal(good.headers.get('Access-Control-Allow-Origin'),'https://slabpilot.invalid');
});

test('Holon Phantoms language is checked against independent sale evidence',async()=>{
 const spec=await identity({id:'cgc-123',kind:'cgc',grade:'CGC 10',designation:'Pristine',name:'Pikachu',no:'79/110',edition:'2006 EX Holon Phantoms · German'});
 assert.equal(spec.identity_error,undefined);
 const sale={...sold(),title:'2006 EX Holon Phantoms Pikachu 79/110 CGC 10 Pristine',gradingService:'CGC',grade:10};
 for(const [category,status] of [['German','included'],['English','excluded'],['','review'],['Japanese','excluded']]){
  assert.equal(normalize({...sale,category},spec).status,status);
 }
 assert.equal(normalize({...sale,title:sale.title+' English',category:'German'},spec).status,'excluded');
 const tc=await identity({...item(),id:'tc',edition:'Base Set · Traditional Chinese'});
 assert.equal(tc.language,'Traditional Chinese');
 assert.notEqual(tc.id,(await identity({...item(),id:'sc',edition:'Base Set · Simplified Chinese'})).id);
});

test('reports each missing matching field and leaves valid fields out',async()=>{
 const example={...item(),id:'cgc-123',name:'Pikachu',no:'79/110',edition:'EX Holon Phantoms',kind:'cgc',grade:'CGC 10',designation:'pristine'};
 assert.equal((await identity(example)).identity_error,'卡面語言未確認，請選擇語言');
 assert.equal((await identity({...example,no:'',edition:'English',designation:''})).identity_error,'缺少卡號；缺少系列／版本；缺少 CGC 盒標等級');
 assert.equal((await identity({...example,edition:'EX Holon Phantoms German'})).identity_error,undefined);
 assert.match((await identity({...example,edition:'EX Holon Phantoms English German'})).identity_error,/多個語言/);
});

test('history uses Workers-compatible manual redirects and never requests the redirect target',async()=>{
 const s=new Shop(context(),{});await save(s,[change(item())]);
 const old=globalThis.fetch,urls=[];
 globalThis.fetch=async(url,opts)=>{
  urls.push(String(url));assert.equal(opts.redirect,'manual');
  return new Response(null,{status:302,headers:{Location:'https://example.invalid/redirect'}});
 };
 try{await s.alarm();await s.alarm()}finally{globalThis.fetch=old}
 assert.equal(urls.length,1);assert.equal(s.guard().paused,true);
 assert.match(s.snapshot().watches[0].message,/重新導向.*302/);
 assert.equal(s.snapshot().watches[0].summary.current,null);
});
test('upgrading requeues the redirect configuration error without deleting job history',async()=>{
 const db=new DatabaseSync(':memory:'),s=new Shop(context(db),{});
 await save(s,[change(item())]);const w=s.snapshot().watches[0];
 const msg="Invalid redirect value. Use 'follow' or 'manual'. To use 'error', enable the fetch_redirect_error compatibility flag.";
 s.sql.exec("UPDATE watches SET status='error',message=? WHERE id=?",msg,w.id);
 s.sql.exec("INSERT INTO jobs(watch,started,status,message) VALUES(?,1,'error',?)",w.id,msg);
 s.sql.exec("DELETE FROM meta WHERE key='redirect_mode_v1'");
 const reopened=new Shop(context(db),{});await reopened.ready;
 assert.equal(reopened.snapshot().watches[0].history.status,'pending');
 assert.equal(reopened.snapshot().jobs[0].message,msg);assert.ok(reopened.ctx.alarm);
});
test('saving a valid identity clears the old status before the next scheduled query',async()=>{
 const s=new Shop(context(),{});await save(s,[change(item())]);
 const w=s.snapshot().watches[0];
 s.sql.exec("UPDATE watches SET status='identity',message='legacy error' WHERE id=?",w.id);
 const res=await s.fetch(req('/market/identity',{id:w.id,english_name:w.spec.en,number:w.spec.number,edition:w.spec.edition}));
 assert.equal(res.status,200);const after=s.snapshot().watches[0];
 assert.equal(after.history.status,'pending');assert.equal(after.spec.identity_error,undefined);assert.notEqual(after.message,'legacy error');
 const pull=await (await s.fetch(req('/bridge/pull'))).json();
 assert.deepEqual(pull.identity_overrides,[{id:w.id,english_name:w.spec.en,number:w.spec.number,edition:w.spec.edition,group:w.spec.group,label:''}]);
});

test('catalogue print evidence admits matching paid Shadowless sales and rejects contradictory language',async()=>{
 const spec=await identity({id:'mewtwo',kind:'psa',grade:'PSA 10'});
 const row={...sold(),title:'1999 Pokemon Base Set Shadowless 1st Edition Holo Mewtwo #10 PSA 10 GEM MINT',grade:10,category:'Pokémon'};
 assert.equal(normalize(row,spec).status,'included');
 assert.equal(normalize({...row,title:row.title.replace('Shadowless ','')},spec).status,'review');
 assert.equal(normalize({...row,category:'Japanese'},spec).status,'excluded');
 assert.equal(normalize({...row,paymentStatus:'Unpaid'},spec).status,'review');
});

test('eBay JPY sale and disclosed offers use matched print and grade; historical HKD rate is cached',async()=>{
 const shop=new Shop(context(),{});
 const card={...item('card1','PSA 10'),name:'Pikachu',no:'085',edition:'SV Black Star Promos Grey Felt Hat English'};
 await save(shop,[change(card)]);
 const spec=await identity(card),sold_at='2026-01-01T00:00:00Z';
 const row={item_id:'123456789100',title:'Pokemon SV Black Star Promos Pikachu Van Gogh Grey Felt Hat 2023 #085 PSA 10',currency:'JPY',amount:325458,sold_at,bids:21,sale_format:'auction',evidence_version:3,source:'ebay-browser'};
 assert.equal(shop.ebay(row,spec).status,'included');
 for(const title of ['Pikachu with Grey Felt Hat 2023 SVP Promo #085 English Full Art PSA 10','PSA 10 Pikachu with Grey Felt Hat 085 Pokemon Van Gogh - English']){
  assert.equal(shop.ebay({...row,title},spec).status,'included');
 }
 assert.equal(shop.ebay({...row,title:row.title+' #086'},spec).status,'excluded');
 assert.equal(shop.ebay({...row,best_offer:true},spec).status,'review');
 assert.equal(shop.ebay({...row,best_offer:true,sale_format:'offer',offer_disclosed:true},spec).status,'included');
 assert.equal(shop.ebay({...row,title:row.title.replace('PSA 10','PSA 9')},spec).status,'excluded');
 await shop.fetch(req('/bridge',{rows:[{watch:spec.id,row}]}));
 const counter=(await (await shop.fetch(req('/market/counter-prices'))).json()).groups[0];
 assert.equal(counter.stock[0].id,'card1');
 assert.deepEqual(counter.sales,[{item_id:row.item_id,date:'2026-01-01',amount:325458,currency:'JPY'}]);
 assert.equal(counter.previous,null);
 const snap=await (await shop.fetch(req('/market/hkd'))).json();
 assert.equal(snap.watches[0].summary.latest.amount,325458);
 assert.equal((await (await shop.fetch(req('/market'))).json()).watches[0].summary.latest,null);
 const original=globalThis.fetch;let calls=0;
 try{
  globalThis.fetch=async()=>{calls++;return Response.json([{base:'JPY',quote:'HKD',date:'2025-12-31',rate:0.05}])};
  for(let i=0;i<2;i++)assert.deepEqual(await shop.fxRate('JPY','2026-01-01'),{base:'JPY',quote:'HKD',date:'2025-12-31',rate:0.05});
  assert.equal(calls,1);
 }finally{globalThis.fetch=original}
});


test('a matched eBay rise reprices each stock item and electronic label once, using dated FX',async()=>{
 const shop=new Shop(context(),{});
 const card={...item('scan-a','PSA 10'),source:'scan',name:'Pikachu',no:'085',edition:'SV Black Star Promos Grey Felt Hat English',price:100,shown:100,markup:10,mode:'电子',status:'已同步'};
 const paper={...card,id:'scan-b',mode:'纸',markup:-10};
 const higher={...card,id:'scan-c',price:500,shown:500};
 const spec=await identity(card);
 await save(shop,[change(card),change(paper),change(higher)]);
 const row={item_id:'123456789100',title:'Pokemon SV Black Star Promos Pikachu Van Gogh Grey Felt Hat 2023 #085 PSA 10',currency:'JPY',amount:2000,sold_at:'2026-01-01T00:00:00Z',bids:21,sale_format:'auction',evidence_version:3,source:'ebay-browser'};
 async function ingest(...rows){
  const r=await shop.fetch(req('/bridge',{rows:rows.map(row=>({watch:spec.id,row}))}));
  assert.equal(r.status,200);
 }
 const read=id=>shop.inventory().items.find(i=>i.id===id);
 await ingest(row);assert.equal(read(card.id).price,100);
 const fresh={...row,item_id:'123456789101',sold_at:'2026-01-02T00:00:00Z',amount:3000};
 const original=shop.fxRate.bind(shop);
 shop.fxRate=async()=>{throw Error('FX temporarily unavailable')};
 await ingest(fresh);assert.equal(read(card.id).price,100);
 shop.fxRate=original;
 for(const [day,rate] of [['2026-01-01',0.05],['2026-01-02',0.06]])
  shop.set('fx:JPY:'+day,{base:'JPY',quote:'HKD',date:day,rate});
 shop.sql.exec('UPDATE auto_price_queue SET due=0');
 await ingest();
 const updated=read(card.id);
 assert.deepEqual([updated.price,updated.shown,updated.status],[198,198,'已同步']);
 assert.deepEqual([read(paper.id).price,read(paper.id).shown,read(paper.id).status],[162,100,'待换签']);
 assert.equal(read(higher.id).price,500);
 const rev=shop.inventory().versions[card.id];
 assert.equal((await save(shop,[change({...card,price:110},1)])).status,409);
 await save(shop,[change({...updated,price:125,shown:125},rev)]);
 const manualRevision=shop.inventory().revision;
 await ingest(fresh);
 assert.equal(shop.inventory().revision,manualRevision);
 assert.equal(read(card.id).shown,125);
 const down={...fresh,item_id:'123456789102',sold_at:'2026-01-03T00:00:00Z',currency:'HKD',amount:140};
 await ingest(down);assert.equal(read(card.id).price,125);
 const ineligible={...down,item_id:'123456789103',sold_at:'2026-01-04T00:00:00Z',amount:1000,title:row.title.replace('PSA 10','PSA 9')};
 await ingest(ineligible);assert.equal(read(card.id).price,125);
 const rise={...down,item_id:'123456789104',sold_at:'2026-01-05T00:00:00Z',amount:200};
 await ingest(rise);assert.equal(read(card.id).shown,220);
});

test('counter publishes the eBay lookup lifecycle independently of Fanatics or sale availability',async()=>{
 const shop=new Shop(context(),{}),c=item('scan1');await save(shop,[change(c)]);
 const id=(await identity(c)).id;
 const state=()=>shop.counterPrices().groups[0].lookup;
 const report=(status,ack=[])=>shop.fetch(req('/bridge',{rows:[],ack,ebay_progress:{[id]:status}}));
 assert.equal(state(),'waiting');
 await report('complete');assert.equal(state(),'queued'); // a newer request awaits the collector
 await report('queued',[id]);assert.equal(state(),'queued');
 await report('running');assert.equal(state(),'running');
 await report('complete');assert.equal(state(),'complete');assert.deepEqual(shop.counterPrices().groups[0].sales,[]);
 await report('failed');assert.equal(state(),'failed');
 await report('paused');assert.equal(state(),'paused');
 await report('queued');shop.set('bridge_seen',Date.now()-121000);assert.equal(state(),'waiting');
});
