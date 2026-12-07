"use strict";
// Per-card optimistic updates: never upload an entire replacement inventory.
const ShopSync=(()=>{
 const personal='https://slabpilot-store.slabpilot-hk-hezi413.workers.dev';
 const DEFAULT=[personal,'https://slabdesk-shop-demo.docileplume8.chatgpt.site'].includes(location.origin)?personal:'https://slabpilot-sync.shawn-0318.workers.dev';
 const storageKey='slabpilot-cloud-sync-v1';
 let base={versions:{},fingerprints:{}},busy=false,timer,notice='',conflict=null,lastConfig='',connected=false,localLinked=false;
 const h=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const signature=item=>JSON.stringify(item);
 function localDesktop(){return location.protocol==='http:'&&['127.0.0.1','localhost'].includes(location.hostname)&&location.port==='8765';}
 function config(){
  let saved={};try{saved=JSON.parse(sessionStorage.getItem('slabpilot-cloud-link')||localStorage.getItem('slabpilot-cloud-link')||'{}')}catch{}
  return {host:saved.host||DEFAULT,token:saved.token||''};
 }
 async function call(path,body){
  const c=config();if(!c.token&&!localLinked)throw Error('请先填写店舖連線碼，以同步库存及行情');
  const res=await fetch(localLinked?'/api/shop'+path:c.host+'/v1/shop'+path,{method:body?'POST':'GET',headers:{...(localLinked?{}:{Authorization:'Bearer '+c.token}),...(body?{'Content-Type':'application/json'}:{})},body:body?JSON.stringify(body):undefined,credentials:'omit',redirect:'error',signal:AbortSignal.timeout(20000)});
  let data;try{data=await res.json()}catch{throw Error('云端同步服务尚未部署或暂不可用')}
  if(!res.ok){const e=Error(data.message||data.error||'云端请求失败');e.status=res.status;e.data=data;throw e;}return data;
 }
 async function priceCacheKey(){
  const cfg=config();
  const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(cfg.host+'|'+cfg.token));
  return 'slabpilot-ebay-counter-'+Array.from(new Uint8Array(hash),n=>n.toString(16).padStart(2,'0')).join('');
 }
 function persist(){localStorage.setItem(storageKey,JSON.stringify({host:config().host,...base}));}
 function write(items){state={...state,items};localStorage.setItem(key,JSON.stringify(state));render();}
 function load(){try{const saved=JSON.parse(localStorage.getItem(storageKey));base=saved?.host===config().host?saved:{versions:{},fingerprints:{}}}catch{base={versions:{},fingerprints:{}}}}
 function changes(){
  const map=new Map(state.items.map(i=>[i.id,i])),out=[];
  for(const item of state.items)if(base.fingerprints[item.id]!==signature(item))out.push({id:item.id,item,baseVersion:base.versions[item.id]||0});
  for(const id of Object.keys(base.fingerprints))if(!map.has(id))out.push({id,deleted:true,baseVersion:base.versions[id]||0});
  return out;
 }
 async function tick(){
  if(busy||conflict)return;busy=true;
  try{
   if(localDesktop()&&!localLinked){try{const r=await fetch('/api/market/cloud-status');localLinked=(await r.json()).configured===true}catch{}}
   if(!config().token&&!localLinked){notice='尚未连接共享库存';return;}
   const cfg=config();if(lastConfig!==cfg.host+'|'+cfg.token){lastConfig=cfg.host+'|'+cfg.token;load();connected=false;}
   const local=changes(),remote=await call('/inventory'),remoteMap=new Map(remote.items.map(i=>[i.id,i]));
   if(!Object.keys(base.fingerprints).length&&!Object.keys(base.versions).length){
    // On first connection retain a local backup, and merge only IDs absent from cloud.
    localStorage.setItem('slabpilot-before-cloud-backup',JSON.stringify(state));
    const additions=state.items.filter(i=>!Object.hasOwn(remote.versions,i.id)&&(cfg.host!==personal||location.hostname==="slabpilot.invalid"||["scan","psa"].includes(i.source)));
    base={versions:remote.versions,fingerprints:Object.fromEntries(remote.items.map(i=>[i.id,signature(i)]))};
    write([...remote.items,...additions]);
   }else{
    const dirty=new Map(local.map(c=>[c.id,c]));
    for(const c of local){if(c.deleted&&!remoteMap.has(c.id)&&remote.versions[c.id]){base.versions[c.id]=remote.versions[c.id];delete base.fingerprints[c.id];dirty.delete(c.id);continue;}if((remote.versions[c.id]||0)!==(base.versions[c.id]||0)&&signature(remoteMap.get(c.id))!==signature(c.item)){
     conflict={change:c,remote:remoteMap.get(c.id)||null,version:remote.versions[c.id]||0};notice='同一张卡被另一设备修改；本机改动已保留，请处理同步冲突';return;
    }}
    const merged=remote.items.map(i=>dirty.has(i.id)?dirty.get(i.id).item:i).filter(Boolean);
    for(const c of local)if(!c.deleted&&!remoteMap.has(c.id))merged.push(c.item);
    for(const item of remote.items)if(!dirty.has(item.id)||signature(item)===signature(dirty.get(item.id).item)){base.fingerprints[item.id]=signature(item);base.versions[item.id]=remote.versions[item.id];}
    for(const id of Object.keys(base.fingerprints))if(!remoteMap.has(id)&&!dirty.has(id)){delete base.fingerprints[id];base.versions[id]=remote.versions[id]||0;}
    if(signature(state.items)!==signature(merged))write(merged);
   }
   persist();
   const pending=changes();
   for(let n=0;n<pending.length;n+=8){const batch=pending.slice(n,n+8),mutationId=crypto.randomUUID();const result=await call('/inventory/changes',{changes:batch,mutationId});
    for(const c of batch){base.versions[c.id]=result.versions[c.id];if(c.deleted)delete base.fingerprints[c.id];else base.fingerprints[c.id]=signature(c.item);}persist();
   }
   const firstConnection=!connected;
   connected=true;notice='共享库存已同步';
   if((firstConnection||pending.length)&&typeof CustomEvent!=='undefined')window.dispatchEvent(new CustomEvent('slab-inventory-synced'));
   // Link only the computer's local collector; the token is never returned by it.
   if(localDesktop()&&cfg.token){
    await fetch('/api/market/cloud-link',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(cfg),signal:AbortSignal.timeout(5000)}).catch(()=>{});
   }
  }catch(e){connected=false;if(e.status===409){conflict={server:true};notice='库存存在同步冲突；本机改动仍保留'}else notice=(e.status===401?'店舖連線碼无效':e.message)+'；本机库存未删除';}
  finally{busy=false;if(typeof CounterPrices==='undefined'&&['home','market'].includes(page))render();}
 }
 function changed(){clearTimeout(timer);timer=setTimeout(tick,300);}
 function banner(){return '<section class="cloud-status" data-literal><span>'+h(notice||'连接共享库存及行情…')+'</span> <button class="textbtn" data-cloud="settings">连接设置</button>'+(conflict?' <button class="textbtn" data-cloud="resolve">处理冲突</button>':'')+'</section>';}
 async function settings(){let c=config();if(localLinked){try{const r=await fetch('/api/market/cloud-pairing');c=await r.json()}catch{}}modal(dual('Shop connection','店舖連線'),'<form id="cloud-settings" data-literal><p>'+dual('Enter the same shop code you use on Android to sync inventory and look up sales.','輸入 Android 使用的店舖連線碼，即可同步庫存及查詢成交。')+'</p><label>'+dual('HTTPS service URL','HTTPS 服務網址')+'<input required class="field" name="host" type="url" value="'+h(c.host)+'"></label><label>'+dual('Shop access code','店舖連線碼')+'<input required class="field" name="token" type="password" autocomplete="off" value="'+h(c.token)+'"></label><button class="btn primary">'+dual('Connect and sync','連線並同步')+'</button></form>','cloudSettings');
  document.querySelector('#cloud-settings').onsubmit=e=>{e.preventDefault();const f=e.target;try{const url=new URL(f.host.value);if(url.protocol!=='https:'||url.username||url.password||!f.token.value.trim())throw Error('请填写 HTTPS 服务地址与连接码');sessionStorage.setItem('slabpilot-cloud-link',JSON.stringify({host:url.origin,token:f.token.value.trim()}));if(location.hostname==='slabpilot.invalid')localStorage.setItem('slabpilot-cloud-link',JSON.stringify({host:url.origin,token:f.token.value.trim()}));closeModal();changed();}catch(err){error(err.message)}};
 }
 function resolve(){
  if(conflict?.server){conflict=null;changed();return;}
  const c=conflict;if(!c)return;
  modal('库存同步冲突','<div data-literal><p>另一设备已修改 '+h(c.change.item?.name||c.change.id)+'。本机草稿已保留，请选择采用哪一份。</p><p>云端店价：'+h(c.remote?.price??'已售出／删除')+'；本机店价：'+h(c.change.item?.price??'已售出／删除')+'</p><button class="btn" id="cloud-remote">采用云端</button> <button class="btn primary" id="cloud-local">采用本机修改</button></div>','cloudConflict');
  for(const choice of ['remote','local'])document.querySelector('#cloud-'+choice).onclick=()=>{localStorage.setItem('slabpilot-conflict-backup',JSON.stringify(c));base.versions[c.change.id]=c.version;if(c.remote)base.fingerprints[c.change.id]=signature(c.remote);else delete base.fingerprints[c.change.id];if(choice==='remote')write([...state.items.filter(i=>i.id!==c.change.id),...(c.remote?[c.remote]:[])]);persist();conflict=null;closeModal();changed();};
 }
 document.addEventListener('click',e=>{const b=e.target.closest('[data-cloud]');if(b){e.stopPropagation();b.dataset.cloud==='resolve'?resolve():settings();}});
 document.addEventListener('visibilitychange',()=>{if(!document.hidden)changed();});
 setInterval(()=>{if(!document.hidden)tick();},15000);setTimeout(tick,500);
 return {connection:config,changed,banner,settings,priceCacheKey,api:call,configured:()=>localLinked||!!config().token,connected:()=>connected,tick};
})();
