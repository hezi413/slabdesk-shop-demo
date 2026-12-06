const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
(async()=>{
 const {DatabaseSync}=require('node:sqlite'),{Shop}=await import('../android/recognition/shop.mjs');
 const db=new DatabaseSync(':memory:');
 const ctx={storage:{sql:{exec(sql,...args){const stmt=db.prepare(sql);return stmt.columns().length?stmt.all(...args):((stmt.run(...args)),[])}},transactionSync:f=>f(),setAlarm:async()=>{},deleteAlarm:async()=>{}},blockConcurrencyWhile:f=>f()};
 const shop=new Shop(ctx,{});let offline=false;
 const item=id=>({id,name:'Venusaur',no:'15/102',edition:'Base Set 1st Edition Holo English',kind:'psa',grade:'PSA 9',price:100,history:[],loc:'A1'});
 function device(items,storage=new Map()){
  const context={crypto:globalThis.crypto,URL,AbortSignal,Date,language:'en',key:'inventory',page:'home',state:{items,events:[]},location:{protocol:'https:',hostname:'slabpilot.invalid'},
   localStorage:{getItem:k=>storage.get(k)||null,setItem:(k,v)=>storage.set(k,v)},sessionStorage:{getItem:()=>JSON.stringify({host:'https://shop.test',token:'test-token'})},scannerConfig:()=>({host:'https://shop.test',token:'test-token'}),
   document:{hidden:false,addEventListener(){}},setInterval(){},setTimeout(){},clearTimeout(){},render(){},
   fetch:async(url,opts)=>{if(offline)throw Error('offline');return shop.fetch(new Request(url,opts))}};
  vm.createContext(context);vm.runInContext(fs.readFileSync('dist/cloud-sync.js','utf8'),context);return {context,api:vm.runInContext('ShopSync',context),storage};
 }
 const a=device([item('a')]),b=device([item('b')]);await a.api.tick();await b.api.tick();await a.api.tick();
 assert.deepEqual(a.context.state.items.map(i=>i.id).sort(),['a','b']);assert.equal(shop.inventory().items.length,2);
 a.context.state.items.find(i=>i.id==='a').price=200;await a.api.tick();await b.api.tick();assert.equal(b.context.state.items.find(i=>i.id==='a').price,200);
 a.context.state.items.find(i=>i.id==='a').price=250;await a.api.tick();b.context.state.items.find(i=>i.id==='a').price=300;await b.api.tick();
 assert.match(b.api.banner(),/冲突/);assert.equal(b.context.state.items.find(i=>i.id==='a').price,300);assert.equal(shop.inventory().items.find(i=>i.id==='a').price,250);
 offline=true;const before=JSON.stringify(a.context.state.items);await a.api.tick();assert.equal(JSON.stringify(a.context.state.items),before);offline=false;
 a.context.state.items=a.context.state.items.filter(i=>i.id!=='b');await a.api.tick();assert.deepEqual(shop.inventory().items.map(i=>i.id),['a']);
 const stale=device([item('b')]);await stale.api.tick();assert.equal(stale.context.state.items.some(i=>i.id==='b'),false);
 assert.ok(stale.storage.has('slabpilot-before-cloud-backup'));
 console.log('Shared inventory: two-device entry, price propagation, conflicts, offline preservation, deletion tombstones and first-connection backup passed.');
})().catch(e=>{console.error(e);process.exitCode=1});
