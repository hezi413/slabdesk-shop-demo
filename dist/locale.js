"use strict";
globalThis.SlabLocale = (() => {
  // The first column is the original store message or phrase. Legacy local
  // activity records use the same vocabulary as the current demo.
  const messages = `
柜台 SlabPilot · 评级卡工作台|SlabPilot · Graded Card Counter|SlabPilot · 鑑定卡管理
门店总览|Overview|店舖總覽
预测与建议|Predictions|預測與建議
行情|Market|行情
店家收卡|Card intake|店舖收卡
滑动审价|Price review|滑動審價
柜台价签|Counter labels|櫃位價錢牌
操作记录|Activity|操作紀錄
一号卡店|Card Shop No. 1|一號卡店
模拟行情|Demo prices|模擬行情
eBay 每日行情|eBay daily prices|eBay 每日行情
eBay 行情|eBay prices|eBay 行情
切换门店身份|Switch staff role|切換店舖身份
老板|Owner|店主
店员|Staff|店員
梵高皮卡丘|Van Gogh Pikachu|梵高皮卡丘
灰毡帽皮卡丘|Van Gogh Pikachu|梵高皮卡丘
皮卡丘|Pikachu|皮卡丘
喷火龙|Charizard|噴火龍
水箭龟|Blastoise|水箭龜
超梦|Mewtwo|超夢
铁壳蛹|Kakuna|鐵殼蛹
独角虫|Weedle|獨角蟲
电属性|Electric|電屬性
火属性|Fire|火屬性
水属性|Water|水屬性
虫属性|Bug|蟲屬性
超能力属性|Psychic|超能力屬性
演示卡图| demo card|示範卡圖
英版|English|英文版
演示库存已载入，水箭龟有一条跌价提醒。|Demo inventory loaded. Blastoise has a price drop to review.|已載入示範庫存，水箭龜有一項跌價提示待處理。
已同步|Label synced|價錢牌已同步
待换签|Replace label|待更換價錢牌
已换签|Label replaced|已換價錢牌
模拟成交|Simulate sale|模擬成交
打开审价卡片|Review card|檢視待審卡
查看审价队列|View review queue|查看待審清單
最近成交|Last sale|最近成交
门店售价|Shop price|店舖售價
成交跌幅|sale price drop|成交跌幅
当前售价|Current price|現行售價
建议售价|Suggested price|建議售價
待审卡片已处理完|All cards reviewed|所有卡牌已審核
待审跌价|Price drops|待審跌價
在柜总售价|Total retail value|在櫃總售價
评级卡库存|Graded inventory|鑑定卡庫存
等待审价|Awaiting review|等待審價
待更新价签|Labels to update|待更新價錢牌
可向左、右或上方滑动的审价卡片|Price review card. Swipe left to keep, right to accept or up to edit.|審價卡片。向左掃保留，向右掃接受，向上掃修改。
柜位|Display slot|櫃位
待审价|In review|待審價
详情|Details|詳情
暂无匹配的评级卡|No matching cards|找不到相符的鑑定卡
全部库存|All cards|全部庫存
涨幅优先|Biggest rises|升幅最大
跌幅优先|Biggest drops|跌幅最大
搜索卡名或证书号|Card name or cert no.|搜尋卡名或證書編號
搜索库存|Search inventory|搜尋庫存
评级卡|Graded card|鑑定卡
评级|Grade|評級
涨跌幅|Change|升跌幅
状态|Status|狀態
待审队列|Review queue|待審清單
左滑 · 保留|Swipe left · Keep|左掃 · 保留
上滑 · 修改|Swipe up · Edit|上掃 · 修改
右滑 · 同意|Swipe right · Accept|右掃 · 接受
待审队列已清空。模拟一笔下跌成交，即可继续演示。|All cards reviewed. Simulate a lower sale to review another price drop.|已處理所有待審卡牌。模擬一宗較低價成交即可繼續審價。
当前为店员视图。切换至老板身份即可审价。|You are viewing as staff. Switch to Owner to review prices.|現時以店員身份瀏覽。切換至店主身份即可審價。
独立显示窗口|Open label display|另開價錢牌視窗
本页模拟柜面显示。改价后电子价签立即同步，纸签由店员确认。|Electronic labels update as soon as you change a price. Staff confirm paper label changes.|更改售價後，電子價錢牌會即時更新。紙本價錢牌由店員更換並確認。
系统售价|Shop price|店舖售價
电子价签|Electronic label|電子價錢牌
纸价签|Paper label|紙本價錢牌
确认已换签|Confirm replacement|確認已更換
切换为电子签|Use electronic label|改用電子價錢牌
切换为纸签|Use paper label|改用紙本價錢牌
切换为电子价签|Switched to electronic label|已改用電子價錢牌
切换为纸价签|Switched to paper label|已改用紙本價錢牌
PSA 官方卡档|PSA record|PSA 官方資料
演示卡档|Demo record|示範資料
暂无参考价|Price unavailable|暫無參考價
移除|Remove|移除
店家收卡 · PSA 评级卡|Card intake · PSA slabs|店舖收卡 · PSA 鑑定卡
扫描 PSA 评级盒|Scan a PSA slab|掃描 PSA 鑑定卡
扫描 PSA 条码读取证书号，查询卡名、版本及评级。仅将匹配的 PSA 评级卡加入清单。|Scan the PSA barcode to look up the card name, edition and grade. Matching PSA cards are added to your list.|掃描 PSA 條碼讀取證書編號，查閱卡名、版本及評級。系統只會將資料相符的 PSA 鑑定卡加入清單。
打开相机扫描 PSA 条码|Scan with camera|開啟相機掃描 PSA 條碼
模拟扫下一张 PSA 卡|Scan next demo card|模擬掃描下一張 PSA 卡
演示卡已全部扫入|All demo cards scanned|已掃描所有示範卡
扫码枪 / 手动输入 PSA 证书号|Scan or enter a PSA cert number|用掃描器或手動輸入 PSA 證書編號
查询并加入|Look up and add|查詢並加入
DEMO-101 至 DEMO-104 为模拟卡档。市场参考价使用演示行情。|DEMO-101 to DEMO-104 are sample records. Reference prices use simulated market data.|DEMO-101 至 DEMO-104 為示範卡資料。市場參考價採用模擬行情。
本次收卡清单|Intake list|本次收卡清單
新建清单|New list|新增清單
评级卡 / 证书编号|Graded card / Cert no.|鑑定卡／證書編號
市场参考价|Market reference|市場參考價
扫入第一张评级卡，即可查看市场参考价。|Scan a graded card to see its market reference price.|掃描第一張鑑定卡，即可查看市場參考價。
总张数|Total cards|總張數
市场参考价合计|Total reference value|市場參考價總額
到 PSA 官网查证|Verify with PSA|到 PSA 官網核對
扫描 PSA 条码|Scan PSA barcode|掃描 PSA 條碼
将评级盒标签上的条码或 PSA 查证二维码对准镜头。|Point the camera at the slab barcode or PSA verification QR code.|將鏡頭對準鑑定盒上的條碼或 PSA 查證二維碼。
结束扫描|End scan|結束掃描
摄像头无法打开。请检查相机权限，或关闭此窗口后用扫码枪、手动输入证书号。|Camera unavailable. Check camera permissions, or close this window and scan or enter the cert number.|無法開啟相機。請檢查相機權限，或關閉此視窗後用掃描器讀取或手動輸入證書編號。
无法识别为 PSA 证书号或 PSA 查证链接。|Enter a PSA cert number or verification link.|請輸入有效的 PSA 證書編號或查證連結。
已在清单中，仅计一次。|is already on the list and counted once.|已在清單內，只會計算一次。
正在查询 PSA 证书|Looking up PSA cert|正在查詢 PSA 證書
离线版只能读取演示卡档。真实证书请使用在线版或到 PSA 官网查证。|The offline demo supports sample records. Use the online demo or PSA website to verify a real cert.|離線版只支援示範資料。請使用網上版或到 PSA 官網查證真實證書。
未取得 PSA 评级卡记录。|No PSA graded card record found.|未找到 PSA 鑑定卡紀錄。
PSA 官方查询暂不可用。|PSA lookup is temporarily unavailable.|PSA 官方查詢暫時無法使用。
已扫入|Scanned|已掃描
扫码入库|Scan into inventory|掃描入庫
重置演示|Reset demo|重設示範
关闭|Close|關閉
评级卡详情|Graded card details|鑑定卡詳情
证书|Cert no.|證書
柜面显示|Label price|櫃位顯示價
定价规则|Pricing rule|定價規則
同版同评级、同币种的成交创新高，按此规则自动上调。|Sales in the same edition, grade and currency trigger an automatic price increase when they reach a new high.|相同版本、評級及幣別的成交價創新高時，系統會按此規則自動調高售價。
设置溢价 / 折扣|Set premium / discount|設定溢價／折扣
直接改价|Edit price|更改售價
近期模拟成交|Recent simulated sales|近期模擬成交
模拟新成交|Simulate new sale|模擬新成交
设置定价规则|Set pricing rule|設定定價規則
修改门店售价|Edit shop price|更改店舖售價
相对成交价的调整比例（%）|Adjustment to sale price (%)|相對成交價的調整幅度（%）
新售价（元）|New price (HK$)|新售價（港元）
填 10 表示溢价 10%，填 −10 表示九折。保存后用于计算建议价和下一次创新高调价。|Enter 10 for a 10% premium or −10 for a 10% discount. This sets the suggested price and the next automatic increase.|輸入 10 代表溢價 10%，輸入 −10 代表九折。儲存後會用於計算建議售價及下次創新高時的自動調價。
确认后立即写入门店库存，并更新该卡的价签任务。|Saving updates the inventory price. Electronic labels update immediately.|儲存後會更新庫存售價，電子價錢牌會即時同步。
取消|Cancel|取消
确认保存|Save|儲存
模拟一笔成交|Simulate a sale|模擬一宗成交
选择库存卡|Choose an inventory card|選擇庫存卡
30 日最高|30-day high|30 日最高
快速填入成交价|Quick sale price|快速填入成交價
创新高|New high|創新高
下跌|Price drop|下跌
成交金额（元）|Sale amount (HK$)|成交金額（港元）
成交评级|Sale grade|成交卡評級
示例行情只影响本机的门店库存。|Simulated sales affect inventory on this device only.|模擬成交只會影響此裝置的店舖庫存。
录入模拟成交|Record sale|記錄模擬成交
用演示码载入评级盒卡档，也可直接输入证书编号。|Load a sample slab using a demo code or enter its cert number.|使用示範碼載入鑑定卡資料，或直接輸入證書編號。
证书编号|Cert number|證書編號
例如 DEMO-10005|e.g. DEMO-10005|例如 DEMO-10005
扫新卡演示码|Scan new demo card|掃描新卡示範碼
扫已有库存|Scan existing card|掃描現有庫存
识别卡档|Find card|查找卡牌資料
已定位原库存，没有重复入库|Existing card found in inventory|已找到現有庫存，並無重複加入
未找到演示卡档，请选择“扫新卡演示码”。|No demo record found. Select “Scan new demo card”.|找不到示範卡資料，請選擇「掃描新卡示範碼」。
确认评级卡入库|Add graded card|確認鑑定卡入庫
初始售价（元）|Initial price (HK$)|初始售價（港元）
保存入库|Add to inventory|儲存至庫存
请输入大于 −100 且不超过 1000 的比例。|Enter a percentage above −100 and up to 1,000.|請輸入大於 −100 而不超過 1,000 的百分比。
请输入大于 0 且小于一亿元的金额。|Enter an amount above HK$0 and below HK$100 million.|請輸入大於零而少於一億港元的金額。
评级不同，库存行情与售价均未改变|Different grade. Market and shop prices are unchanged.|評級不同，庫存行情及售價維持原值。
30 日成交创新高自动调价|Automatic increase after a 30-day high|30 日成交價創新高，自動調價
成交创新高，店价已调至|New high. Shop price raised to|成交價創新高，店舖售價已調高至
已发送跌价提醒，店价仍为|Price drop flagged. Shop price remains|已發出跌價提示，店舖售價維持
已加入待审队列，店价保持|Added to review. Shop price remains|已加入待審清單，店舖售價維持
已更新可比成交记录|Comparable sale recorded|已更新可比成交紀錄
修改|Edit|修改
保留|Keep|保留
同意|Accept|接受
请切换至老板身份审价|Switch to Owner to review prices|請切換至店主身份審價
已移除|Removed|已移除
新建收卡清单？|Start a new intake list?|新增收卡清單？
确认后将清空本次清单，开始扫描下一批评级卡。|Starting a new list clears this batch so you can scan the next one.|確認後會清空本次清單，便可掃描下一批鑑定卡。
老板同意建议价|Owner accepted the suggested price|店主已接受建議售價
老板保留原价|Owner kept the price at|店主保留原價
已采用建议价|Suggested price applied|已採用建議售價
已保留原价|Original price kept|已保留原價
定价规则调整为|Pricing adjustment set to|定價調整幅度已設為
老板手动改价|Owner edited the price|店主手動改價
已保存|Saved|已儲存
请输入柜位。|Enter a display slot.|請輸入櫃位。
扫码入库，柜位|Added to inventory at|已掃描入庫，櫃位
，售价| at|，售價
已加入门店库存|Added to inventory|已加入店舖庫存
店员已确认纸签|Staff confirmed the paper label at|店員已確認紙本價錢牌為
重置本机演示？|Reset the demo on this device?|重設此裝置的示範資料？
库存、规则、价签和操作记录将恢复到演示初始值。|Inventory, pricing rules, labels and activity will return to their initial demo values.|庫存、定價規則、價錢牌及操作紀錄將回復至示範初始值。
确认重置|Reset|確認重設
已恢复演示数据|Demo data restored|已還原示範資料
证书编号格式无效。|Invalid cert number format.|證書編號格式無效。
本站尚未配置 PSA 官方查询凭证，可打开 PSA 官网查证。|PSA lookup is not configured. Verify the cert on the PSA website.|本站尚未設定 PSA 官方查詢憑證，可到 PSA 官網查證。
PSA 查询暂不可用，请稍后重试。|PSA lookup is temporarily unavailable. Please try again later.|PSA 查詢暫時無法使用，請稍後再試。
PSA 未返回匹配的证书记录。|PSA did not return a matching cert.|PSA 找不到相符的證書紀錄。
未能确认此记录为 PSA 评级卡，已跳过。|Skipped. This record could not be verified as a PSA graded card.|未能確認此紀錄為 PSA 鑑定卡，已略過。
PSA 查询超时或返回异常，请重试。|PSA lookup timed out or returned an error. Please try again.|PSA 查詢逾時或回應異常，請再試。
Failed to fetch|Could not reach PSA lookup. Please try again.|無法連接 PSA 查詢服務，請再試。
Load failed|Could not reach PSA lookup. Please try again.|無法連接 PSA 查詢服務，請再試。
NetworkError when attempting to fetch resource.|Could not reach PSA lookup. Please try again.|無法連接 PSA 查詢服務，請再試。
，与库存评级不同，已跳过。|. Skipped because the grade differs from the inventory card.|，與庫存卡的評級不同，已略過。
 成交 | sold for | 成交 
 改为 | → | 改為 
，保留 |; price kept at |，保留 
`.trim().split("\n").map(row => row.split("|"));
  const dictionary = new Map(messages.map(([key, english, hongKong]) => [key, [english, hongKong]]));
  const escaped = [...dictionary.keys()].sort((a, b) => b.length - a.length)
    .map(key => key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  const phrases = new RegExp(escaped.join("|"), "g");
  function translate(text, lang) {
    const hk = lang === "zh-HK", index = hk ? 1 : 0;
    if (!text || typeof text !== "string") return text;
    const exact = dictionary.get(text);
    if (exact) return exact[index];
    if (!/[\u3400-\u9fff]/.test(text)) return text;
    const count = text.match(/^(\d+) 张(在柜)?$/);
    if (count) {
      if (hk) return count[1] + (count[2] ? " 張在櫃" : " 張");
      return count[1] + (count[1] === "1" ? " card" : " cards") + (count[2] ? " on display" : "");
    }
    const coverage = text.match(/^共 (\d+) 张，已估 (\d+) 张。合计仅包含有参考价的卡。$/);
    if (coverage) return hk ? `共 ${coverage[1]} 張，當中 ${coverage[2]} 張有參考價。總額只計入有參考價的卡。` :
      `${coverage[2]} of ${coverage[1]} priced. The total includes only cards with a reference price.`;
    const summary = text.match(/^最近成交 (.+?)（(.+?)），定价调整 (.+?)。$/);
    if (summary) return hk ? `最近成交 ${summary[1]}（${summary[2]}），定價調整 ${summary[3]}。` :
      `Last sale ${summary[1]} (${summary[2]}). Pricing adjustment ${summary[3]}.`;
    let result = text.replace(phrases, phrase => dictionary.get(phrase)[index]);
    if (!hk) result = result.replaceAll("，", ", ").replaceAll("。", ".").replaceAll("　", " ");
    return result;
  }
  return { translate };
})();
