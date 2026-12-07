# SlabPilot Android

Personal 0.4.14 adds live eBay comparisons to card intake. Build the signed Personal package with `python android/build.py --personal` after setting `SLABPILOT_SIGNING_DIR` to the existing private signing directory. The APK is written to `android/build/SlabPilot-Personal-0.4.14.apk`. The Personal Worker serves the desktop Web app from `dist/`. Both clients use the same intake and counter pricing scripts. The [Personal release](https://github.com/hezi413/slabdesk-shop-demo/releases/tag/personal-v0.4.14) includes the signed APK.

Version 0.4.3 fixes the shared Worker's history request for the configured Cloudflare compatibility date. It stops on redirects, retains the request interval, and requeues active watches affected by the previous redirect configuration error on upgrade. Publish the shared Worker via the commands below. Installing the APK alone cannot upgrade the remote Worker. Verify the new attempt in the collection log; past error entries are retained.

Version 0.4.2 identifies individual missing or unrecognized matching fields in the market view and the matching form. The app checks the values locally, including with older cloud responses, and distinguishes an English-only server rejection from incomplete card details.

Version 0.4.1 reads the printed card language at scan time and displays an editable language choice. Language remains part of the inventory edition for older clients. Both the recognition Worker and the shared inventory Worker need the corresponding release for end-to-end language-aware prices. The desktop collector uses the same vocabulary. A comparable needs matching sale-language evidence, including the script for Chinese; uncertain sales remain pending.

To publish the shared matcher from the repository root using the account that owns the shared store:

    python android/prepare.py
    npx wrangler deploy --config android/recognition/sync.wrangler.toml

Version 0.4.0 connects inventory and market screens to the authenticated shared store at https://slabpilot-sync.shawn-0318.workers.dev. The cloud service is deployed; first real-inventory migration and physical-device acceptance remain pending. Per-card versions reject conflicting edits, preserve local drafts offline and retain a backup on first connection. Fanatics runs daily in the cloud. eBay collection still needs the computer and Edge, and its pause state propagates to the shared service. Recognition retains its separate service address and token.

Build from the repository root with `python android/build.py`, using JDK 17 through `JAVA_HOME` and an installed Android SDK. The script selects installed build tools/platform, prepares the shared WebView assets, and writes artifacts to `android/build/`.

Without the original signing key, the default build produces an unsigned APK. `python android/build.py --side-by-side` produces a signed preview with package `hk.slabpilot.counter.sync` and label `SlabPilot Sync`; it coexists with the old app. It does not migrate the old app's private data automatically. Keep the old app installed until inventory migration is verified. Preview signing files stay under ignored `android/build/`.

Version 0.3.3 adds **Choose from gallery** to both **Scan into inventory** and **Card intake**. The system picker grants access to the selected photo. JPEG, PNG and WebP are supported up to 20 MB. Recognition needs a network connection. Sample intake remains available offline.

For the deployed service, the app prefills the HTTPS address. Enter the first line of the shop token file supplied privately by the owner. For a walkthrough in Traditional Chinese, see the [team quick start](../README.md#隊友快速開始). For a different backend, see the [recognition service guide](recognition/README.md).

Release builds must use the existing signing key to support an in-place update. Set `SLABPILOT_SIGNING_DIR` to the private directory containing `pilot-trial.p12` and `signing-password` before running the build.
