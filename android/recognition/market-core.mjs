import {languages} from './languages.mjs';
import {photoProjection,photoIssue} from './sold-photo.mjs';
// Shared-store matching. No prices are seeded here. Only public source records are normalized.
export const BASE='https://sales-history-api.services.fanaticscollect.com/api/v1/pub/sales';
const catalog=[
 ['pikachu','梵高皮卡丘','Pikachu','085','SV Black Star Promos · Grey Felt Hat · English','Pikachu grey felt hat 085'],
 ['charizard','喷火龙','Charizard','004','Base Set · 1st Edition Holo · English','Charizard base set 1st edition'],
 ['blastoise','水箭龟','Blastoise','002','Base Set · 1st Edition Holo · English','Blastoise base set 1st edition'],
 ['mewtwo','超梦','Mewtwo','010','Base Set · 1st Edition Holo · English','Mewtwo base set 1st edition']
];
const escape=s=>s.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
export const shopStart=t=>Math.floor((t+28800000)/86400000)*86400000-28800000;
export const nextDay=t=>shopStart(t)+86400000;
export async function identity(item){
 let name=String(item.name||''),number=String(item.no||item.cardNumber||''),edition=String(item.edition||'');
 const known=catalog.find(c=>c[0]===item.id&&(!edition||languages.one(edition)==='English'))||catalog.find(c=>(name.toLowerCase().includes(c[2].toLowerCase())||name.includes(c[1]))&&number.replace(/^0+/,'').split('/')[0]===c[3].replace(/^0+/,'')&&languages.one(edition)==='English'&&(c[0]==='pikachu'?/felt|gogh|梵高|灰毡/i.test(name+edition):/base set/i.test(edition)&&/1st|first|初版/i.test(edition)));
 let spec=known?{name:known[1],en:known[2],number:known[3],edition:known[4],query:known[5]}:{name,en:name.replace(/[^A-Za-z0-9 .'-]/g,' ').trim(),number,edition};
 const raw=item.kind==='raw';
 spec.group=raw?'raw-'+(item.condition||item.grade):String(item.grade||'').replace(/ /g,'-');
 spec.label=item.kind==='cgc'?({'gem mint':'gem-mint','pristine':'pristine','perfect':'legacy-perfect'}[String(item.designation||'').toLowerCase()]||String(item.designation||'').toLowerCase()):'';
 spec.language=languages.one(spec.edition);
 const issues=languages.identityIssues(spec);
 if(issues.length)spec.identity_error=issues.map(i=>i.hk).join('；');
 if(spec.language==='English'&&/base set/i.test(spec.edition)&&/1st|first|初版/i.test(spec.edition))spec.catalog_id='base1-'+spec.en.toLowerCase().replace(/ /g,'-')+'-1st-en';
 spec.query=spec.query||(spec.catalog_id?spec.en+' base set 1st edition':[spec.en,spec.number,spec.edition].join(' '));
 if(!raw)spec.query+=' '+spec.group.replace('-',' ')+(spec.label?' '+spec.label.replace(/-/g,' '):'');
 const json='['+[spec.en.toLowerCase(),spec.number.toLowerCase(),spec.edition.toLowerCase(),spec.group,spec.label].map(x=>JSON.stringify(x)).join(', ')+']';
 spec.id=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(json)))).map(x=>x.toString(16).padStart(2,'0')).join('').slice(0,20);
 return spec;
}
export function inferGroup(title){
 if(/\b(?:PSA|CGC)[ -]*10\s*(?:potential|candidate|contender)|\b(?:potential|candidate|contender)\s+(?:PSA|CGC)[ -]*10\b/i.test(title))return null;
 const grade=title.match(/\b(PSA|CGC)[ -]*(?:GEM\s*(?:MINT|MT)\s*|PRISTINE\s*|MINT\s*)?(10|[1-9](?:\.5)?)(?![\d.])\b/i);
 if(grade)return grade[1].toUpperCase()+'-'+grade[2];
 if(/\b(PSA|CGC|BGS|SGC|graded|slab|beckett|ACE)\b/i.test(title))return null;
 title=title.replace(/\b\d+\s*HP\b/ig,'');
 for(const [code,re] of [['DMG',/damaged|\bDMG\b/i],['HP',/heav(?:y|ily) played|\bHP\b/i],['MP',/moderately played|\bMP\b/i],['LP',/light(?:ly)? played|\bLP\b/i],['NM',/near mint|\bNM\b/i]])if(re.test(title))return 'raw-'+code;
 return 'raw-unknown';
}
function saleLanguages(row,spec){
 const legacyYear=row.source==='fanatics-history'&&row.category==null&&spec.catalog_id?.startsWith('base1-');
 const stated=languages.detect([row.title,legacyYear?'':row.language,row.category,row.set_name].filter(Boolean).join(' '));
 // The original Base Set first-edition shadowless printing is English.
 if(row.source==='fanatics-history'&&spec.catalog_id?.startsWith('base1-')&&/\b1999\b/i.test(row.title)&&/\bbase set\b/i.test(row.title)&&/\b(?:1st|first)[ -]+edition\b/i.test(row.title)&&/\bshadowless\b/i.test(row.title)&&!/(?:not|non|no)[ -]+shadowless/i.test(row.title))stated.push('English');
 if(/\bSVP[ -]+EN\b/i.test(row.set_name||''))stated.push('English');
 if(row.source==='ebay-browser' && /\bpikachu\b/i.test(row.title) && /(?:grey|gray) felt hat/i.test(row.title) && /#\s*0*85\b/i.test(row.title) && /black star promo|\b2023\b.*van gogh/i.test(row.title))stated.push('English');
 return [...new Set(stated)];
}
export function languageMismatch(row,spec){
 const target=languages.one(spec.edition);
 const stated=saleLanguages(row,spec);
 if(!target||stated.some(l=>l!==target)||row.foreign_language)return '卡牌語言不符或來源語言矛盾';
 if(target!=='Japanese'&&/[\u3040-\u30ff]/.test(row.title))return '請核對日文標記';
 return null;
}
export function match(row,spec){
 const t=row.title.toLowerCase();
 if(/\b(lot|bundle|proxy|replica|reprint|fake|digital|jumbo|oversized|metal|custom|signed|autograph|pack)\b|\b(?:[2-9]|\d{2,})\s*(?:cards|pcs)\b|\bx[2-9]\b/.test(t))return '组合、其他语言或非目标商品';
 const badLanguage=languageMismatch(row,spec);if(badLanguage)return badLanguage;
 if(row.group!==spec.group)return '卡况或评级分数不匹配';
 if(spec.label&&row.label!==spec.label)return 'CGC 标签体系不匹配';
 const n=String(spec.number).replace(/^#/,'').toLowerCase(),fraction=n.match(/^(\d+)\/(\d+)$/);
 if(spec.catalog_id?.startsWith('base1-')){
  const num=Number(n.split('/')[0]);
  if(!new RegExp('\\b'+escape(spec.en.toLowerCase())+'\\b').test(t)||!/\b(?:1st|first)[ -]*ed(?:ition)?\.?\b/.test(t)||!(/\bbase\s+set\b/.test(t)||new RegExp('(?<!\\d)0*'+num+'\\s*/\\s*102\\b').test(t)))return '卡名、卡号或版本不匹配';
  if([...t.matchAll(/\b(\d+)\s*\/\s*(\d+)\b/g)].some(m=>Number(m[1])!==num||Number(m[2])!==102)||[...t.matchAll(/#\s*(\d+)\b/g)].some(m=>Number(m[1])!==num))return '卡号与目标系列不符';
  if(/\bdark\b|team rocket|topps|classic|celebrat|anniversary|\b(?:199[0-8]|20\d\d)\b|1999[- /]+2000|\b(?:no|not|without)\s+(?:charizard|blastoise|mewtwo|venusaur)\b/.test(t))return '发行版本不匹配';
  if(catalog.filter(c=>new RegExp('\\b'+c[2].toLowerCase()+'\\b').test(t)).length>1)return '标题包含多个卡名';
 }else if(spec.en==='Pikachu'&&/^0*85$/.test(n)&&/grey felt hat/i.test(spec.edition)){
  const wrongNumber=[...t.matchAll(/#\s*(\d+)\b/g)].some(m=>Number(m[1])!==85);
  if(!/\bpikachu\b/.test(t)||!/(?:grey|gray) felt hat|van gogh/.test(t)||!/\b0?85\b/.test(t)||wrongNumber)return '卡名、卡號或版本不匹配';
 }else{
  const words=spec.en.toLowerCase().split(/\s+/).filter(w=>w.length>2);
  if(!words.every(w=>t.includes(w)))return '卡名不匹配';
  const pattern=fraction?'(?<!\\d)0*'+Number(fraction[1])+'(?:\\s*/\\s*0*'+Number(fraction[2])+')?(?!\\d)':'(?<!\\d)'+escape(n)+'(?!\\d)';
  if(!new RegExp(pattern).test(t))return '卡号不匹配';
  if(fraction&&[...t.matchAll(/\b(\d+)\s*\/\s*(\d+)\b/g)].some(m=>Number(m[1])!==Number(fraction[1])||Number(m[2])!==Number(fraction[2])))return '卡号分母不匹配';
  if(!languages.strip(spec.edition).toLowerCase().match(/[a-z0-9]+/g)?.filter(w=>!['english','eng','pokemon','pok','mon','holo'].includes(w)).every(w=>new RegExp('\\b'+escape(w)+'\\b').test(t)))return '系列或版本不匹配';
 }
 for(const re of [/reverse/,/non[- ]?holo/,/unlimited/,/2nd edition/,/legendary collection/,/evolutions/,/base set 2/,/celebrations/])if(re.test(t)&&!re.test(spec.edition.toLowerCase()))return '闪卡或发行版本不匹配';
 return null;
}
export function classify(row,spec){
 if(row.source==='ebay-browser'&&row.photo_evidence){
  const conflict=photoIssue(row,spec);
  if(conflict)return ['excluded',conflict];
  const projected=photoProjection(row,spec,row.photo_evidence);
  if(projected)row=projected;
 }
 const why=match(row,spec);if(why)return ['excluded',why];
 if(row.grade_conflict||row.foreign_language||row.source_quantity>1)return ['excluded','来源评级、语言或单张数量不符'];
 const disclosed=row.evidence_version===3&&row.offer_disclosed===true&&row.sale_format==='offer';
 if(row.best_offer&&!disclosed)return ['review','议价金额未公开'];
 if(row.source==='fanatics-history'&&(row.payment_status!=='Paid'||!row.completed))return ['review','未确认已付款'];
 if(row.group==='raw-unknown')return ['review','裸卡卡况未确认'];
 if(!saleLanguages(row,spec).length)return ['review','成交語言待確認'];
 if(row.source==='fanatics-history')return ['included','官方公开历史成交，来源标记已付款'];
 const evidence=row.evidence_version>=2&&!row.best_offer&&(row.sale_format==='fixed'||row.sale_format==='auction'&&row.bids>0);
 return (evidence||disclosed||row.evidence_version===3&&row.sale_format==='sold')?['included','eBay 已结束成交参考；付款未核实']:['review','成交金额或方式待核实'];
}
export function historyUrl(spec,page=0){
 let q=spec.query.replace(/\s+(PSA|CGC)\s+\d+(?:\.\d+)?(?:\s+(?:pristine|gem mint|legacy perfect|legacy gem mint))?$/i,'').replace(/\b(\d+)\s*\/\s*\d+\b/g,'$1').replace(/\b(English|ENG)\b|[·]/ig,' ').trim();
 q=languages.strip(q);
 if(!spec.group.startsWith('raw-'))q+=' '+spec.group.replace('-',' ');
 const params=new URLSearchParams({title:q,page:String(page),size:'50',sort:'soldDate,desc'});
 if(!spec.group.startsWith('raw-'))params.set('gradingService',spec.group.split('-')[0]);
 return BASE+'?'+params;
}
export function normalize(item,spec,now=Date.now()){
 if(!item||!/^[-A-Za-z0-9_]{5,100}$/.test(item.id||''))throw Error('历史记录编号无效');
 const title=String(item.title||'').trim().slice(0,600),amount=Number(item.purchasePrice),kind=String(item.auctionType||'').toUpperCase();
 const date=String(item.soldDate||'').replace(/ PST$/,'-08:00').replace(/ PDT$/,'-07:00');
 const stamp=Date.parse(date),sold_at=new Date(stamp).toISOString();
 if(!title||!Number.isFinite(amount)||amount<=0||!Number.isFinite(stamp)||stamp>now+300000||!['WEEKLY','PREMIER','FIXED','MONTHLY','FLASH'].includes(kind))throw Error('历史金额、日期或类型无效');
 let group=inferGroup(title),conflict=false;
 if(['PSA','CGC'].includes(item.gradingService)&&item.grade!=null){const api=item.gradingService+'-'+Number(item.grade);conflict=group!=null&&group!==api;group=api;}
 const paid=String(item.paymentStatus).toLowerCase()==='paid'&&item.isComplete===true;
 const label=group?.startsWith('CGC-')?(/\bpristine\b/i.test(title)?'pristine':/\bgem\s+mint\b/i.test(title)?(group==='CGC-9.5'?'legacy-gem-mint':'gem-mint'):null):null;
 const category=String(item.category||'');
 const language=languages.one([category,title].join(' '))||null;
 const route={WEEKLY:'weekly',PREMIER:'premier',FIXED:'buy-now'}[kind],proof=BASE+'/item/'+item.id;
 const row={item_id:'fanatics:'+item.id,title,amount,currency:'USD',shipping:null,sold_at,group,label,source:'fanatics-history',venue:'Fanatics Collect',evidence_url:proof,
  url:route&&/^[0-9a-f-]{36}$/.test(item.listingUuid||'')?'https://www.fanaticscollect.com/'+route+'/'+item.listingUuid:proof,
  price_basis:['WEEKLY','PREMIER'].includes(kind)?'fanatics_premium':kind==='FIXED'?'fanatics_fixed':'fanatics_legacy',price_confirmed:paid,payment_status:paid?'Paid':String(item.paymentStatus||'unknown'),completed:item.isComplete===true,
  language,category,set_name:[item.brand,item.set,item.setName].filter(v=>typeof v==='string').join(' ').slice(0,500),grade_conflict:conflict,source_quantity:item.purchasedQuantity,
  sale_format:kind==='FIXED'?'fixed':'auction',best_offer:false,bids:0,evidence_version:3,certificate:String(item.serial||''),captured_at:new Date(now).toISOString(),checked_on:new Date(now).toISOString().slice(0,10),provenance_note:'云端自动查询官方公开历史接口；'+(paid?'来源标记已付款':'未确认已付款')};
 row.id=row.item_id+'@'+sold_at;[row.status,row.reason]=classify(row,spec);return row;
}
const median=rows=>{const a=rows.map(r=>r.amount).sort((a,b)=>a-b),n=a.length;return n?(a[Math.floor((n-1)/2)]+a[Math.floor(n/2)])/2:null};
export function summarize(rows,now=Date.now()){
 const groups=new Map();for(const r of rows.filter(r=>r.status==='included')){const key=r.currency+'|'+r.price_basis;if(!groups.has(key))groups.set(key,[]);groups.get(key).push(r);}
 const series=[...groups].map(([key,rows])=>{
  const dates=[...new Set(rows.map(r=>r.sold_at.slice(0,10)))].sort().reverse(),currentRows=rows.filter(r=>r.sold_at.startsWith(dates[0])),previousRows=rows.filter(r=>r.sold_at.startsWith(dates[1]||'never'));
  const current=median(currentRows),previous=median(previousRows),[currency,basis]=key.split('|'),change=previous?(current/previous-1)*100:null;
  return {current,previous,current_count:currentRows.length,previous_count:previousRows.length,current_date:dates[0],previous_date:dates[1]||null,age_days:Math.max(0,Math.floor((now-Date.parse(dates[0]))/86400000)),change,alert:change!=null&&Math.abs(change)>=5,currency,price_basis:basis,status:'ready',minimum_per_period:1,
   basis_label:({fanatics_premium:'Fanatics 拍卖金额（含买家佣金）',fanatics_fixed:'Fanatics 一口价成交（USD）',fanatics_legacy:'Fanatics / PWCC 旧拍卖（佣金口径未核实）',displayed_conversion:'eBay HKD 换算参考价'})[basis]||'最新成交参考价',
   reference_key:currentRows.map(r=>r.id+':'+r.amount+':'+currency+':'+basis).sort().join('|'),latest:[...rows].sort((a,b)=>b.sold_at.localeCompare(a.sold_at))[0],current_sources:currentRows.map(r=>Object.fromEntries(['url','source','venue','payment_status','provenance_note','certificate','checked_on','evidence_url'].map(k=>[k,r[k]])))};
 });
 series.sort((a,b)=>b.current_date.localeCompare(a.current_date)||Number(b.currency==='USD')-Number(a.currency==='USD'));
 const latest=series.reduce((sale,s)=>!sale||s.latest.sold_at>sale.sold_at?s.latest:sale,null);
 return {...(series[0]||{current:null,previous:null,current_count:0,previous_count:0,current_date:null,previous_date:null,change:null,alert:false,currency:'USD',status:'no_price',reference_key:'',current_sources:[],latest:null}),latest,series:series.map(({latest,...r})=>r)};
}
