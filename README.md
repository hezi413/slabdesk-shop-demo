# SlabPilot 店家演示

店家可以按行情涨跌审核评级卡售价，右滑接受、左滑跳过、上滑修改。确认改价后，柜台电子价签会立即显示新售价。店家收卡支持连续扫描 PSA 条码，逐张列出市场参考价，并汇总张数与金额。

## 本地运行

在项目根目录运行 `python -m http.server 8000 --directory dist`，然后在浏览器打开 `http://localhost:8000`。

行情与电子价签使用模拟数据。静态预览可用演示卡体验收卡。查询真实 PSA 证书需要运行服务端并配置环境变量 `PSA_API_TOKEN`。运行 `node build-worker.mjs` 可生成包含前端资源和 PSA 查询接口的 Worker 入口 `dist/server/index.js`。

团队提案见 `docs/`。
