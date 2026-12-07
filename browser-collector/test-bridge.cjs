const fs=require('node:fs');
const vm=require('node:vm');
const assert=require('node:assert/strict');

async function run({reuse=false,challenge=false,oldReader=false}){
  let check,alarm,created=0,closed=0,finished=0,reads=0;
  const saved={enabled:true,token:'local-test-only'};
  const url='https://www.ebay.com/sch/i.html?LH_Sold=1';
  const context={URL,AbortSignal,setTimeout,clearTimeout,chrome:{
    storage:{local:{get:async()=>({...saved}),set:async x=>Object.assign(saved,x),remove:async key=>delete saved[key]}},
    tabs:{query:async()=>[{id:1,status:'complete'},{id:2,status:'complete'}],
      create:async()=>{created++;return{id:3}},get:async()=>({status:'complete'}),
      onUpdated:{addListener(){},removeListener(){}},
      sendMessage:async(id,message)=>{
        if(message.type==='match-sold-page')return{matched:reuse&&id===2&&message.url===url,reader:oldReader?'0.3.2':require('./manifest.json').version};
        reads++;assert.equal(id,reuse&&!oldReader?2:3);
        return challenge?{error:'captcha'}:{items:[{item_id:'123456789012'}]};
      },remove:async()=>{closed++}},
    alarms:{create(name,options){alarm=options},onAlarm:{addListener(){}}},
    runtime:{onInstalled:{addListener(f){f()}},onStartup:{addListener(){}},onMessage:{addListener(f){check=f}}}
  },fetch:async path=>({ok:true,json:async()=>{
    if(path.endsWith('/claim'))return{task:{job:7,url}};
    finished++;return{};
  }})};
  vm.runInNewContext(fs.readFileSync(__dirname+'/background.js','utf8'),context);
  await new Promise(resolve=>check({type:'check'},{},resolve));
  assert.equal(alarm.periodInMinutes,5);
  assert.equal(created,reuse&&!oldReader?0:1);
  assert.equal(closed,created&&!challenge?1:0);
  assert.equal(reads,1);assert.equal(finished,1);
  assert.equal(saved.enabled,!challenge);
  assert.equal(saved.inflight,undefined);
}
(async()=>{
  for(const reuse of [false,true])for(const challenge of [false,true])await run({reuse,challenge});
  await run({reuse:true,oldReader:true});
  console.log('Bridge: exact-page reuse without extra requests, owner-tab preservation, timer, and challenge pause passed.');
})().catch(e=>{console.error(e);process.exitCode=1});
