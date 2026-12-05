from pathlib import Path
import os, subprocess, secrets, zipfile, sys
root=Path(__file__).resolve().parent
os.chdir(root)
subprocess.run([sys.executable, root/"prepare.py"], check=True)
sdk=Path(os.environ["LOCALAPPDATA"])/"Android/Sdk"
bt=sdk/"build-tools/35.0.1"
android=sdk/"platforms/android-35/android.jar"
jdk=Path(os.environ["ProgramFiles"])/"Java/jdk-17"
os.environ["JAVA_HOME"]=str(jdk)
os.environ["PATH"]=str(jdk/"bin")+os.pathsep+os.environ["PATH"]
build=root/"build"
classes=build/"classes"
classes.mkdir(parents=True,exist_ok=True)
def run(*args):
    subprocess.run([str(a) for a in args],check=True)
run(bt/"aapt.exe","package","-f","-M","AndroidManifest.xml","-S","res","-A","assets","-I",android,"-F",build/"resources.apk")
run(jdk/"bin/javac.exe","-encoding","UTF-8","-source","8","-target","8","-classpath",android,"-d",classes,"src/MainActivity.java")
run(jdk/"bin/java.exe","-cp",bt/"lib/d8.jar","com.android.tools.r8.D8","--min-api","26","--lib",android,"--output",build,*classes.rglob("*.class"))
with zipfile.ZipFile(build/"resources.apk","a") as z:
    z.write(build/"classes.dex","classes.dex",zipfile.ZIP_DEFLATED)
run(bt/"zipalign.exe","-f","4",build/"resources.apk",build/"aligned.apk")
signing_dir=Path(os.environ.get("SLABPILOT_SIGNING_DIR",build))
store=signing_dir/"pilot-trial.p12"
pw=signing_dir/"signing-password"
if signing_dir!=build and not (store.is_file() and pw.is_file()):
    raise RuntimeError("The selected signing directory must contain the existing key and password file.")
if not store.exists():
    pw.write_text(secrets.token_hex(32),encoding="ascii")
    run(jdk/"bin/keytool.exe","-genkeypair","-keystore",store,"-storepass:file",pw,"-alias","slabpilot","-keyalg","RSA","-keysize","3072","-validity","3650","-dname","CN=SlabPilot Trial")
apk=build/"SlabPilot-Android-0.3.3.apk"
signer=bt/"lib/apksigner.jar"
run(jdk/"bin/java.exe","-jar",signer,"sign","--ks",store,"--ks-pass","file:"+str(pw),"--out",apk,build/"aligned.apk")
run(jdk/"bin/java.exe","-jar",signer,"verify","--verbose",apk)
print(apk,apk.stat().st_size)
