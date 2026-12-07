from pathlib import Path
import os, subprocess, secrets, zipfile, sys
root=Path(__file__).resolve().parent
os.chdir(root)
subprocess.run([sys.executable, root/"prepare.py"], check=True)
sdk=Path(os.environ["LOCALAPPDATA"])/"Android/Sdk"
bt=max((sdk/"build-tools").iterdir(),key=lambda p:tuple(map(int,p.name.split('.'))))
android=max((sdk/"platforms").glob('android-[0-9]*'),key=lambda p:int(p.name.split('-')[1]))/'android.jar'
jdk=Path(os.environ.get('JAVA_HOME',str(Path(os.environ["ProgramFiles"])/"Java/jdk-17")))
os.environ["JAVA_HOME"]=str(jdk)
os.environ["PATH"]=str(jdk/"bin")+os.pathsep+os.environ["PATH"]
build=root/"build"
classes=build/"classes"
classes.mkdir(parents=True,exist_ok=True)
def run(*args):
    subprocess.run([str(a) for a in args],check=True)
manifest=root/'AndroidManifest.xml'
side_by_side='--side-by-side' in sys.argv
personal='--personal' in sys.argv
assets=root/'assets'
if personal:
    from personal_assets import prepare_personal
    assets=prepare_personal(assets,build/'personal-assets')
if side_by_side or personal:
    manifest=build/('personal' if personal else 'side-by-side')/'AndroidManifest.xml'
    manifest.parent.mkdir(parents=True,exist_ok=True)
    source=(root/'AndroidManifest.xml').read_text(encoding='utf8')
    source=source.replace('package="hk.slabpilot.counter"','package="hk.slabpilot.counter.sync"').replace('android:label="SlabPilot"','android:label="SlabPilot Sync"').replace('android:name=".MainActivity"','android:name="hk.slabpilot.counter.MainActivity"').replace('android:name=".MainActivity$Counter"','android:name="hk.slabpilot.counter.MainActivity$Counter"')
    if personal:
        source=source.replace('android:versionCode="17"', 'android:versionCode="22"').replace('android:versionName="0.4.9"', 'android:versionName="0.4.14"')
        source=source.replace('hk.slabpilot.counter.sync','hk.slabpilot.counter.personal').replace('SlabPilot Sync','SlabPilot Personal')
    manifest.write_text(source,encoding='utf8')
run(bt/"aapt.exe","package","-f","-M",os.path.relpath(manifest,root),"-S","res","-A",os.path.relpath(assets,root),"-I",android,"-F",build/"resources.apk")
run(jdk/"bin/javac.exe","-encoding","UTF-8","-source","8","-target","8","-classpath",android,"-d",classes,"src/MainActivity.java")
run(jdk/"bin/java.exe","-cp",bt/"lib/d8.jar","com.android.tools.r8.D8","--min-api","26","--lib",android,"--output",build,*classes.rglob("*.class"))
with zipfile.ZipFile(build/"resources.apk","a") as z:
    z.write(build/"classes.dex","classes.dex",zipfile.ZIP_DEFLATED)
run(bt/"zipalign.exe","-f","4",build/"resources.apk",build/"aligned.apk")
signing_dir=Path(os.environ.get("SLABPILOT_SIGNING_DIR",build/'sync-preview-signing' if side_by_side else build))
if side_by_side:signing_dir.mkdir(parents=True,exist_ok=True)
store=signing_dir/"pilot-trial.p12"
pw=signing_dir/"signing-password"
if 'SLABPILOT_SIGNING_DIR' in os.environ and not (store.is_file() and pw.is_file()):
    raise RuntimeError("The selected signing directory must contain the existing key and password file.")
if not store.exists() and '--dev-sign' not in sys.argv and not side_by_side:
    apk=build/'SlabPilot-Android-0.4.9-unsigned.apk'
    copy_bytes=(build/'aligned.apk').read_bytes();apk.write_bytes(copy_bytes)
    print('Unsigned release prepared; original signing key required for an in-place update:',apk)
    sys.exit(0)
if not store.exists():
    pw.write_text(secrets.token_hex(32),encoding="ascii")
    run(jdk/"bin/keytool.exe","-genkeypair","-keystore",store,"-storepass:file",pw,"-alias","slabpilot","-keyalg","RSA","-keysize","3072","-validity","3650","-dname","CN=SlabPilot Trial")
apk=build/("SlabPilot-Personal-0.4.14.apk" if personal else "SlabPilot-Sync-0.4.9-preview.apk" if side_by_side else "SlabPilot-Android-0.4.9.apk")
signer=bt/"lib/apksigner.jar"
run(jdk/"bin/java.exe","-jar",signer,"sign","--ks",store,"--ks-pass","file:"+str(pw),"--out",apk,build/"aligned.apk")
run(jdk/"bin/java.exe","-jar",signer,"verify","--verbose",apk)
print(apk,apk.stat().st_size)
