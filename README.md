# SlabPilot 店家演示

店家可以按行情涨跌审核评级卡售价，右滑接受、左滑跳过、上滑修改。确认改价后，柜台电子价签会立即显示新售价。店舖收卡及掃碼入庫均支援拍攝裸卡、PSA 及 CGC 鑑定卡。拍攝後即時定格，店員核對資料後可入庫或繼續收卡。原有的 PSA 條碼和手動查證入口亦可使用。

## 本地运行

在项目根目录运行 `python -m http.server 8000 --directory dist`，然后在浏览器打开 `http://localhost:8000`。

行情与电子价签使用模拟数据。静态预览可用演示卡体验收卡。查询真实 PSA 证书需要运行服务端并配置环境变量 `PSA_API_TOKEN`。运行 `node build-worker.mjs` 可生成包含前端资源和 PSA 查询接口的 Worker 入口 `dist/server/index.js`。

团队提案见 `docs/`。

## Web 拍卡辨識

在已部署的 HTTPS 網站開啟「店舖收卡」或「掃碼入庫」，首次使用請輸入 Android 使用的店舖連線碼，再允許相機權限。連線碼只保存在該分頁。裸卡由店員填寫卡況，鑑定卡可核對公司、證書號及評級。

瀏覽器直接以 JPEG 呼叫 SlabPilot 辨識後端的 `POST /v1/cards/recognize`。後端允許原有網站及本機的 `http://localhost:8000` 和 `http://127.0.0.1:8000`，並驗證店舖連線碼。DeepSeek 金鑰由辨識後端管理。
