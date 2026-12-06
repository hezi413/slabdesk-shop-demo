"use strict";
const BASE="http://127.0.0.1:8765/api/market/browser";
let running=false;
async function call(path,body,token){
  const r=await fetch(BASE+path,{method:"POST",headers:{"Content-Type":"application/json","X-SlabPilot-Bridge":token},body:JSON.stringify(body),signal:AbortSignal.timeout(12000)});
  const data=await r.json();if(!r.ok)throw Error(data.message||"Local bridge unavailable");return data;
}
async function oneTask(){
  if(running)return;
  running=true;let task,tab,config,completed=false,owned=false;
  try{
    config=await chrome.storage.local.get(['enabled','token','inflight']);
    if(!config.enabled||!config.token)return;
    // An interrupted browser job is never replayed automatically.
    if(config.inflight){await chrome.storage.local.set({enabled:false,status:'上次任务中断，请先人工检查',inflight:null});return}
    ({task}=await call('/claim',{},config.token));if(!task)return;
    const url=new URL(task.url);
    if(url.origin!=='https://www.ebay.com'||url.pathname!=='/sch/i.html'||url.searchParams.get('LH_Sold')!=='1')throw Error('Unexpected search URL');
    await chrome.storage.local.set({inflight:task.job,status:'正在读取一页成交记录'});
    // Reuse an exact, already-open search when its URL is available under existing permissions.
    // This avoids another eBay request; never close a tab opened by the owner.
    const openTabs=await chrome.tabs.query({});
    tab=openTabs.find(t=>t.url===task.url&&t.status==='complete');
    if(!tab)for(const candidate of openTabs){
      if(candidate.status!=='complete')continue;
      try{if((await chrome.tabs.sendMessage(candidate.id,{type:'match-sold-page',url:task.url}))?.matched){tab=candidate;break}}catch{}
    }
    if(!tab){tab=await chrome.tabs.create({url:task.url,active:false});owned=true}
    if(owned)await new Promise((resolve,reject)=>{
      const timeout=setTimeout(()=>{chrome.tabs.onUpdated.removeListener(listener);reject(Error('页面加载超时，已停止'))},45000);
      function listener(id,change){if(id===tab.id&&change.status==='complete'){clearTimeout(timeout);chrome.tabs.onUpdated.removeListener(listener);resolve()}}
      chrome.tabs.onUpdated.addListener(listener);
      chrome.tabs.get(tab.id).then(t=>{if(t.status==='complete'){clearTimeout(timeout);chrome.tabs.onUpdated.removeListener(listener);resolve()}}).catch(reject);
    });
    let result;
    try{result=await chrome.tabs.sendMessage(tab.id,{type:'read-sold-page'})||{error:'页面读取失败'}}
    catch{result={error:'页面离开授权成交搜索范围（可能跳转登录或验证）；已停止'}}
    await call('/finish',{job:task.job,...result},config.token);
    if(result.error)await chrome.storage.local.set({enabled:false,status:result.error});
    else {completed=true;await chrome.storage.local.set({status:'已读取 '+result.items.length+' 条；展示价和议价金额需核实'})}
    await chrome.storage.local.remove('inflight');
  }catch(error){
    await chrome.storage.local.set({enabled:false,status:error.message});
    if(task&&config){try{await call('/finish',{job:task.job,error:error.message},config.token);await chrome.storage.local.remove('inflight')}catch{}}
  }finally{
    // Keep an interrupted/challenged page open for the owner to inspect; never reload it.
    if(tab?.id&&owned&&completed)await chrome.tabs.remove(tab.id).catch(()=>{});
    running=false;
  }
}
chrome.runtime.onInstalled.addListener(()=>chrome.alarms.create('queue',{periodInMinutes:5}));
chrome.runtime.onStartup.addListener(()=>chrome.alarms.create('queue',{periodInMinutes:5}));
chrome.alarms.onAlarm.addListener(a=>{if(a.name==='queue')oneTask()});
chrome.runtime.onMessage.addListener((message,sender,reply)=>{
  if(message?.type==='check'){oneTask().then(()=>reply({ok:true}));return true}
});
