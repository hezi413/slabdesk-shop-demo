# SlabPilot card recognition service

This Cloudflare Worker accepts a photograph from the Android app, calls DeepSeek Vision and returns editable card identity and label fields. Photos and recognition results are handled in memory. The Worker does not look up market prices. Store staff confirm every card before it is added to inventory or the local intake list.

## Deploy

From the extracted folder, with Node.js and a Cloudflare account, run:

    npx wrangler login
    npx wrangler deploy
    npx wrangler secret put DEEPSEEK_API_KEY
    npx wrangler secret put SHOP_SCAN_TOKEN

Enter your DeepSeek key at the first secret prompt. At the second prompt enter a separate, long random shop access token. Store this token for shop devices. If the default Worker name is already taken, change the name in wrangler.toml before deployment. The Worker returns HTTP 503 until both secrets are configured.

On the Android intake screen, open **辨識服務設定 / Service settings**. Enter the deployed HTTPS origin (for example https://slabpilot-recognition.YOUR-SUBDOMAIN.workers.dev) and the shop access token. The DeepSeek API key belongs only in the server secret. Shop staff can now capture one card or slab, check or correct the result, and confirm to scan another.

## Interface

Send one JPEG (up to 3 MiB) to `POST /v1/cards/recognize` with `Content-Type: image/jpeg` and `Authorization: Bearer <shop token>`. The response contains `kind` (raw, psa or cgc), `name`, `cardNumber`, `edition`, `cert`, `grade` and `designation`. Unreadable fields may be empty. Raw cards return blank grading fields. Staff select their condition. For CGC, the designation preserves distinctions such as Pristine and Gem Mint. HTTP 422 requests another photo. The legacy PSA route remains available to version 0.3.0.

Intake saves each raw copy separately. Graded duplicates are checked by company and certificate within the destination. The inventory screen also asks for a slot and shop selling price. Market data is pending for all newly scanned cards.

Run the contract tests with node --test worker.test.mjs.
