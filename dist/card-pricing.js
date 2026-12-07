function marketFigure(c,field){
  const change=CounterPrices.change(c);
  const isChange=field==="change";
  const cls=isChange?(change<0?"stock-loss":change>0?"stock-gain":""):(CounterPrices.latest(c)==null?"lookup-state":"");
  const value=isChange?formatStockChange(change):CounterPrices.lookupText(c);
  return '<span data-market-field="'+field+'" data-market-card="'+esc(c.id)+'" class="'+cls+'">'+value+'</span>';
}
function formatStockChange(change){
  if(!Number.isFinite(change))return "—";
  return (change>0?"▲ ":change<0?"▼ ":"")+pct(change);
}
function stockSaleRows(c){
  const rows=CounterPrices.sales(c);
  if(!rows.length)return '<li><span>'+esc(CounterPrices.lookupText(c))+'</span></li>';
  return rows.map(r=>'<li><span>'+esc(r.date)+' · eBay</span><b>'+money(r.hkd)+'</b></li>').join('');
}
function stockDetails(c){
  const prices=[['门店售价','<span id="detail-shop-price">'+money(c.price)+'</span>'],['最近成交','<span id="stock-last-sale">'+marketFigure(c,"latest")+'</span>'],[dual('Change','升跌幅'),marketFigure(c,'change')],['柜面显示','<span id="detail-label-price">'+money(c.shown)+'</span>']];
  const actions=role==='老板'?button("设置溢价 / 折扣","rule:"+c.id)+button("直接改价","edit:"+c.id,"primary"):"";
  modal(realCard(c)?dual("Card details","卡牌詳情"):"评级卡详情",
    '<div class="detailpic">'+thumbnail(c)+'<div><h3>'+esc(c.name)+' '+badge(c)+'</h3><p class="sub">'+(realCard(c)?'':'英版 · ')+esc(series(c))+' · '+esc(cardNumber(c))+' · '+esc(c.loc)+'</p><p class="sub">'+esc(identityText(c))+(c.cert?' · '+esc(c.cert):'')+'</p></div></div>'+
    '<div class="details">'+prices.map(([label,value])=>'<div><small class="sub">'+label+'</small><b>'+value+'</b></div>').join('')+'</div>'+
    '<div class="cardtitle"><b>定价规则</b><span class="pill">'+pct(c.markup)+'</span></div><p class="smallnote">'+(realCard(c)?dual('When a matching eBay sale rises against the previous sale day, the shop price increases if the adjusted price is higher.','同款 eBay 港幣成交價較上一個成交日上升時，若按此規則計算的新價高於店價，系統會自動調高店價。'):'同版同评级、同币种的成交创新高，按此规则自动上调。')+'</p><div class="actions">'+actions+(typeof SlabMarket!=='undefined'?button(dual('Sale history','查詢成交'),'market:'+c.id):'')+'</div>'+
    '<h3 style="margin-top:20px">'+dual("Recent sales","近期成交")+'</h3><ul class="sales" id="stock-ebay-sales">'+stockSaleRows(c)+'</ul>'+
    (realCard(c)?'':button("模拟新成交","simulate:"+c.id,"fullwidth","play")),"detail",c.id);
}
function reviewPriceModal(c){
  const methods=[["fixed","Enter price","直接改價"],["premium","Premium","溢價"],["discount","Discount","折扣"]];
  const options=methods.map(([v,en,hk])=>'<option value="'+v+'">'+dual(en,hk)+'</option>').join("");
  modal(dual("Edit review price","修改審價"),`
    <b>${esc(translate(c.name))} · ${esc(c.grade)}</b>
    <p class="sub">最近成交 ${money(latest(c))} · 当前售价 ${money(c.price)}</p>
    <label for="review-method">${dual("Pricing method","定價方式")}</label>
    <select id="review-method" class="field">${options}</select>
    <div id="review-fixed">
      <label for="amount">新售价（元）</label>
      <input class="field" id="amount" type="number" step="0.01" value="${suggested(c)}">
    </div>
    <div id="review-percent" hidden>
      <label for="review-rate">${dual("Percentage of last sale (%)","最近成交價的調整幅度（%）")}</label>
      <input class="field" id="review-rate" type="number" inputmode="decimal" min="0" step="0.01" value="${Math.abs(c.markup)}">
      <p class="quote-preview"><span>建议售价</span><strong id="review-preview" aria-live="polite"></strong></p>
      <p class="smallnote">${dual("Saving updates the shop price and keeps this rule for future reviews.","儲存後會更新店舖售價，並沿用此比例計算日後的建議售價。")}</p>
    </div>
    <div class="actions">${button("取消","close")}${button("确认保存","saveprice:"+c.id,"primary")}</div>`,"reviewEdit",c.id);
  function refresh(){
    const percent=$("#review-method").value!=="fixed";
    $("#review-fixed").hidden=percent;
    $("#review-percent").hidden=!percent;
    const quote=reviewQuote(c);
    $("#review-preview").textContent=quote?money(quote.price):"—";
    $(".modal .primary").dataset.act=(percent?"applyReviewRate:":"saveprice:")+c.id;
    error("");
  }
  $("#review-method").onchange=refresh;
  $("#review-rate").oninput=refresh;
  refresh();
}
function reviewQuote(c){
  const field=$("#review-rate");
  if(!field.value.trim() || !field.validity.valid)return null;
  const magnitude=field.valueAsNumber;
  const rate=$("#review-method").value==="discount"?-magnitude:magnitude;
  if(!Number.isFinite(rate)||rate<=-100||rate>1000)return null;
  return {rate,price:suggested({...c,markup:rate})};
}
function applyReviewRate(c){
  if(role!=="老板"||dialog!=="reviewEdit"||detailId!==c?.id||!pendingReview(c))return false;
  const quote=reviewQuote(c);
  if(!quote){
    error($("#review-method").value==="discount"
      ?dual("Enter a discount from 0% to 99.99%, with up to two decimals.","請輸入 0% 至 99.99% 的折扣幅度，最多兩位小數。")
      :dual("Enter a premium from 0% to 1,000%, with up to two decimals.","請輸入 0% 至 1,000% 的溢價幅度，最多兩位小數。"));
    return false;
  }
  if(quote.price<=0||quote.price>99999999){error("请输入大于 0 且小于一亿元的金额。");return false}
  if(c.markup!==quote.rate)activity(c.name+" · 定价规则调整为 "+pct(quote.rate));
  c.markup=quote.rate;
  reprice(c,quote.price,"老板同意建议价");
  toast("已保存");
  return true;
}
