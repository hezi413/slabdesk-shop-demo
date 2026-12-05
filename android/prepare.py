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
s=s.replace('cards.map(card=>card.source==="psa"?card:card.cert)','cards.map(card=>card.source==="psa"?card:card.sale?{cert:card.cert,sale:card.sale}:card.cert)')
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
p.write_text(s,encoding="utf8")
p=assets/"index.html"
s=(dist/"index.html").read_text(encoding="utf8")
p.write_text(s.replace("</head>",'<link rel="stylesheet" href="mobile.css"></head>'),encoding="utf8")

for name in ["pikachu.png","charizard.png","blastoise.png","mewtwo.png","venus.png","style.css","locale.js","zxing-browser.min.js","zxing-LICENSE.txt"]:
    copyfile(dist/name,assets/name)
