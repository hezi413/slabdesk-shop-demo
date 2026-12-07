"use strict";
const currencySymbols = {'US$':'USD','HK$':'HKD','AU$':'AUD','A$':'AUD','C$':'CAD','CA$':'CAD','NZ$':'NZD','S$':'SGD','NT$':'TWD','£':'GBP','€':'EUR'};
function readMoney(value){
  const match=value.trim().match(/^([A-Z]{3}|(?:US|HK|AU|A|CA|C|NZ|S|NT)\s*\$|£|€)\s*(\d{1,3}(?:,\d{3})+|\d+)(\.\d{1,3})?$/);
  if(!match)return null;
  const prefix=match[1].replace(/\s/g,'');
  return {currency:currencySymbols[prefix]||prefix,amount:Number(match[2].replaceAll(',','')+(match[3]||''))};
}
function listingPhoto(card,itemId){
  const links=Array.from(card.querySelectorAll?.('a[href*="/itm/"]')||[]);
  const anchors=links.filter(a=>a.href.match(/\/itm\/(?:[^/?]+\/)?(\d{9,15})/)?.[1]===itemId);
  const images=anchors.flatMap(a=>Array.from(a.querySelectorAll('img')));
  const lead=card.querySelector('.s-card__image img, .s-item__image img, .s-card__image-container img, img.s-card__image, .s-card__media img, .su-card-container__media img');
  if(lead)images.push(lead);
  for(const img of images){
    const srcset=[img.srcset,img.getAttribute?.('data-srcset')].filter(Boolean).join(',').split(',').map(s=>s.trim().split(/\s+/)[0]);
    const choices=[];
    for(const value of [...srcset,img.currentSrc,img.src,img.getAttribute?.('data-src')]){
      if(!value)continue;
      let u;try{u=new URL(value,location.href)}catch{continue}
      const match=u.pathname.match(/^\/(?:thumbs\/)?images\/g\/[\w.~-]+\/s-l(\d+)\.(?:jpe?g|webp|png)(?:\.webp)?$/i);
      if(u.origin==='https://i.ebayimg.com'&&match)choices.push({url:u.origin+u.pathname,size:Number(match[1])});
    }
    if(choices.length)return choices.sort((a,b)=>b.size-a.size)[0].url;
  }
}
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
  for(const card of document.querySelectorAll('li.s-card, li.s-item')){
    const text=card.innerText;
    const link=card.querySelector('a[href*="/itm/"]');
    const item_id=link?.href.match(/\/itm\/(?:[^/?]+\/)?(\d{9,15})/)?.[1];
    const date=text.match(/Sold\s+([A-Za-z]{3}\s+\d{1,2},?\s+\d{4})/)?.[1];
    const title=card.querySelector('.s-card__title, .s-item__title')?.innerText?.replace(/Opens in a new window or tab/g,'').trim();
    const priceNode=card.querySelector('.s-card__price, .s-item__price');
    const rawPrice=priceNode?.innerText.trim()||'';
    const crossedOut=priceNode?.matches?.('del,s,.STRIKETHROUGH')||priceNode?.querySelector?.('del,s,.STRIKETHROUGH');
    const accepted=text.match(/^(?:accepted offer(?: price)?|offer accepted (?:at|for))\s*:?\s*([^\n]+)$/im);
    const disclosed=accepted&&readMoney(accepted[1]);
    const price=disclosed||readMoney(rawPrice);
    // A bare currency symbol shared by multiple currencies cannot identify an FX pair.
    if(!item_id||!date||!title||!price)continue;
    const soldDate=new Date(date+' 00:00:00 GMT');if(!Number.isFinite(soldDate.getTime()))continue;
    const currency=price.currency;
    const bidMatch=text.match(/\b(\d[\d,]*)\s+bids?\b/i);
    const best_offer=Boolean(accepted||crossedOut)||/best\s+offer|offer\s+accepted/i.test(text);
    const bids=bidMatch?Number(bidMatch[1].replaceAll(',','')):0;
    const sale_format=disclosed?'offer':bids>0?'auction':/buy it now/i.test(text)?'fixed':'sold';
    const seller_image=listingPhoto(card,item_id);
    items.push({item_id,title,seller_image,price:price.amount,currency,last_sold:soldDate.toISOString(),price_confirmed:false,price_basis:currency==='HKD'?'displayed_conversion':'item_price',evidence_version:3,offer_disclosed:Boolean(disclosed),sale_format,bids,best_offer});
    if(items.length===60)break;
  }
  meta.photo_count=items.filter(item=>item.seller_image).length;
  return items.length?{items,meta}:{error:"未读到可验证的成交卡片；可能为登录、拦截、空结果或页面变更，已停止"};
}
chrome.runtime.onMessage.addListener((message,sender,reply)=>{
  if(sender.id!==chrome.runtime.id)return;
  if(message?.type==='match-sold-page'){reply({matched:location.href===message.url,reader:'0.3.3'});return}
  if(message?.type!=="read-sold-page")return;
  reply(readSoldPage());
});
