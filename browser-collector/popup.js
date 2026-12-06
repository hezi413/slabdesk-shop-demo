"use strict";
(async()=>{const cfg=await chrome.storage.local.get(['token','enabled','status']);document.querySelector('#token').value=cfg.token||'';document.querySelector('#enabled').checked=cfg.enabled===true;document.querySelector('#status').textContent=cfg.status||'尚未啟用'})();
document.querySelector('#config').onsubmit=async e=>{
  e.preventDefault();const token=document.querySelector('#token').value.trim();const enabled=document.querySelector('#enabled').checked;
  if(enabled&&(await chrome.storage.local.get('inflight')).inflight){document.querySelector('#status').textContent='上次任務中斷，請先檢查本地採集紀錄；重新啟動本地服務後再配對。';return}
  await chrome.storage.local.set({token,enabled,status:enabled?'已啟用，等待本地每日任務':'已暫停'});
  document.querySelector('#status').textContent=enabled?'已啟用，等待本地每日任務':'已暫停';
  if(enabled)chrome.runtime.sendMessage({type:'check'}).catch(()=>{});
};
document.querySelector('#reset').onclick=async()=>{await chrome.storage.local.remove('inflight');await chrome.storage.local.set({enabled:false});document.querySelector('#enabled').checked=false;document.querySelector('#status').textContent='已清除中斷標記。請在本地行情頁檢查紀錄並手動恢復後，再啟用擴展。'};
chrome.storage.onChanged.addListener((changes,area)=>{
  if(area!=='local')return;
  if(changes.status)document.querySelector('#status').textContent=changes.status.newValue||'';
  if(changes.enabled)document.querySelector('#enabled').checked=changes.enabled.newValue===true;
});
