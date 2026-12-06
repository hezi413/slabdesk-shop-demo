"use strict";
function readSoldPage(){
  // Reads rendered search cards only. No cookie, storage, profile, account or hidden API access.
  const current=new URL(location.href);
  if(current.origin!=="https://www.ebay.com"||current.pathname!=="/sch/i.html")return {error:"页面不在成交搜索路径，已停止"};
  const content=document.body.innerText;
  if(/pardon our interruption|please verify yourself|checking your browser|sign in to your account|too many requests|rate limit exceeded|access denied|temporarily blocked/i.test(content))return {error:"登录、安全验证或限流：已暂停，不自动重试"};
  if(new URL(location.href).searchParams.get("LH_Sold")!=="1")return {error:"未确认成交筛选"};
  const items=[];
  const heading=document.querySelector('#srp-results-heading, .srp-controls__count-heading')?.innerText||'';
  const count=heading.match(/([\d,]+)\s+results?\b/i);
  const meta={result_count:count?Number(count[1].replaceAll(',','')):null,related_results:/results matching fewer words|results for fewer words|fewer words|no exact matches/i.test(content)};
  for(const card of document.querySelectorAll('li.s-card[id^="item"], li.s-item')){
    const text=card.innerText;
    const link=card.querySelector('a[href*="/itm/"]');
    const item_id=link?.href.match(/\/itm\/(?:[^/?]+\/)?(\d{9,15})/)?.[1];
    const date=text.match(/Sold\s+([A-Za-z]{3}\s+\d{1,2},?\s+\d{4})/)?.[1];
    const title=card.querySelector('.s-card__title .su-styled-text, .s-item__title')?.innerText?.replace(/Opens in a new window or tab/g,'').trim();
    const rawPrice=card.querySelector('.s-card__price, .s-item__price')?.innerText.trim()||"";
    const price=rawPrice.match(/^(US\s*\$|USD|HKD|HK\s*\$)\s*([\d,]+(?:\.\d{2})?)$/);
    // Bare $ is ambiguous; never assume USD. HKD conversion quotes stay pending verification.
    if(!item_id||!date||!title||!price)continue;
    const soldDate=new Date(date+' 00:00:00 GMT');if(!Number.isFinite(soldDate.getTime()))continue;
    const currency=/^HK/.test(price[1])?'HKD':'USD';
    const bidMatch=text.match(/\b(\d[\d,]*)\s+bids?\b/i);
    const best_offer=/best\s+offer|offer\s+accepted/i.test(text);
    const bids=bidMatch?Number(bidMatch[1].replaceAll(',','')):0;
    const sale_format=bids>0?'auction':/buy it now/i.test(text)?'fixed':'unknown';
    const ship=text.match(/\+\s*(HKD|HK\s*\$|US\s*\$|USD)\s*([\d,]+(?:\.\d{2})?)\s*(?:delivery|shipping)/i);
    const shipping_cost=ship?Number(ship[2].replaceAll(',','')):/free (?:delivery|shipping)/i.test(text)?0:null;
    items.push({item_id,title,price:Number(price[2].replaceAll(',','')),currency,last_sold:soldDate.toISOString(),price_confirmed:false,price_basis:currency==='HKD'?'displayed_conversion':'item_price',evidence_version:2,sale_format,bids,best_offer,shipping_cost});
    if(items.length===60)break;
  }
  return items.length?{items,meta}:{error:"未读到可验证的成交卡片；可能为登录、拦截、空结果或页面变更，已停止"};
}
chrome.runtime.onMessage.addListener((message,sender,reply)=>{
  if(sender.id!==chrome.runtime.id)return;
  if(message?.type==='match-sold-page'){reply({matched:location.href===message.url});return}
  if(message?.type!=="read-sold-page")return;
  reply(readSoldPage());
});
