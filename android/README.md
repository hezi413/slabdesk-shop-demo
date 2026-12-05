# SlabPilot Android

Build the Android shop app from the repository root on Windows with `python android/build.py`. It uses Android SDK Platform 35, Build Tools 35.0.1 and JDK 17. The script prepares the WebView assets from the shared `dist/` files and the Android UI templates, then writes the APK to `android/build/`.

The first local build generates a development signing key under `android/build/`. For a phone with the published app installed, use the [signed release](https://github.com/hezi413/slabpilot-downloads/releases/latest/download/SlabPilot-Android.apk) to update it.

Version 0.3.1 supports photo recognition of raw cards, PSA slabs and CGC slabs in inventory and intake. Setup instructions are in [the recognition service guide](recognition/README.md). Sample intake remains available offline.
