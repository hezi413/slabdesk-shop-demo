function cameraPreview(){
  return '<div class="scan-view"><video id="psa-video" muted playsinline autoplay disablepictureinpicture></video><div class="scan-warm"><i aria-hidden="true"></i><span role="status">'+dual("Opening camera…","正在開啟相機…")+'</span></div></div>';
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
    capture.disabled=true;status.textContent=dual("Identifying card…","正在辨識卡牌…");
    const timeout=setTimeout(()=>session.controller.abort(),55000);
    try{
      const canvas=document.createElement("canvas"),scale=Math.min(1,1920/Math.max(video.videoWidth,video.videoHeight));
      canvas.width=Math.round(video.videoWidth*scale);canvas.height=Math.round(video.videoHeight*scale);
      canvas.getContext("2d").drawImage(video,0,0,canvas.width,canvas.height);

      const photo=canvas.toDataURL("image/jpeg",.68);
      const small=document.createElement("canvas");
      const ratio=140/Math.max(canvas.width,canvas.height);
      small.width=Math.max(1,Math.round(canvas.width*ratio));small.height=Math.max(1,Math.round(canvas.height*ratio));
      small.getContext("2d").drawImage(canvas,0,0,small.width,small.height);
      const thumb=small.toDataURL("image/jpeg",.65);
      const still=document.createElement("img");still.src=photo;still.alt=dual("Captured card","已拍攝的卡牌");
      still.className="scan-still";
      video.replaceWith(still);session.stream.getTracks().forEach(track=>track.stop());
      capture.disabled=false;capture.textContent=dual("Retake","重拍");
      capture.onclick=()=>startRealScan(destination);
      await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
      if(session!==cameraSession)return;
      let barcode="";try{barcode=parsePsaCode(new ZXingBrowser.BrowserMultiFormatReader().decodeFromCanvas(canvas).getText())}catch{}
      const jpeg=await new Promise(resolve=>canvas.toBlob(resolve,"image/jpeg",.90));
      if(!jpeg)throw Error();
      const res=await fetch(config.host+"/v1/cards/recognize",{method:"POST",redirect:"error",credentials:"omit",signal:session.controller.signal,headers:{"Content-Type":"image/jpeg",Authorization:"Bearer "+config.token},body:jpeg});
      if(!res.ok){
        const messages={401:dual("Check the shop access token.","請檢查店舖連線碼。"),422:dual("Retake one raw, PSA or CGC card with a clear front.","請重拍一張裸卡、PSA 或 CGC 卡，拍清卡面及盒標。"),429:dual("Service busy. Try again shortly.","服務繁忙，請稍後再試。")};
        throw Error(messages[res.status]||"");
      }
      const result=await res.json();
      if(session!==cameraSession)return;
      if(!["raw","psa","cgc"].includes(result.kind))throw Error(dual("Unknown card type. Retake.","未能識別卡牌類型，請重拍。"));
      stopCamera();confirmRealCard(result,barcode,photo,destination,thumb);
    }catch(e){
      if(session!==cameraSession)return;
      const expected=e.message&&![ "TypeError","AbortError" ].includes(e.name)&&!e.message.includes("JSON");
      status.textContent=expected?e.message:dual("Recognition failed. Check the connection and retake.","辨識失敗，請檢查連線後重拍。");
      capture.disabled=false;capture.textContent=dual("Retake","重拍");capture.onclick=()=>startRealScan(destination);
    }finally{clearTimeout(timeout)}
  };
}
function confirmRealCard(result,barcode,photo,destination,thumb){
  const stock=destination==="stock";
  const modelCert=String(result.cert||"");
  const kind=result.kind,raw=kind==="raw",company=kind.toUpperCase();
  const mismatch=!raw&&barcode&&modelCert&&barcode!==modelCert;
  const fields=[["name","Card name","卡名",result.name],["cardNumber","Card number","卡牌編號",result.cardNumber],["edition","Set, variant and language","系列、版本及語言",result.edition]];
  if(!raw)fields.unshift(["cert",company+" certificate",company+" 證書號",modelCert||barcode],["grade",company+" grade",company+" 評級",String(result.grade||"").replace(/^(PSA|CGC)\s*/i,"")]);
  const extra=raw?'<label>'+dual("Condition","店員評估卡況")+'<select required class="field" id="raw-condition"><option value="">'+dual("Select condition","請選擇卡況")+'</option>'+[["NM","Near mint","近全新"],["LP","Lightly played","輕微使用"],["MP","Moderately played","中度使用"],["HP","Heavily played","明顯磨損"],["DMG","Damaged","損壞"]].map(([v,en,hk])=>'<option value="'+v+'">'+v+' · '+dual(en,hk)+'</option>').join("")+'</select></label>':kind==="cgc"?'<label>'+dual("Label designation (if printed)","盒標等級標記（如有）")+'<input id="designation" class="field" maxlength="50" value="'+esc(result.designation||"")+'"></label>':"";
  const controls=fields.map(([key,en,hk,value])=>'<label>'+dual(en,hk)+'<input class="field" required maxlength="180" id="draft-'+key+'" value="'+esc(String(value||""))+'"></label>').join("");
  const inventoryFields=stock?'<label>'+dual("Display slot","櫃位")+'<input required maxlength="24" class="field" id="draft-slot"></label><label>'+dual("Shop price (HK$)","店舖售價（港元）")+'<input required type="number" min="0.01" max="99999999" step="0.01" class="field" id="draft-price"></label>':"";
  const conflict=mismatch?'<p class="err">'+dual("Barcode and printed cert differ. Verify both against the photo.","條碼與標籤辨識結果不同，請核對照片。")+' '+esc(barcode)+' / '+esc(modelCert)+'</p>':"";
  modal((raw?dual("Confirm raw card","確認裸卡資料"):dual("Confirm "+company+" slab","確認 "+company+" 鑑定卡")),'<details><summary>'+dual("View photo","查看原相")+'</summary><img style="width:100%" src="'+photo+'"></details>'+conflict+'<form id="scan-draft">'+controls+extra+inventoryFields+'<div class="actions"><button type="button" class="btn" id="retake">'+dual("Retake","重拍")+'</button><button class="btn primary">'+(stock?dual("Confirm inventory entry","確認入庫"):dual("Add and scan next","確認加入，掃下一張"))+'</button></div></form>',"scanDraft");
  $("#retake").onclick=()=>startRealScan(destination);
  $("#scan-draft").onsubmit=e=>{
    e.preventDefault();
    const card={source:"scan",kind,reference:null,cert:""};
    for(const [key] of fields){card[key]=$("#draft-"+key).value.trim();if(!card[key])return error(dual("Complete all fields.","請填妥所有欄位。"))}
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
      state=next;featured=entry.id;query="";navigate("home");toast("已加入门店库存");return;
    }
    const cards=intakeCards();
    if(cards.some(c=>entryKey(c)===entryKey(card)))return error(dual("This certificate is already on the list.","這張證書已在清單中。"));
    try{saveIntake([...cards,card],true)}catch{return error(dual("Storage is full. Could not add this card.","儲存空間不足，未能加入此卡。"))}
    intakeNotice=dual("Added ","已加入 ")+card.name+(card.cert?" · "+card.cert:"");
    closeModal();render();startRealScan();
  };
}
