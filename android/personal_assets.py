"""Build an isolated personal-store UI using the standard mobile assets."""
from shutil import copytree

HOST = "https://slabpilot-store.slabpilot-hk-hezi413.workers.dev"


def prepare_personal(source, target):
    copytree(source, target, dirs_exist_ok=True)
    app = target / "app.js"
    text = app.read_text(encoding="utf8")
    start = text.index("function fresh()")
    end = text.index("\n", start)
    text = text[:start] + "function fresh(){return {v:1,priceRevision:2,items:[],events:[]}}" + text[end:]
    text = text.replace("slabpilot-scanner-v1", "slabpilot-cloud-link").replace("https://slabpilot-recognition.slabpilot-hk-hezi413.workers.dev", HOST)
    text = text.replace('if(host.protocol!=="https:"', 'if(host.origin!=="'+HOST+'"||host.protocol!=="https:"')
    app.write_text(text, encoding="utf8")
    sync = target / "cloud-sync.js"
    text = sync.read_text(encoding="utf8").replace("https://slabpilot-sync.shawn-0318.workers.dev", HOST)
    text = text.replace("sessionStorage.getItem('slabpilot-cloud-link')||", "")
    text = text.replace("url.protocol!=='https:'", "url.origin!==DEFAULT||url.protocol!=='https:'")
    text = text.replace("if(location.hostname==='slabpilot.invalid')localStorage", "localStorage")
    sync.write_text(text, encoding="utf8")
    return target
