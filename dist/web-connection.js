"use strict";
const dual=(en,hk)=>language==="en"?en:hk;
const webScanKey="slabpilot-web-scan-token";

function scannerConfig(){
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
    try{sessionStorage.setItem(webScanKey,token)}catch{return error(dual("Enable browser storage to scan.","請允許瀏覽器儲存資料以使用掃描功能。"))}
    closeModal();if(upload)startPhotoUpload(destination);else startRealScan(destination);
  };
}

function realCard(card){return card?.source==="scan"||card?.source==="psa"}
function entryKey(card){
  if(card.kind==="raw")return card.uid;
  return card.kind==="cgc"?"cgc-"+card.cert:card.cert;
}
function identityText(card){
  return card.kind==="raw"?dual("Raw","裸卡")+" · "+card.condition:[card.grade,card.designation].filter(Boolean).join(" · ");
}
function readScannedEntry(row){
  if(typeof row.name!=="string"||typeof row.grade!=="string")return;
  if(row.kind==="raw"){
    if(!/^raw-[a-z0-9-]+$/.test(row.uid))return;
  }else if(!["psa","cgc"].includes(row.kind)||!/^\d{1,20}$/.test(row.cert))return;
  return {...row,reference:null};
}
