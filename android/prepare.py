from pathlib import Path
from shutil import copyfile
root=Path(__file__).resolve().parent
dist=root.parent/"dist"
assets=root/"assets"
p=assets/"app.js"
s=(dist/"app.js").read_text(encoding="utf8")
start=s.index("function renderScreen()")
partials="\n".join((root/name).read_text(encoding="utf-8-sig") for name in ["mobile.ui","store.ui","intake.ui","real-scan.ui"])
s=s[:start]+partials+"\n"+s[s.index("function navigate(",start):]
s=s.replace('case "edit":case "rule":return priceModal(c,a==="rule");',
            'case "edit":return page==="review" && c.pending ? reviewPriceModal(c) : priceModal(c,false);\n'
            ' case "rule":return priceModal(c,true);\n'
            ' case "applyReviewRate":if(!applyReviewRate(c))return;break;')
s=s.replace('case "psaCamera":return openPsaCamera();','case "realScan":return startRealScan();\n case "scanSetup":return scannerSettings();\n case "psaCamera":return openPsaCamera();')
s=s.replace('session.stream?.getTracks()', 'session.controller?.abort();session.stream?.getTracks()')
start=s.index("  return codes.map(row=>")
end=s.index("\n}",start)
s=s[:start]+"  return codes.map(readIntakeEntry).filter(Boolean);"+s[end:]
s=s.replace('cards.map(card=>card.source==="psa"?card:card.cert)','cards.map(card=>realCard(card)?card:card.sale?{cert:card.cert,sale:card.sale}:card.cert)')
s=s.replace('case "simulate":return simulate(c);','case "sold":return finishSale(c);\n case "simulate":return (c||state.items[0])?simulate(c||state.items[0]):scan();')
s=s.replace('state.items[0].cert;return lookup();','(state.items[0]?.cert||"");if(!$("#cert").value)return error(dual("No cards on display.","暫無在櫃卡牌。"));return lookup();')
s=s.replace('case "window":window.open(location.href.split("#")[0]+"#labels","_blank","noopener");return;', 'case "window":location.href="https://slabpilot.invalid/open-counter";return;')
s=s.replace('location.hash==="#labels"','["#labels","#counter"].includes(location.hash)')
s=s.replace('target="_blank" rel="noopener noreferrer"','rel="external"')
s=s.replace('>English</option>', '>EN</option>').replace('>繁體中文（香港）</option>', '>繁中</option>')
start=s.index('  if(!card){\n    notice(',s.index("async function scanIntake"))
end=s.index('  if(epoch!==scanEpoch)return;\n  const cards=',start)
s=s[:start]+'''  if(!card){
    notice(dual("Use a sample barcode from DEMO-101 to DEMO-104.","請使用 DEMO-101 至 DEMO-104 的示範條碼。"));
    if($("#batch-verify")){$("#batch-verify").innerHTML=officialLink(cert);localize($("#batch-verify"))}
    return;
  }
'''+s[end:]
s=s.replace('const money = n => "HK$"','const money = n => n==null?"—":"HK$"')
s=s.replace('return c.history.at(-1).amount','return c.history.at(-1)?.amount??null')
s=s.replace('function series(c){','function series(c){\n  if(realCard(c))return c.edition;')
s=s.replace('function cardNumber(c){return','function cardNumber(c){if(realCard(c))return "#"+c.no;return')
s=s.replace('function thumbnail(c){return','function thumbnail(c){if(realCard(c))return \'<img class="tiny" alt="" src="\'+esc(c.thumb)+\'">\';return')
s=s.replace('function slab(c){return','function slab(c){if(realCard(c))return \'<div class="slab"><img alt="" src="\'+esc(c.thumb)+\'"></div>\';return')
s=s.replace("<b>'+c.name+' · '+cardNumber(c)","<b>'+esc(c.name)+' · '+esc(cardNumber(c))")
s=s.replace('<div class="meta">英版 · \'+series(c)','<div class="meta">\'+(realCard(c)?"":"英版 · ")+esc(series(c))')
s=s.replace("<h3>'+c.name+' '+badge(c)","<h3>'+esc(c.name)+' '+badge(c)")
s=s.replace('<p class="sub">英版 · \'+series(c)+\' · \'+cardNumber(c)','<p class="sub">\'+(realCard(c)?"":"英版 · ")+esc(series(c))+\' · \'+esc(cardNumber(c))')
s=s.replace('+button("模拟新成交","simulate:"+c.id,"fullwidth","play")','+(realCard(c)?dual("Pricing pending","待接入行情"):button("模拟新成交","simulate:"+c.id,"fullwidth","play"))')
s=s.replace("'<b>'+c.name+' · '","'<b>'+esc(c.name)+' · '")
s=s.replace('id="simcard">\'+state.items.map','id="simcard">\'+state.items.filter(x=>!realCard(x)).map')
s=s.replace('(c||state.items[0])?simulate(c||state.items[0]):scan()','(c&&!realCard(c))?simulate(c):state.items.some(x=>!realCard(x))?simulate(state.items.find(x=>!realCard(x))):scan()')
s=s.replace('case "scan":return scan();','case "stockCamera":return startRealScan("stock");\n case "scan":return scan();')
s=s.replace('function scan(){modal("扫码入库",\'<p','function scan(){modal("扫码入库",button(dual("Scan a card","拍攝真卡入庫"),"stockCamera","primary fullwidth","scan")+\'<p')
s=s.replace("card=>card.cert!==id","card=>entryKey(card)!==id")
s=s.replace("esc(c.grade)+'</div><b>'+esc(c.name)", "esc(identityText(c))+'</div><b>'+esc(c.name)")
s=s.replace("+' · '+c.cert+'</div></div><div class=\"sub\">'", "+(c.cert?' · '+esc(c.cert):'')+'</div></div><div class=\"sub\">'")
s=s.replace("+' · '+esc(c.loc)+'</p><p class=\"sub\">证书 '+c.cert+'</p>", "+' · '+esc(c.loc)+'</p><p class=\"sub\">'+esc(identityText(c))+(c.cert?' · '+esc(c.cert):'')+'</p>")
s=s.replace('\'<video id="psa-video" autoplay muted playsinline style="width:100%;max-height:42vh;background:#17171c;border-radius:8px"></video>',"cameraPreview()+'")
s=s.replace('video.srcObject=stream;await video.play();\n    const reader','video.srcObject=stream;await video.play();\n    if(session!==cameraSession)return;\n    video.parentElement.classList.add("ready");\n    const reader')
s=s.replace('$("#psa-feedback").textContent=translate("摄像头无法打开','$(".scan-warm span").textContent=dual("Camera unavailable","無法開啟相機");\n    $("#psa-feedback").textContent=translate("摄像头无法打开')
s=s.replace('function details(c){modal("评级卡详情",','function details(c){modal(realCard(c)?dual("Card details","卡牌詳情"):"评级卡详情",')
s=s.replace('<h3 style="margin-top:20px">近期模拟成交</h3>','<h3 style="margin-top:20px">\'+(realCard(c)?dual("Recent sales","近期成交"):"近期模拟成交")+\'</h3>')
s=s.replace('const have=state.items.find(x=>x.cert===cert)','const have=cert&&state.items.find(x=>x.cert===cert)')
s=s.replace('function saveIntake(cards){\n  intakeFallback=cards.map','function saveIntake(cards,requireStorage=false){\n  const entries=cards.map')
s=s.replace('try {localStorage.setItem(intakeStorage,JSON.stringify(intakeFallback))} catch {}','try {localStorage.setItem(intakeStorage,JSON.stringify(entries))} catch(e){if(requireStorage)throw e}\n  intakeFallback=entries;')
s=s.replace("esc(series(c))+' · '+c.cert+'</div></div>","esc(series(c))+(c.cert?' · '+esc(c.cert):'')+'</div></div>")
p.write_text(s,encoding="utf8")
p=assets/"index.html"
s=(dist/"index.html").read_text(encoding="utf8")
p.write_text(s.replace("</head>",'<link rel="stylesheet" href="mobile.css"></head>'),encoding="utf8")

for name in ["pikachu.png","charizard.png","blastoise.png","mewtwo.png","venus.png","style.css","locale.js","zxing-browser.min.js","zxing-LICENSE.txt"]:
    copyfile(dist/name,assets/name)
