# SlabPilot PSA recognition service

This Cloudflare Worker accepts a photograph from the Android app, calls DeepSeek Vision and returns editable label fields. Photos and recognition results are handled in memory. The Worker does not look up market prices. Store staff confirm every card before it is added to the local intake list.

## Deploy

From the extracted folder, with Node.js and a Cloudflare account, run:

    npx wrangler login
    npx wrangler deploy
    npx wrangler secret put DEEPSEEK_API_KEY
    npx wrangler secret put SHOP_SCAN_TOKEN

Enter your DeepSeek key at the first secret prompt. At the second prompt enter a separate, long random shop access token. Store this token for shop devices. If the default Worker name is already taken, change the name in wrangler.toml before deployment. The Worker returns HTTP 503 until both secrets are configured.

On the Android intake screen, open **辨識服務設定 / Service settings**. Enter the deployed HTTPS origin (for example https://slabpilot-recognition.YOUR-SUBDOMAIN.workers.dev) and the shop access token. The DeepSeek API key belongs only in the server secret. Shop staff can now capture a slab, check or correct the result, and confirm to scan another.

## Interface

POST /v1/psa/recognize with Content-Type image/jpeg, the JPEG body (up to 3 MiB), and Authorization: Bearer <shop token>. A successful JSON response includes cert, grade, cardNumber, name and edition. Unreadable fields may be empty. HTTP 422 means the model could not identify a single PSA slab. The endpoint reads labels, not certificate authenticity. The app checks for duplicate certificate numbers and keeps real card prices pending.

Run the contract tests with node --test worker.test.mjs.
