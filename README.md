# SlabPilot 店家演示

店家可以按行情涨跌审核评级卡售价，右滑接受、左滑跳过、上滑修改。确认改价后，柜台电子价签会立即显示新售价。店舖收卡及掃碼入庫均支援拍攝裸卡、PSA 及 CGC 鑑定卡。拍攝後即時定格，店員核對資料後可入庫或繼續收卡。原有的 PSA 條碼和手動查證入口亦可使用。

## 本地运行

在项目根目录运行 `python -m http.server 8000 --directory dist`，然后在浏览器打开 `http://localhost:8000`。

行情与电子价签使用模拟数据。静态预览可用演示卡体验收卡。查询真实 PSA 证书需要运行服务端并配置环境变量 `PSA_API_TOKEN`。运行 `node build-worker.mjs` 可生成包含前端资源和 PSA 查询接口的 Worker 入口 `dist/server/index.js`。

团队提案见 `docs/`。

## 隊友快速開始

| | 網頁版 | Android 0.3.3 |
|---|---|---|
| 開啟 | [SlabPilot 店舖收卡](https://slabdesk-shop-demo.docileplume8.chatgpt.site/#intake) | [下載最新 APK](https://github.com/hezi413/slabpilot-downloads/releases/latest/download/SlabPilot-Android.apk)，在手機上點開安裝。已安裝舊版可直接更新。 |
| 已有卡圖 | 在「掃碼入庫」或「店舖收卡」選「上傳圖片」 | 在同一入口選「從相簿選圖」，再按「選擇圖片」開啟系統相簿。 |
| 即場拍攝 | 選拍攝並允許相機權限 | 選拍攝並允許相機權限 |

**首次連線。** 登入團隊的 GitHub，從[私有發行頁](https://github.com/hezi413/slabdesk-shop-demo/releases/tag/v0.3.3)下載 `SlabPilot-Team-Connection-0.3.3.7z`。用 7-Zip 或 Keka 開啟，解壓密碼由店主私下提供。將解壓所得 `shop-scan-token.txt` 的第一行完整貼入「店舖連線碼」。Android 會預填服務地址 `https://slabpilot-recognition.slabpilot-hk-hezi413.workers.dev`，按「儲存連線設定」即可。Web 已設定服務地址，連線碼儲存在目前分頁，Android 則儲存在該裝置。隊友使用現有服務即可，DeepSeek 金鑰由後端管理。請透過私人渠道交收連線碼。

**用一張卡測試。** 選擇一張 JPG、PNG 或 WebP（最多 20 MB），讓卡名和卡號清晰可見。PSA 和 CGC 卡請把盒標一併拍入。可直接從相簿選圖，毋須開啟相機。辨識需要網絡，送出後畫面會定格在該張相片供核對。

- **店舖收卡**：核對或修改卡名、卡號和版本。裸卡選卡況，鑑定卡核對證書號和評級。按「加入並選下一張」後可繼續選圖。
- **掃碼入庫**：核對卡牌資料後填寫櫃位及店舖售價，按「確認入庫」即可在庫存查看。
- 新辨識卡的市場參考價待接入行情資料後顯示。斷線時可用原相重試。收到 422 時，請換一張能看清卡面細字的圖片。

如需本機開發，從專案根目錄執行 `python -m http.server 8000 --directory dist`。後端接受正式網站、`http://localhost:8000` 和 `http://127.0.0.1:8000` 的辨識請求。Android 打包方式見 [Android 說明](android/README.md)。
