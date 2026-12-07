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
            'case "edit":return page==="review" && pendingReview(c) ? reviewPriceModal(c) : priceModal(c,false);\n'
            ' case "rule":return priceModal(c,true);\n'
            ' case "applyReviewRate":if(!applyReviewRate(c))return;break;')
s=s.replace('dual("Upload photo","上傳圖片")','dual("Choose from gallery","從相簿選圖")')
start=s.index("  return codes.map(row=>")
end=s.index("\n}",start)
s=s[:start]+"  return codes.map(readIntakeEntry).filter(Boolean);"+s[end:]
s=s.replace('realCard(card)?card:card.cert','realCard(card)?card:card.sale?{cert:card.cert,sale:card.sale}:card.cert')
s=s.replace('case "simulate":if(c&&!realCard(c))return simulate(c);return;',
            'case "sold":return finishSale(c);\n case "simulate":{const sample=c&&!realCard(c)?c:state.items.find(x=>!realCard(x));return sample?simulate(sample):scan()}')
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
# Only the desktop includes the collector console.
start=s.index("function details(c)")
s=s[:start]+"function details(c){stockDetails(c)}\n"+s[s.index("function priceModal(",start):]
s=s.replace('location.hash==="#market"?"market":','').replace('case "market":return SlabMarket.open(id);','')
p.write_text(s,encoding="utf8")
p=assets/"index.html"
s=(dist/"index.html").read_text(encoding="utf8")
p.write_text(s.replace('<script src="web-connection.js"></script>',"").replace('<script src="market.js"></script>',"").replace('<script src="app.js"></script>','<script src="counter-prices.js"></script><script src="app.js"></script>').replace('<link rel="stylesheet" href="market.css">',"").replace("</head>",'<link rel="stylesheet" href="mobile.css"></head>'),encoding="utf8")

for desktop_asset in ("market.js","market.css"):
    (assets/desktop_asset).unlink(missing_ok=True)
copyfile(root/"counter-prices.js",assets/"counter-prices.js")
for name in ["card-language.js","card-languages.json","scanner.js","cloud-sync.js","pikachu.png","charizard.png","blastoise.png","mewtwo.png","venus.png","style.css","locale.js","zxing-browser.min.js","zxing-LICENSE.txt"]:
    copyfile(dist/name,assets/name)
