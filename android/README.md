# SlabPilot Android

The desktop automatic market-history collector is not connected to this Android release. It runs in the computer's local Python service with SQLite; inventory is also stored separately on each device. Uploading source to GitHub does not update an installed APK or deploy a shared backend. The Android asset preparer omits the desktop-only market script until an authenticated shared backend and mobile screens are implemented.

Build the Android shop app from the repository root on Windows with `python android/build.py`. It uses Android SDK Platform 35, Build Tools 35.0.1 and JDK 17. The script prepares the WebView assets from the shared `dist/` files and the Android UI templates, then writes the APK to `android/build/`.

The first local build generates a development signing key under `android/build/`. For a phone with the published app installed, use the [signed release](https://github.com/hezi413/slabpilot-downloads/releases/latest/download/SlabPilot-Android.apk) to update it.

Version 0.3.3 adds **Choose from gallery** to both **Scan into inventory** and **Card intake**. The system picker grants access to the selected photo. JPEG, PNG and WebP are supported up to 20 MB. Recognition needs a network connection. Sample intake remains available offline.

For the deployed service, the app prefills the HTTPS address. Enter the first line of the shop token file supplied privately by the owner. For a walkthrough in Traditional Chinese, see the [team quick start](../README.md#隊友快速開始). For a different backend, see the [recognition service guide](recognition/README.md).

Release builds must use the existing signing key to support an in-place update. Set `SLABPILOT_SIGNING_DIR` to the private directory containing `pilot-trial.p12` and `signing-password` before running the build.
