"use strict";
const dual=(en,hk)=>language==="en"?en:hk;
const webScanKey="slabpilot-web-scan-token";

function scannerConfig(){
  let token="";
  try{token=sessionStorage.getItem(webScanKey)||""}catch{}
  if(!/^[!-~]+$/.test(token))token="";
  return {host:"https://slabpilot-recognition.slabpilot-hk-hezi413.workers.dev",token};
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

function startPhotoUpload(destination="intake"){
  const config=scannerConfig();
  if(!config.token)return scannerSettings(destination,true);
  stopCamera();
  modal(dual("Upload card photo","上傳卡牌圖片"),
    '<p class="sub">'+dual("Choose one card front. For PSA or CGC, include the grading label.","請選擇一張卡面相片。PSA 或 CGC 卡請拍齊盒標。")+'</p>'+
    '<input type="file" hidden id="scan-file" accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp">'+
    '<div class="scan-view" hidden></div><p id="scan-status" role="status">JPG · PNG · WebP</p>'+
    '<button type="button" id="scan-capture" class="btn primary fullwidth">'+dual("Choose photo","選擇圖片")+'</button>',"psaCamera");
  const session={};cameraSession=session;
  const fileInput=$("#scan-file"),choose=$("#scan-capture"),status=$("#scan-status");
  choose.onclick=()=>fileInput.click();
  fileInput.onchange=async()=>{
    const file=fileInput.files[0];fileInput.value="";
    if(!file||session!==cameraSession)return;
    if(!(file.type?/^image\/(jpeg|png|webp)$/i.test(file.type):/\.(jpe?g|png|webp)$/i.test(file.name))){
      status.textContent=dual("Choose a JPG, PNG or WebP file.","請選擇 JPG、PNG 或 WebP 圖片。");return;
    }
    if(file.size>20*1024*1024){
      status.textContent=dual("Choose a photo under 20 MB.","請選擇 20 MB 以內的圖片。");return;
    }
    choose.disabled=true;status.textContent=dual("Opening photo…","正在開啟圖片…");
    const url=URL.createObjectURL(file);
    try{
      const image=new Image();image.src=url;await image.decode();
      if(session!==cameraSession)return;
      const canvas=cardCanvas(image,image.naturalWidth,image.naturalHeight);
      if(!canvas)throw Error();
      $(".scan-view").hidden=false;
      await recognizeCardImage(canvas,destination,session,config,true);
    }catch{
      if(session===cameraSession){choose.disabled=false;status.textContent=dual("Could not open this image. Choose another photo.","未能開啟圖片，請另選一張。")}
    }finally{URL.revokeObjectURL(url)}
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
