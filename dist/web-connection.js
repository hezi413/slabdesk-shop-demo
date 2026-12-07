"use strict";
const dual=(en,hk)=>language==="en"?en:hk;
const webScanKey="slabpilot-web-scan-token";

function scannerConfig(){
  const shop=ShopSync.connection();
  if(shop.host==="https://slabpilot-store.slabpilot-hk-hezi413.workers.dev")return shop;
  let token="";
  try{token=sessionStorage.getItem(webScanKey)||""}catch{}
  if(!/^[!-~]+$/.test(token))token="";
  const local=location.protocol==="http:"&&["127.0.0.1","localhost"].includes(location.hostname)&&location.port!=="8000";
  return {host:local?location.origin+"/recognition":"https://slabpilot-recognition.slabpilot-hk-hezi413.workers.dev",token};
}

function scannerSettings(destination="intake",upload=false){
  const saved=scannerConfig().token;
  modal(dual("Recognition service","辨識服務"),
    '<form id="web-scan-settings"><label for="scan-token">'+dual("Shop access token","店舖連線碼")+'</label>'+
    '<input required id="scan-token" class="field" type="password" autocomplete="off" value="'+esc(saved)+'">'+
    '<p class="smallnote">'+dual("Use the same shop code as on Android. It stays in this browser tab.","請使用 Android 版的店舖連線碼。連線碼只儲存在此瀏覽器分頁。")+'</p>'+
    '<button id="scan-connect" class="btn primary">'+(upload?dual("Connect and choose photo","連線並選擇圖片"):dual("Connect and open camera","連線並開啟相機"))+'</button></form>',"scanSetup");
  $("#web-scan-settings").onsubmit=e=>{
    e.preventDefault();
    const token=$("#scan-token").value.trim();
    if(!/^[!-~]+$/.test(token))return error(dual("Enter the single-line shop access token.","請填寫單行的店舖連線碼。"));
    try{if(scannerConfig().host==="https://slabpilot-store.slabpilot-hk-hezi413.workers.dev"){sessionStorage.setItem("slabpilot-cloud-link",JSON.stringify({host:scannerConfig().host,token}));ShopSync.changed()}else sessionStorage.setItem(webScanKey,token)}catch{return error(dual("Enable browser storage to scan.","請允許瀏覽器儲存資料以使用掃描功能。"))}
    closeModal();if(upload)startPhotoUpload(destination);else startRealScan(destination);
  };
}
