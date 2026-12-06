function scanFailure(status, code){
  const byCode={
    model_access:dual("The shop's model credentials need attention. Contact the shop administrator.","模型服務授權有問題，請通知店舖管理員。"),
    model_balance:dual("The recognition account has insufficient balance. Contact the shop administrator.","辨識服務帳戶餘額不足，請通知店舖管理員。"),
    model_output:dual("The model returned an incomplete result. Retry this photo.","模型未傳回完整資料，可用原相重試。"),
    model_timeout:dual("The model took too long to respond. Retry this photo.","模型回應逾時，可用原相重試。"),
    configuration:dual("The shop recognition service needs configuration.","店舖辨識服務尚待設定。")
  };
  const byStatus={
    400:dual("The service could not read this photo. Retake it.","服務未能讀取此相片，請重拍。"),
    401:dual("Check the shop access token in Service settings.","請在「辨識服務設定」核對店舖連線碼。"),
    403:dual("Recognition access was denied for this request.","這次辨識請求被拒絕。"),
    413:dual("The photo exceeds the upload limit. Retake it.","相片超出上載限制，請重拍。"),
    415:dual("The photo format was not accepted. Retake it.","相片格式未獲支援，請重拍。"),
    422:dual("Retake one raw, PSA or CGC card with a clear front.","請重拍一張裸卡、PSA 或 CGC 卡，拍清卡面及盒標。"),
    429:dual("The service is busy. Wait a moment and retry this photo.","辨識服務繁忙，請稍候再用原相重試。"),
    504:dual("Recognition timed out. Retry this photo.","辨識逾時，可用原相重試。")
  };
  return (byCode[code]||byStatus[status]||dual("The recognition service could not complete this request.","辨識服務暫時未能完成請求。"))+" ("+status+")";
}
function cameraPreview(){
  return '<div class="scan-view"><video id="psa-video" muted playsinline autoplay disablepictureinpicture></video><div class="scan-warm"><i aria-hidden="true"></i><span role="status">'+dual("Opening camera…","正在開啟相機…")+'</span></div></div>';
}
function startPhotoUpload(destination="intake"){
  const config=scannerConfig();
  if(!config.host||!config.token)return scannerSettings(destination,true);
  stopCamera();
  modal(dual("Upload card photo","上傳卡牌圖片"),
    '<p class="sub">'+dual("Choose one card front. For PSA or CGC, include the grading label.","請選擇一張卡面相片。PSA 或 CGC 卡請拍齊盒標。")+'</p>'+
    '<input type="file" hidden id="scan-file" accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp">'+
    '<div class="scan-view" hidden></div><p id="scan-status" role="status">JPG · PNG · WebP</p>'+
    '<button type="button" id="scan-capture" class="btn primary fullwidth">'+dual("Choose photo","選擇圖片")+'</button>',"photoUpload");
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
    try{
      const image=new Image();
      image.src=await new Promise((resolve,reject)=>{
        const reader=new FileReader();
        reader.onload=()=>resolve(reader.result);reader.onerror=()=>reject(reader.error);
        reader.readAsDataURL(file);
      });
      if(session!==cameraSession)return;
      await image.decode();
      if(session!==cameraSession)return;
      const canvas=cardCanvas(image,image.naturalWidth,image.naturalHeight);
      if(!canvas)throw Error();
      $(".scan-view").hidden=false;
      await recognizeCardImage(canvas,destination,session,config,true);
    }catch{
      if(session===cameraSession){choose.disabled=false;status.textContent=dual("Could not open this image. Choose another photo.","未能開啟圖片，請另選一張。")}
    }
  };
}

