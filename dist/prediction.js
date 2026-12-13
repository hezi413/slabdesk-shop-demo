"use strict";
const SlabPrediction = (() => {
  const M=PredictionModel;
  const t=(zh,en)=>dual(en,zh);
  const storageKey="slabpilot.prediction.v1";
  const get=(key,fallback)=>{try{return JSON.parse(localStorage.getItem(key))??fallback}catch{return fallback}};
  function put(key,v){
    try{localStorage.setItem(key,JSON.stringify(v))}catch{toast(t("此瀏覽器無法保存偏好","Could not save preferences"))}
  }
  const saved=get(storageKey,{});
  const valid=p=>p&&["player","shop"].includes(p.type)&&["collect","turn","profit"].includes(p.goal)&&
    ["quick","balanced","ride"].includes(p.style)&&[p.budget,p.cap].every(x=>Number.isFinite(x)&&x>=1&&x<=999999999)&&
    Number.isFinite(p.min)&&p.min>=0&&p.min<=p.cap&&Array.isArray(p.interests)&&Array.isArray(p.grades)&&typeof p.keywords==="string";
  let profile=valid(saved)?saved:M.defaults;
  let days=30, selected="", expanded=false, live=false, focusCard, boards;
  const labels=()=>({
    player:t("個人","Individual"),profit:t("投資增值","Growth"),
    collect:t("收藏優先","Collect first"),turn:t("快速周轉","Turnover"),
    quick:t("有賺就賣","Take gains early"),balanced:t("分段止賺","Scale out"),ride:t("追高點","Ride the trend"),
    keep:t("保留收藏","Keep"),reduce:t("減持","Reduce"),hold:t("續持","Hold"),exit:t("周轉賣出","Rotate"),
    take:t("止賺","Take profit"),missing:t("待成交資料","Awaiting sales"),old:t("需更新行情","Refresh prices"),
    fx:t("待換算港幣","HKD rate pending"),cost:t("待填成本","Add cost"),thin:t("可比成交不足","Too few dates")
  });
  const label=k=>labels()[k];
  const action=a=>label(a==="profit"?"take":a==="turn"?"exit":a);
  const num=n=>n.toLocaleString("en-US",{maximumFractionDigits:2});
  const cash=n=>"HK$"+num(n);
  const signed=x=>(x>0?"+":"")+x.toFixed(1)+"%";
  const tone=x=>x<0?"pd-down":"pd-up";
  const short=n=>n>=1e6?num(n/1e6)+"M":num(n);
  const name=c=>translate(catalog.find(x=>x[0]===c.art)[1]);
  const number=c=>"#"+catalog.find(x=>x[0]===c.art)[2];
  const grade=c=>c.grade.includes("PSA")?c.grade:t("裸卡 ","Raw ")+c.grade;
  const period=d=>d+t(" 天","D");
  const choice=(key,values,current)=>values.map(([id,title])=>`<button type="button" data-pd="${key}" value="${id}" aria-pressed="${id===current}">${title}</button>`).join("");
  const options=(ids,current)=>ids.map(k=>`<option value="${k}" ${k===current?"selected":""}>${label(k)}</option>`).join("");
  function toolbar(){
    const icon='<svg width="17" height="17" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M2 6h4m4 0h8M2 14h8m4 0h4"/><circle cx="8" cy="6" r="2"/><circle cx="12" cy="14" r="2"/></svg>';
    return `<div class="pd-head">
      <h1>${t("預測與投資建議","Predictions & strategy")}</h1>
      <div class="pd-seg">${choice("source",[["demo",t("示範市場","Demo market")],["stock",t("我的庫存","My inventory")]],live?"stock":"demo")}</div>
      <div class="pd-profile">
        <button class="pd-config" data-pd="settings">${icon} ${t("資產配置與偏好","Budget & interests")}</button>
        ${live?"":`<button class="pd-primary" data-pd="basket">${ico("cards")} ${t("組合方案","Build portfolio")}</button>`}
      </div>
    </div>
    <div class="pd-summary">
      <b>${profile.type==="shop"?t("卡店","Shop"):label("player")}</b>
      <span>${profile===M.defaults?t("示範預算","Sample budget"):t("可用預算","Budget")} <strong>${cash(profile.budget)}</strong></span>
      <span>${t("單張預算","Per card")} <strong>${cash(profile.min)} – ${num(profile.cap)}</strong></span>
      <button data-pd="settings">${t("買卡興趣","Interests")} · ${interestSummary()} ✎</button>
      <span>${label(profile.goal)}</span><span>${label(profile.style)}</span>
      ${live?"":`<div class="pd-horizon">${t("預測期","Outlook")} <div class="pd-seg">${choice("days",[7,30,90].map(d=>[d,period(d)]),days)}</div></div>`}
    </div>`;
  }
  function spark(c){
    const lo=Math.min(...c.history),span=Math.max(...c.history)-lo||1;
    const points=c.history.map((n,i)=>`${i*3},${29-26*(n-lo)/span}`).join(" ");
    return `<svg aria-hidden="true" class="pd-spark ${tone(c.move)}" viewBox="0 0 90 32"><path d="M0 31 L${points} L90 31Z" fill="currentColor" opacity=".09"/><polyline points="${points}" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/></svg>`;
  }
  function list(owned){
    const all=owned?boards.owned:boards.buys;
    const count=owned?all.filter(c=>M.exiting(c.action)).length:all.length;
    const title=owned?t("持倉賣出建議","Sell review"):t("近期買入機會","Buy opportunities");
    return `<section class="pd-panel pd-list">
      <div class="pd-heading"><h2><span class="${owned?"pd-down":"pd-up"}">${owned?"↘":"↗"}</span> ${title} <small>${count}</small></h2>
      ${owned?`<span>${t("持有 ","Owned · ")}${all.length}${t(" 張","")}</span>`:all.length>4?`<button data-pd="more">${expanded?t("收起 ↑","Show less ↑"):t("查看全部 ↓","View all ↓")}</button>`:""}</div>
      <div class="pd-grid pd-cols"><span>${t("卡牌 / 評級","Card / grade")}</span><span>${t("現價","Price")} · HKD</span><span>${owned?t("操作","Action"):t("近 30 天","Past 30D")}</span><span>${period(days)}${t("預測"," est.")}</span></div>
      ${all.length?all.slice(0,owned||expanded?all.length:4).map(c=>`<button class="pd-grid pd-row" data-pd="card" value="${c.id}" aria-pressed="${selected===c.id}">
        <span class="pd-card"><img src="${c.art}.png" alt=""><span><b>${name(c)}</b><small>${number(c)} · ${grade(c)}</small></span></span>
        <b>${short(c.price)}</b>${owned?`<span class="pd-action ${M.exiting(c.action)?"pd-exit":""}">${action(c.action)}</span>`:spark(c)}
        <b class="${tone(c.change)}">${signed(c.change)}</b>
      </button>`).join(""):`<p class="pd-empty">${owned?t("未持有示範卡。切換至「我的庫存」查看已入庫的卡。","No demo cards held. See My inventory for your own cards."):t("示範市場暫無符合預算及興趣的卡款，可調整偏好或保留資金。","No demo cards match your budget and interests. Adjust preferences or hold cash.")}</p>`}
    </section>`;
  }
  function chart(c){
    const w=660,last=434,end=582;
    const hi=Math.max(c.high,...c.history),lo=Math.min(c.low,...c.history);
    const y=v=>16+134*(hi-v)/(hi-lo||1);
    const xy=c.history.map((v,i)=>`${i*last/30},${y(v)}`).join(" ");
    const mid=y(c.price),target=y(c.target);
    const date=i=>{const d=new Date();d.setDate(d.getDate()+i);return (d.getMonth()+1)+"/"+d.getDate()};
    const volumes=c.volumes.map((v,i)=>{
      const h=32*v/Math.max(...c.volumes);
      return `<rect x="${i*last/30}" y="${196-h}" width="7" height="${h}" fill="${c.history[i]<c.history[i-1]?"#ef7876":"#35d5a6"}" opacity=".42"/>`;
    }).join("");
    return `<div class="pd-legend"><span>${t("歷史成交","Sales")}</span><span>${t("預測走勢","Forecast")}</span><span>${t("情境區間","Scenario range")}</span><span>${t("成交量","Volume")}</span>
      <button data-pd="method">${t("預測依據","Method")} ⓘ</button></div>
      <div class="pd-chart">
      <svg viewBox="0 0 ${w} 222" role="img" aria-label="${t("過去 30 天走勢及預測區間","30 days of prices and forecast range")}">
        <defs><linearGradient id="pd-fill" x2="0" y2="1"><stop stop-color="#47bbff" stop-opacity=".27"/><stop offset="1" stop-color="#47bbff" stop-opacity=".01"/></linearGradient></defs>
        ${[0,1,2,3,4].map(i=>`<path d="M0 ${16+i*33.5} H${end}" stroke="#303743" stroke-dasharray="3 4"/><text x="659" y="${20+i*33.5}" text-anchor="end">${short(Math.round((hi-(hi-lo)*i/4)*10)/10)}</text>`).join("")}
        <path d="M0 154 L${xy} L${last} 154Z" fill="url(#pd-fill)"/>
        <polyline points="${xy}" fill="none" stroke="#59baff" stroke-width="2.5" stroke-linejoin="round"/>
        <path d="M${last} 0V198" stroke="#8390a5" stroke-dasharray="3 4"/>
        <path d="M${last} ${mid} Q506 ${mid+(y(c.high)-mid)*.68} ${end} ${y(c.high)} V${y(c.low)} Q506 ${mid+(y(c.low)-mid)*.68} ${last} ${mid}" fill="#ffb840" opacity=".18"/>
        <path d="M${last} ${mid}L${end} ${target}" stroke="#ffb840" stroke-dasharray="6 4" stroke-width="2.5"/>
        <circle cx="${last}" cy="${mid}" r="4" fill="#59baff" stroke="#fff"/><circle cx="${end}" cy="${target}" r="4.5" fill="#ffb840"/>
        ${volumes}
        ${[-30,-20,-10,0,days].map(i=>`<text x="${i>0?end:last*(i+30)/30}" y="217" text-anchor="${i===-30?"start":"middle"}">${i===0?t("今天","Today"):date(i)}</text>`).join("")}
        <line id="pd-cursor" x1="0" x2="0" y1="0" y2="196" stroke="#abbaca" visibility="hidden"/>
      </svg><output hidden></output></div>`;
  }
  function factors(c){
    const metrics=[
      [t("30 天漲跌","30D change"),signed(c.move),tone(c.move)],
      [t("周成交量","Weekly sales"),`${c.volume} <small class="${tone(c.demand)}">${signed(c.demand)}</small>`,""],
      [t("周放盤變化","Listings · 7D"),signed(c.supply),tone(-c.supply)],
      [t("日波動率","Daily volatility"),c.volatility.toFixed(1)+"%",""]
    ];
    return `<div class="pd-metrics">${metrics.map(([title,v,cl])=>`<div>${title}<b class="${cl}">${v}</b></div>`).join("")}</div>`;
  }
  const points=n=>(n>0?"+":"")+n.toFixed(1)+t(" 個百分點"," pp");
  function driverRows(c){
    const s=c.inputs;
    const issue=({
      retired:t("已停印","Out of print"),
      promo:t("限定贈卡","Limited promo"),
      abundant:t("流通充足","Ample supply")
    })[s.issue];
    const event=({
      cooling:t("熱度回落","Cooling buzz"),
      collab:t("聯名升溫","Collab buzz"),
      none:t("無事件","No event")
    })[s.event];
    const demand=s.play>0?t("對戰需求升溫","More play demand"):s.play<0?t("對戰需求降溫","Less play demand"):t("收藏為主","Collector-led");
    const appeal=s.character<0?t("受眾較小","Niche appeal"):s.artist>0?t("角色與畫師加成","Art & character"):t("角色加成","Character pull");
    return [
      ["scarcity",t("稀缺性","Scarcity"),issue,"M3 8l4-5h10l4 5-9 13z M3 8h18M9 8l3 13 3-13-3-5z",
        t(`此情境假設該版本${issue}，並按卡況與評級估算稀缺程度。若再版或高分卡大量出現，需重新評估。`,`Assume ${issue.toLowerCase()} for this edition. Grade and condition scale the effect. Reprints or more high-grade copies could change it.`)],
      ["appeal",t("IP 與角色","IP & character"),appeal,"M12 2l3 6 7 1-5 5 1 7-6-3-6 3 1-7-5-5 7-1z",
        t(`假設${name(c)}的角色受眾${s.character<0?"較小":"較廣"}，${s.artist?"插畫另有收藏溢價":"未計額外畫師溢價"}。`,`Assume ${s.character<0?"niche":"broad"} interest in ${name(c)} ${s.artist?"plus a premium for the artwork":"with no extra artist premium"}.`)],
      ["demand",t("對戰與收藏","Play & collecting"),demand,"M4 21v-6h3v6z M11 21V11h3v10z M18 21V7h3v14z M3 10l6-4 4 1 6-5 M15 2h4v4",
        s.play===0?t("假設買家以收藏為主。對戰需求按零計，收藏情懷在較長預測期的影響較大。","Assume collectors drive demand. Play contributes zero. Nostalgia carries more weight over longer horizons."):
        t(`假設${demand}，另有少量收藏需求。對戰環境變化對短期的影響較大。`,`Assume ${demand.toLowerCase()} and modest collector interest. Metagame changes weigh more in the short term.`)],
      ["event",t("外部事件","Events"),event,"M3 9h5l10-5v15L8 14H3z M8 9v5l2 7H6l-2-7 M21 8l1-1M21 12h2M21 16l1 1",
        s.shock===0?t("本情境沒有設定事件衝擊。","No external shock is assumed."):
        t(`假設${event}，短期價格${s.shock>0?"受推動":"承壓"}，預測區間加寬。此影響隨時間減弱。`,`Assume ${event.toLowerCase()} ${s.shock>0?"lifts":"weighs on"} prices and widens the range. The effect fades over time.`)]
    ];
  }
  function driverPanel(c){
    return `<div class="pd-drivers">
      <div class="pd-breakdown"><b>${t("四大因子","Four drivers")} · ${t("模擬","Demo")}</b>
        <span>${t("量價基準","Baseline")} ${signed(c.baseline)} <strong class="${tone(c.adjustment)}">${points(c.adjustment)}</strong> → ${signed(c.change)}</span>
      </div>
      <div class="pd-driver-grid">${driverRows(c).map(([key,title,desc,path])=>`<button data-pd="method" value="${key}">
        <span><svg aria-hidden="true" viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" stroke-linecap="round"><path d="${path}"/></svg>${title}</span>
        <b class="${c.effects[key]?tone(c.effects[key]):""}">${points(c.effects[key])}</b>
        <small>${desc}</small></button>`).join("")}</div>
    </div>`;
  }
  function rationale(c){
    if(profile.goal==="collect")return t("以收藏為先，優先考慮供應減少、波動較低的版本。","Prioritize scarcer, steadier variants for your collection.");
    if(profile.goal==="turn")return t(`近一周成交 ${c.volume} 張，按成交活躍度安排周轉，避免壓貨。`,`With ${c.volume} sales last week, size stock for turnover and avoid tying up cash.`);
    return (c.demand>0?t("成交量增加","Sales rose"):t("成交量減少","Sales fell"))+
      (c.supply>0?t("，放盤增加。",", and more listings entered the market. "):t("，放盤減少。",", with fewer listings available. "))+
      (profile.style==="quick"?t("扣除費用後有利潤即可考慮賣出。","Consider taking a gain once fees are covered."):
      profile.style==="ride"?t("趨勢未轉弱可續持，留意高位回落。","Follow the trend, watching for a reversal."):
      t("分段止賺，單張到價再決定是否出售。","Take profits in stages or reassess a single card at target."));
  }
  function plan(c){
    const owned=c.cost!=null;
    const collector=profile.goal==="collect";
    const qty=profile.type==="shop"&&!collector?Math.min(Math.floor(profile.budget/c.price),Math.max(1,Math.floor(c.volume*.1))):1;
    const entry=Math.max(profile.min,c.price*(collector ? .95 : profile.style==="quick" ? .97 : 1));
    const goal=profile.style==="quick"?Math.min(c.target,entry*1.05):profile.style==="ride"?c.high:c.target;
    const title=owned?action(c.action):collector?t("等回落再收藏","Collect on a dip"):profile.type==="shop"?t("小批補貨","Restock in a small lot"):profile.style==="quick"?t("回調買入","Buy on a dip"):t("先買一張","Start with one");
    const note=owned?
      (collector?t("收藏優先，短期價格波動不觸發賣出。","Keep for the collection despite short-term price moves."):
      c.action==="profit"?t("已有浮盈，可先核對扣費後的到手價，再考慮止賺。","Check net proceeds against cost before locking in gains."):
      c.action==="reduce"?t("預測偏弱，若要回收資金可考慮減持，可能產生虧損。","Weak outlook. Reducing exposure could free up cash at a loss."):
      c.action==="turn"?t("升值空間有限，可考慮回收資金補貨。","Limited upside. Consider freeing cash for restocking."):
      t("暫未達到你的賣出條件，留意成交量和價格轉向。","Your exit rule has not triggered. Watch volume and price changes.")):rationale(c);
    const stats=owned?[[t("示範成本","Demo cost"),cash(c.cost)],[t("未扣費盈虧","Gross P/L"),signed(c.gain)],[t("參考放售價","Indicative ask"),collector?"—":cash(M.exiting(c.action)?c.price:Math.max(c.cost,c.target))]]:
      [[t("買入上限","Max bid"),cash(entry)],[t("首批數量","First lot"),qty+t(" 張"," ×")],[collector?t("預留資金","Cash left"):t("止賺參考","Exit target"),cash(collector?profile.budget-qty*entry:goal)]];
    return `<section class="pd-panel pd-plan">
      <div class="pd-heading"><h2>${t("個人化建議","Your strategy")}</h2><span>${label(profile.goal)} · ${label(profile.style)}</span></div>
      <div class="pd-advice"><strong class="${owned&&M.exiting(c.action)?"pd-down":"pd-up"}">${title}</strong><p>${note}</p></div>
      <div class="pd-metrics">${stats.map(([k,v])=>`<div>${k}<b>${v}</b></div>`).join("")}</div>
      <p class="pd-risk">${t("風險提示","Risk")} · ${t(`若低於 ${cash(c.low)}，重新檢視成交與供應。情境下限並非保底價。`,`Reassess supply and sales below ${cash(c.low)}. The scenario low is not a floor.`)}</p>
    </section>`;
  }
  function details(c){
    if(!c)return `<div class="pd-panel pd-empty">${t("暫無可分析的卡款。","No eligible cards.")}</div>`;
    return `<section class="pd-panel pd-detail" id="pd-detail">
      <div class="pd-id">
        <img src="${c.art}.png" alt="">
        <div><h2>${name(c)} <small>${grade(c)}</small></h2><p>${c.art==="pikachu"?"SV Black Star Promos":"Base Set"} · ${number(c)}</p>
        <strong>${cash(c.price)}</strong></div>
        <div class="pd-target"><p>${period(days)} ${t("預測價","forecast")}</p><b>${cash(c.target)}</b> <strong class="${tone(c.change)}">${signed(c.change)}</strong>
        <p>${t("區間","Range")} ${cash(c.low)} – ${num(c.high)}</p></div>
      </div>
      ${chart(c)}${factors(c)}${driverPanel(c)}
    </section>${plan(c)}`;
  }
  function demo(){
    const terms=profile.keywords.toLowerCase().split(/[,，、]/).map(s=>s.trim()).filter(Boolean);
    boards=M.boards(state.items,profile,days,c=>{
      if(!terms.length)return true;
      const title=catalog.find(x=>x[0]===c.art)[1];
      const search=[title,SlabLocale.translate(title,"zh-HK"),SlabLocale.translate(title,"en"),number(c),c.grade,
        c.art==="pikachu"?"SV Black Star Promos":"Base Set"].join(" ").toLowerCase();
      return terms.some(word=>search.includes(word));
    });
    focusCard=[...boards.buys,...boards.owned].find(c=>c.id===selected)||boards.buys[0]||boards.owned[0];
    selected=focusCard?.id||"";
    if(boards.buys.indexOf(focusCard)>=4)expanded=true;
    return `<div class="pd-layout">
      <div class="pd-stack">${list(false)}${list(true)}</div>
      <div class="pd-stack pd-right">${details(focusCard)}</div></div>
      <p class="pd-foot">${t("示範市場使用模擬成交、放盤及成本，持倉只計已入庫的示範卡。未扣交易費，預測未經回測。","Simulated sales, listings and costs. Holdings include only demo cards in inventory. Fees excluded. Scenarios are not backtested.")}</p>`;
  }
  const costKey=c=>"slabpilot.cost."+JSON.stringify([c.id,c.cert,c.grade,c.no,c.edition,c.condition]);
  function stockView(){
    const rows=state.items.map((c,i)=>{
      const cost=get(costKey(c),null);
      const ref=typeof SlabMarket==="undefined"?null:SlabMarket.investmentReference(c);
      const result=M.review(ref,cost,profile);
      return {c,i,ref,cost,result};
    }).sort((a,b)=>Number(M.exiting(b.result))-Number(M.exiting(a.result)));
    const count=rows.filter(x=>M.exiting(x.result)).length;
    return `<section class="pd-panel pd-live"><div class="pd-heading"><h2>${t("持倉賣出建議","Sell review")} <small>${count}</small></h2>
      <button data-nav="market">${t("查看行情來源","See market data")} ↗</button></div>
      <p>${t("依據最近兩個可比成交日及自填成本篩選，未扣費。只使用行情服務資料，最近成交須在 14 天內，兩次成交相隔不超過 30 天。","Uses two comparable sale dates and your cost before fees. Requires a current feed, a sale within 14 days and dates no more than 30 days apart.")}</p>
      ${rows.some(r=>r.ref)?"":`<p class="pd-notice">${t("尚未讀取行情服務資料。連接行情後才會篩選賣出機會。","Market data unavailable. Connect the market service to screen for exits.")}</p>`}
      <p>${profile.goal==="collect"?t("收藏優先，預設保留。","Collect first keeps your cards."):t(`浮盈超過 ${M.hurdle(profile)}% 或有浮盈且價格轉跌時，提示止賺。`,`Review profits above ${M.hurdle(profile)}% or a pullback while in profit.`)}
      ${t("成本只存在此瀏覽器。","Costs stay in this browser.")}</p>
      ${rows.map(({c,i,ref,cost,result})=>{
        const s=ref?.summary, price=ref?.hkd>0?cash(ref.hkd):s?.current>0?esc(s.currency)+" "+num(s.current):"—";
        const change=Number.isFinite(s?.change)?signed(s.change):"—";
        const gain=cost>0&&ref?.hkd>0?signed((ref.hkd/cost-1)*100):"—";
        return `<div class="pd-stockrow">
          <span class="pd-card">${thumbnail(c)}<span><b>${esc(translate(c.name))}</b><small>${esc(c.grade)} · ${esc(c.loc)} · ${esc(cardNumber(c))}</small></span></span>
          <span>${esc(s?.current_date||t("成交參考","Reference"))}<b>${price}</b></span>
          <span>${t("較上次","Change")}<b>${change}</b></span>
          <button data-pd="cost" value="${i}">${t("成本","Cost")}<b>${cost>0?cash(cost):t("填寫","Add")} ✎</b></button>
          <span>${t("浮動盈虧","Gross P/L")}<b>${gain}</b></span>
          <strong class="${M.exiting(result)?"pd-down":""}">${action(result)}</strong>
          <button data-pd="market" value="${i}">${t("核對","Review")} ↗</button>
        </div>`;
      }).join("")||`<p class="pd-empty">${t("未有庫存","No cards in inventory")}</p>`}
    </section>`;
  }
  function show(){
    $("#app").innerHTML=`<div class="pd" data-literal>${toolbar()}${live?stockView():demo()}</div>`;
    const graph=$(".pd-chart");
    if(!graph)return;
    const out=graph.querySelector("output"),cursor=graph.querySelector("line");
    graph.onpointermove=e=>{
      const x=(e.clientX-graph.getBoundingClientRect().left)/graph.clientWidth*660;
      const i=Math.max(0,Math.round(x/434*30)),c=focusCard;
      const px=i>30?582:i*434/30;
      cursor.setAttribute("x1",px);cursor.setAttribute("x2",px);cursor.setAttribute("visibility","visible");
      out.hidden=false;
      const d=new Date();d.setDate(d.getDate()+(i>30?days:i-30));
      out.textContent=d.toLocaleDateString(language)+" · "+(i>30?t("預測 ","Forecast ")+cash(c.target):cash(c.history[i])+" · "+c.volumes[i]+t(" 筆"," sales"));
      out.style.left=Math.max(0,Math.min(graph.clientWidth-out.offsetWidth,px/660*graph.clientWidth+6))+"px";
    };
    graph.onpointerleave=()=>{out.hidden=true;cursor.setAttribute("visibility","hidden")};
  }
  function availableInterests(){
    return {
      interests:catalog.map(([id,title])=>[id,translate(title)]),
      grades:[["raw",t("裸卡","Raw")],["PSA 8","PSA 8"],["PSA 9","PSA 9"]]
    };
  }
  function interestSummary(){
    const parts=Object.entries(availableInterests()).flatMap(([key,list])=>
      list.filter(([id])=>profile[key].includes(id)).map(([,title])=>title));
    if(profile.keywords)parts.unshift(esc(profile.keywords.slice(0,22)));
    return parts.length?parts[0]+(parts.length>1?` +${parts.length-1}`:""):t("不限","Any");
  }
  function settings(){
    const field=(title,html)=>`<label>${title}${html}</label>`;
    const select=(title,k,ids)=>field(title,`<select name="${k}">${options(ids,profile[k])}</select>`);
    const amount=(title,k)=>field(title,`<input name="${k}" required type="number" min="${k==="min"?0:1}" max="999999999" step=".01" value="${profile[k]}">`);
    const chips=(k,title)=>`<fieldset><legend>${title}</legend>${availableInterests()[k].map(([id,text])=>
      `<label><input type="checkbox" name="${k}" value="${id}" ${profile[k].includes(id)?"checked":""}>${text}</label>`).join("")}</fieldset>`;
    modal(t("資產配置與買卡偏好","Budget & buying interests"),`<form class="pd-form pd-settings" data-literal>
      ${field(t("用於","Buying for"),`<select name="type"><option value="player" ${profile.type==="player"?"selected":""}>${label("player")}</option><option value="shop" ${profile.type==="shop"?"selected":""}>${t("卡店","Shop")}</option></select>`)}
      ${amount(t("總預算 · HKD","Total budget · HKD"),"budget")}
      ${amount(t("單張最低價 · HKD","Min per card · HKD"),"min")}
      ${amount(t("單張最高價 · HKD","Max per card · HKD"),"cap")}
      <label class="pd-keywords">${t("買卡興趣 · 卡名、系列或卡號","Interests · name, set or card number")}<input name="keywords" maxlength="100" placeholder="${t("例如 皮卡丘、噴火龍、Base Set","e.g. Pikachu, Charizard, Base Set")}" value="${esc(profile.keywords)}"></label>
      ${chips("interests",t("感興趣的卡牌","Cards of interest"))}
      ${chips("grades",t("想買的卡況或評級","Condition or grade"))}
      <p>${t("關鍵字用逗號分隔，卡牌及評級可多選。每欄留空即不限，只篩選買入機會。","Separate keywords with commas. Filters combine for purchases only. Leave blank for all.")}</p>
      ${select(t("主要目的","Goal"),"goal",["profit","collect","turn"])}
      ${select(t("賣出習慣","Exit style"),"style",["quick","balanced","ride"])}
      <p>${t("個人每款先買一張。卡店會按預算和成交量建議補貨量。設定只存在此瀏覽器。","Individuals start with one per variant. Shops can restock based on budget and volume. Saved only in this browser.")}</p>
      <button class="pd-primary">${t("儲存並更新建議","Save & update suggestions")}</button>
    </form>`,"pdSettings");
    $(".pd-form").onsubmit=e=>{
      e.preventDefault();
      const data=new FormData(e.target);
      const p=Object.fromEntries(data);
      for(const k of ["budget","min","cap"])p[k]=Number(p[k]);
      for(const k of ["interests","grades"])p[k]=data.getAll(k);
      if(p.min>p.cap)return error(t("單張最低價不可高於最高價。","Minimum price cannot exceed maximum price."));
      if(p.min>p.budget)return error(t("單張最低價不可高於總預算。","Minimum price exceeds total budget."));
      if(!valid(p))return;
      closeModal();apply(p);
    };
  }
  function costForm(c){
    const prev=get(costKey(c),null);
    modal(t("持倉成本","Acquisition cost"),`<form class="pd-form" data-literal>
      <label>${esc(translate(c.name))} · ${esc(c.grade)} · HKD<input name="cost" type="number" step=".01" min="0.01" max="999999999" value="${prev>0?Number(prev):""}"></label>
      <p>${t("填入每張實付成本。留空保存可清除。","Enter the price you paid per card. Save a blank field to clear.")}</p>
      <button class="pd-primary">${t("保存","Save")}</button></form>`,"pdCost");
    $(".pd-form").onsubmit=e=>{
      e.preventDefault();put(costKey(c),Number(e.target.cost.value)||null);closeModal();show();
    };
  }
  function portfolio(){
    const modes=[
      ["fit",t("按偏好配置","Profile match"),t("按你的排序，至少留兩成現金。","Your ranking, keeping at least 20% in cash.")],
      ["cautious",t("保守配置","Conservative"),t("先選低波動卡，至少留一半現金。","Lower volatility first, keeping at least half in cash.")],
      ["growth",t("積極配置","Growth"),t("優先考慮預測升幅，可用盡預算。","Highest projected upside first. May use the full budget.")]
    ];
    modal(t("組合方案","Portfolio options"),`<div class="pd-basket" data-literal>
      <p>${t("模擬數據 · 三選一，按現價計算，未扣費。","Simulated alternatives at current prices, before fees.")} ${cash(profile.budget)} · ${period(days)}</p>
      ${modes.map(([mode,title,note])=>{
        const picks=M.allocation(boards.buys,profile,mode);
        const total=picks.reduce((sum,{qty,card})=>sum+qty*card.price,0);
        return `<section><h3>${title}</h3><p>${note}</p>
          ${picks.map(({qty,card})=>`<button data-pd="pick" value="${card.id}">${name(card)} · ${grade(card)} × ${qty}<b>${cash(card.price*qty)} ↗</b></button>`).join("")}
          <strong>${t("投入 ","Spend ")}${cash(total)} · ${t("餘額 ","Left ")}${cash(profile.budget-total)}</strong></section>`;
      }).join("")}</div>`,"pdPortfolio");
  }
  function method(active){
    const c=focusCard;
    modal(t("預測依據","How it works"),`<div class="pd-method" data-literal>
      <h3>${name(c)} · ${grade(c)} · ${period(days)}</h3>
      <p>${t("以下是模擬假設，未核實發行、畫師、賽事或新聞資料。量價基準由近期漲跌、成交量、放盤和波動率計算。","Simulated assumptions. No print runs, artist premiums, tournaments or news have been verified. Momentum, volume, listings and volatility set the baseline.")}</p>
      <div class="pd-breakdown"><b>${t("量價基準","Baseline")} ${signed(c.baseline)}</b> <span>${cash(c.price*(1+c.baseline/100))}</span></div>
      ${driverRows(c).map(([key,title,desc,path,note])=>`<section class="${active===key?"pd-highlight":""}"><div class="pd-breakdown"><b>${title}</b><strong class="${c.effects[key]?tone(c.effects[key]):""}">${points(c.effects[key])}</strong></div><p>${note}</p></section>`).join("")}
      <div class="pd-breakdown"><b>${t("加入四因子後","With drivers")} ${signed(c.change)}</b> <span>${cash(c.target)}</span></div>
      <p>${t("預測期越長、成交越少或波動越大，情境區間越寬。區間未經回測，不代表統計置信度。","Longer horizons, thinner volume and larger swings widen the range. It is not a backtested confidence interval.")}</p>
      <p>${t("偏好只影響排序、數量與賣出條件。賣出榜先列止賺或減持的持倉，其餘列作續持。","Preferences affect ranking, position size and exits. Holdings flagged for review come first.")}</p>
      </div>`,"pdMethod");
  }
  function apply(p){
    profile=p;put(storageKey,p);
    expanded=false;
    if(!focusCard?.cost)selected="";
    show();
  }
  document.addEventListener("click",e=>{
    const b=e.target.closest("[data-pd]");
    if(!b)return;
    const key=b.dataset.pd;
    switch(key){
      case "source":live=b.value==="stock";break;
      case "days":days=Number(b.value);break;
      case "more":expanded=!expanded;if(!expanded&&boards.buys.findIndex(c=>c.id===selected)>=4)selected="";break;
      case "pick":case "card":closeModal();selected=b.value;break;
      case "basket":return portfolio();
      case "method":return method(b.value);
      case "settings":return settings();
      case "cost":return costForm(state.items[Number(b.value)]);
      case "market":return SlabMarket.open(state.items[Number(b.value)].id);
    }
    show();
    const focus=key==="pick"?"card":key;
    document.querySelector(`[data-pd="${focus}"][value="${b.value}"]`)?.focus({preventScroll:true});
    if(["card","pick"].includes(key)&&matchMedia("(max-width:960px)").matches)$("#pd-detail")?.scrollIntoView({block:"start"});
  });
  return {show,showingStock:()=>live,refreshStock(){if(live&&page==="prediction")show()}};
})();
