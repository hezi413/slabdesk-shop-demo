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
async function save(shop,changes,id=crypto.randomUUID()){const r=await shop.fetch(req('/inventory/changes',{changes,mutationId:id}));return {status:r.status,data:await r.json()};}
const sold=(id='WEEKLY1234567',price='100',date='2026-01-01T12:00:00.000 PST')=>({id,title:'1999 Pokemon Base Set 1st Edition Venusaur #15 PSA 9',purchasePrice:price,soldDate:date,auctionType:'WEEKLY',gradingService:'PSA',grade:9,category:'Pokémon (English)',isComplete:true,paymentStatus:'Paid',purchasedQuantity:0});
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
});

test('catalogue print evidence admits matching paid Shadowless sales and rejects contradictory language',async()=>{
 const spec=await identity({id:'mewtwo',kind:'psa',grade:'PSA 10'});
 const row={...sold(),title:'1999 Pokemon Base Set Shadowless 1st Edition Holo Mewtwo #10 PSA 10 GEM MINT',grade:10,category:'Pokémon'};
 assert.equal(normalize(row,spec).status,'included');
 assert.equal(normalize({...row,title:row.title.replace('Shadowless ','')},spec).status,'review');
 assert.equal(normalize({...row,category:'Japanese'},spec).status,'excluded');
 assert.equal(normalize({...row,paymentStatus:'Unpaid'},spec).status,'review');
});