async function startRealScan(destination="intake"){
  const config=scannerConfig();if(!config.host||!config.token)return scannerSettings(destination);
  stopCamera();
  modal(dual("Scan a card","掃描卡牌"),cameraPreview()+'<p id="scan-status" role="status">'+dual("Frame one card. For PSA or CGC, include the label.","請拍一張卡的正面。PSA 或 CGC 卡請拍齊盒標。")+'</p><button disabled id="scan-capture" class="btn primary fullwidth">'+dual("Capture and identify","拍攝並辨識")+'</button>',"psaCamera");
  const session={controller:new AbortController()};cameraSession=session;
  const video=$("#psa-video"),capture=$("#scan-capture"),status=$("#scan-status");
  try{
    const stream=await navigator.mediaDevices.getUserMedia({audio:false,video:{facingMode:{ideal:"environment"},width:{ideal:1920},height:{ideal:1440}}});
    if(cameraSession!==session){stream.getTracks().forEach(t=>t.stop());return}
    session.stream=stream;video.srcObject=stream;await video.play();
    if(video.readyState<2)await new Promise(resolve=>video.addEventListener("loadeddata",resolve,{once:true}));
    if(session!==cameraSession)return;
    $(".scan-view").classList.add("ready");capture.disabled=false;
  }catch{
    if(cameraSession===session){
      $(".scan-warm span").textContent=dual("Camera unavailable","無法開啟相機");
      status.textContent=dual("Enable camera access, then reopen the scanner.","請允許使用相機，再重新開啟掃描。");
      stopCamera();
    }
    return;
  }
  capture.onclick=async()=>{
    if(capture.disabled||session!==cameraSession)return;
    const canvas=cardCanvas(video,video.videoWidth,video.videoHeight);
    if(!canvas){status.textContent=dual("Camera frame unavailable. Try again.","未能讀取相機畫面，請再試。");return}
    recognizeCardImage(canvas,destination,session,config);
  };
}
function cardCanvas(source,width,height){
  if(!width||!height)return null;
  const canvas=document.createElement("canvas"),scale=Math.min(1,1920/Math.max(width,height));
  canvas.width=Math.max(1,Math.round(width*scale));canvas.height=Math.max(1,Math.round(height*scale));
  const ctx=canvas.getContext("2d");
  ctx.fillStyle="#fff";ctx.fillRect(0,0,canvas.width,canvas.height);
  ctx.drawImage(source,0,0,canvas.width,canvas.height);
  return canvas;
}
async function recognizeCardImage(canvas,destination,session,config,uploaded=false){
  const capture=$("#scan-capture"),status=$("#scan-status");
  const restart=()=>uploaded?startPhotoUpload(destination):startRealScan(destination);
  capture.disabled=false;capture.textContent=uploaded?dual("Choose another photo","另選圖片"):dual("Retake","重拍");capture.onclick=restart;
  status.textContent=dual("Identifying card…","正在辨識卡牌…");
  const retry=document.createElement("button");
  retry.type="button";retry.id="scan-retry";retry.className="btn primary fullwidth";retry.hidden=true;
  retry.textContent=dual("Retry this photo","用原相重試");capture.after(retry);
  try{
    const photo=canvas.toDataURL("image/jpeg",.80);
    const small=document.createElement("canvas"),ratio=140/Math.max(canvas.width,canvas.height);
    small.width=Math.max(1,Math.round(canvas.width*ratio));small.height=Math.max(1,Math.round(canvas.height*ratio));
    small.getContext("2d").drawImage(canvas,0,0,small.width,small.height);
    const thumb=small.toDataURL("image/jpeg",.65);
    const still=document.createElement("img");still.src=photo;still.alt=dual("Captured card","已拍攝的卡牌");still.className="scan-still";
    const view=$(".scan-view");view.replaceChildren(still);view.classList.add("ready");
    session.stream?.getTracks().forEach(track=>track.stop());
    await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
    if(session!==cameraSession)return;
    let barcode="";try{barcode=parsePsaCode(new ZXingBrowser.BrowserMultiFormatReader().decodeFromCanvas(canvas).getText())}catch{}
    const jpeg=await new Promise(resolve=>canvas.toBlob(resolve,"image/jpeg",.80));
    if(!jpeg)throw Error();
    const url=config.host+"/v1/cards/recognize";
    async function identify(){
      if(session!==cameraSession||retry.disabled)return;
      retry.disabled=true;retry.hidden=true;
      status.textContent=dual("Identifying card…","正在辨識卡牌…");
      const controller=new AbortController();session.controller=controller;
      const timeout=setTimeout(()=>controller.abort(),75000);
      let retryable=true;
      try{
        const res=await fetch(url,{method:"POST",redirect:"error",credentials:"omit",signal:controller.signal,headers:{"Content-Type":"image/jpeg",Authorization:"Bearer "+config.token},body:jpeg});
        if(session!==cameraSession)return;
        const result=await res.json().catch(()=>null);
        if(!res.ok){
          retryable=!([400,401,413,415,422].includes(res.status)||["model_access","model_balance","configuration"].includes(result?.error));
          status.textContent=uploaded&&res.status===422
            ?dual("Choose a clearer photo of the card name and number. For PSA or CGC, include the grading label.","請另選一張能看清卡名及卡號的圖片。PSA 或 CGC 卡請拍齊盒標。")+" (422)"
            :scanFailure(res.status,result?.error);return;
        }
        if(!["raw","psa","cgc"].includes(result?.kind)){
          status.textContent=scanFailure(502,"model_output");return;
        }
        if(session!==cameraSession)return;
        const langs=await loadCardLanguages();
        if(session!==cameraSession)return;
        stopCamera();confirmRealCard(result,barcode,photo,destination,thumb,restart,uploaded,langs);
      }catch{
        if(session!==cameraSession)return;
        status.textContent=controller.signal.aborted?scanFailure(504,""):
          dual("Could not reach the recognition service. Retry this photo.","未能連上辨識服務，可用原相重試。");
      }finally{
        clearTimeout(timeout);retry.disabled=false;
        if(session===cameraSession)retry.hidden=!retryable;
      }
    }
    retry.onclick=identify;await identify();
  }catch{
    if(session!==cameraSession)return;
    status.textContent=dual("Could not prepare this photo. Try another image.","未能處理相片，請換一張再試。");
  }
}
function confirmRealCard(result,barcode,photo,destination,thumb,restart,uploaded,langs){
  const detected=langs.one(result.language)||langs.one(result.edition);
  const stock=destination==="stock";
  const modelCert=String(result.cert||"");
  const kind=result.kind,raw=kind==="raw",company=kind.toUpperCase();
  const mismatch=!raw&&barcode&&modelCert&&barcode!==modelCert;
  const fields=[["name","Card name","卡名",result.name],["cardNumber","Card number","卡牌編號",result.cardNumber],["edition","Set and variant","系列及版本",detected?langs.strip(result.edition):result.edition]];
  if(!raw)fields.unshift(["cert",company+" certificate",company+" 證書號",modelCert||barcode],["grade",company+" grade",company+" 評級",String(result.grade||"").replace(/^(PSA|CGC)\s*/i,"")]);
  const extra=raw?'<label>'+dual("Condition","店員評估卡況")+'<select required class="field" id="raw-condition"><option value="">'+dual("Select condition","請選擇卡況")+'</option>'+[["NM","Near mint","近全新"],["LP","Lightly played","輕微使用"],["MP","Moderately played","中度使用"],["HP","Heavily played","明顯磨損"],["DMG","Damaged","損壞"]].map(([v,en,hk])=>'<option value="'+v+'">'+v+' · '+dual(en,hk)+'</option>').join("")+'</select></label>':kind==="cgc"?'<label>'+dual("Label designation (if printed)","盒標等級標記（如有）")+'<input id="designation" class="field" maxlength="50" value="'+esc(result.designation||"")+'"></label>':"";
  const controls=fields.map(([key,en,hk,value])=>'<label>'+dual(en,hk)+'<input class="field" required maxlength="180" id="draft-'+key+'" value="'+esc(String(value||""))+'"></label>').join("");
  const inventoryFields=stock?'<label>'+dual("Display slot","櫃位")+'<input required maxlength="24" class="field" id="draft-slot"></label><label>'+dual("Shop price (HK$)","店舖售價（港元）")+'<input required type="number" min="0.01" max="99999999" step="0.01" class="field" id="draft-price"></label>':"";
  const conflict=mismatch?'<p class="err">'+dual("Barcode and printed cert differ. Verify both against the photo.","條碼與標籤辨識結果不同，請核對照片。")+' '+esc(barcode)+' / '+esc(modelCert)+'</p>':"";
  modal((raw?dual("Confirm raw card","確認裸卡資料"):dual("Confirm "+company+" slab","確認 "+company+" 鑑定卡")),'<details><summary>'+dual("View photo","查看原相")+'</summary><img style="width:100%" src="'+photo+'"></details>'+conflict+'<form id="scan-draft">'+controls+cardLanguageSelect(langs,detected)+extra+inventoryFields+'<div class="actions"><button type="button" class="btn" id="retake">'+(uploaded?dual("Choose another photo","另選圖片"):dual("Retake","重拍"))+'</button><button class="btn primary">'+(stock?dual("Confirm inventory entry","確認入庫"):uploaded?dual("Add and choose next","加入並選下一張"):dual("Add and scan next","確認加入，掃下一張"))+'</button></div></form>',"scanDraft");
  $("#retake").onclick=restart;
  $("#scan-draft").onsubmit=e=>{
    e.preventDefault();
    const card={source:"scan",kind,reference:null,cert:""};
    for(const [key] of fields){card[key]=$("#draft-"+key).value.trim();if(!card[key])return error(dual("Complete all fields.","請填妥所有欄位。"))}
    const picked=$("#scan-draft").elements.card_language.value;
    card.edition=[langs.strip(card.edition),picked].filter(Boolean).join(" · ");
    if(raw){
      card.condition=$("#raw-condition").value;
      if(!card.condition)return error(dual("Select condition.","請選擇卡況。"));
      card.uid="raw-"+crypto.randomUUID();card.grade=card.condition;
    }else{
      if(!/^\d{1,20}$/.test(card.cert))return error(dual("Check the certificate digits.","請核對證書號數字。"));
      if(!/^(?:10|[1-9](?:\.5)?)$/.test(card.grade))return error(dual("Enter the printed numerical grade.","請填寫盒標上的數字評級。"));
      card.designation=kind==="cgc"?$("#designation").value.trim():"";
      card.grade=company+" "+card.grade;
    }
    if(stock){
      if(state.items.some(c=>entryKey(c)===entryKey(card)))return error(dual("This certificate is already in inventory.","這張證書已在庫存中。"));
      const loc=$("#draft-slot").value.trim(),price=$("#draft-price").valueAsNumber;
      if(!loc||!Number.isFinite(price)||price<=0||price>99999999)return error(dual("Check the slot and shop price.","請核對櫃位及售價。"));
      const entry={...card,id:raw?card.uid:kind+"-"+card.cert,no:card.cardNumber,thumb,loc,price,shown:price,markup:10,mode:"电子",status:"已同步",pending:false,history:[]};
      const next={...state,items:[...state.items,entry],events:[{t:Date.now(),msg:card.name+" · 扫码入库，柜位 "+loc+"，售价 "+money(price)},...state.events].slice(0,100)};
      try{localStorage.setItem(key,JSON.stringify(next))}catch{return error(dual("Storage is full. The card could not be saved.","儲存空間不足，未能儲存此卡。"))}
      state=next;if(typeof ShopSync!=="undefined")ShopSync.changed();if(typeof SlabMarket!=="undefined")SlabMarket.syncStock(true);featured=entry.id;query="";navigate("home");toast("已加入门店库存");return;
    }
    const cards=intakeCards();
    if(cards.some(c=>entryKey(c)===entryKey(card)))return error(dual("This certificate is already on the list.","這張證書已在清單中。"));
    try{saveIntake([...cards,card],true)}catch{return error(dual("Storage is full. Could not add this card.","儲存空間不足，未能加入此卡。"))}
    intakeNotice=dual("Added ","已加入 ")+card.name+(card.cert?" · "+card.cert:"");
    closeModal();render();restart();
  };
}
