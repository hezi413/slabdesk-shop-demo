import {languages} from './languages.mjs';

export const validPhoto=url=>typeof url==='string'&&url.length<350&&!url.includes('/../')&&!url.includes('/./')&&/^https:\/\/i\.ebayimg\.com\/(?:thumbs\/)?images\/g\/[\w.~-]+\/s-l\d+\.(?:jpe?g|png|webp)(?:\.webp)?$/i.test(url);
const words=s=>String(s||'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
const number=s=>String(s||'').toLowerCase().replace(/^#/,'').replace(/\s+/g,'').replace(/\b0+(?=\d)/g,'');
function finish(text){
 const t=words(text);
 if(/\breverse\b|\bstamped\b/.test(t))return 'reverse';
 if(/\bnon ?holo(?:graphic|foil)?\b/.test(t))return 'non-holo';
 if(/\bholo(?:graphic|foil)?\b/.test(t))return 'holo';
 return '';
}

// Blank or unrelated OCR never supplies identity evidence. Keep the seller title intact in storage.
export function photoProjection(row,spec,photo){
 if(!photo||photo.kind==='unsupported')return null;
 const group=spec.group.split('-');
 if(photo.kind!==group[0].toLowerCase()||photo.kind!=='raw'&&photo.grade!==group[1])return null;
 if(photo.kind==='cgc'&&spec.label&&words(photo.designation)!==words(spec.label.replace(/^legacy-/,'')))return null;
 const seen=number(photo.cardNumber),wanted=number(spec.number);
 const corroboratedNumber=wanted.includes('/')&&seen===wanted.split('/')[0]&&
  (row.title.match(/\b\d+\s*\/\s*\d+\b/g)||[]).some(n=>number(n)===wanted);
 if(!photo.name||words(photo.name)!==words(spec.en)||!seen||seen!==wanted&&!corroboratedNumber)return null;
 const setWords=s=>words(String(s||'').normalize('NFD').replace(/\p{M}/gu,'')).replace(/\b(?:pokemon|(?:19|20)\d\d)\b/g,' ').replace(/\s+/g,' ').trim();
 const printedSet=setWords(photo.printedSetName);
 if(printedSet&&!(' '+setWords(spec.edition)+' ').includes(' '+printedSet+' '))return null;
 const observed=finish(photo.labelPrinting),expected=finish(spec.edition),listed=finish(row.title);
 if(observed&&expected&&observed!==expected||listed&&expected&&listed!==expected||observed&&listed&&observed!==listed)return null;
 if(expected&&expected!==(observed||listed))return null;
 const target=languages.one(spec.edition),language=languages.one(photo.language);
 const quote=String(photo.faceQuote||'').trim();
 const faceWords=quote.match(/\p{L}+/gu)||[];
 const readable=quote.length>=4&&(faceWords.length>=2||/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]{3}/u.test(quote))&&words(quote)!==words(photo.name)&&!/^(?:delta species|basic pok.mon|basic|gem mint|stage [12])$/i.test(quote);
 const label=languages.one(photo.labelLanguage||'');
 if(!target||target!==language||label&&label!==target||!(label===target||readable))return null;
 return {...row,language,title:[row.title,observed&&photo.labelPrinting].filter(Boolean).join(' ')};
}

export async function readSoldPhoto(url,env,download=fetch){
 if(!validPhoto(url))return null;
 // Same eBay asset identifier as the sold result; prefer a legible label over the search thumbnail.
 const large=url.replace('/thumbs/images/','/images/').replace(/\/s-l\d+\.[^/]+$/,'/s-l1600.jpg');
 const get=address=>download(address,{redirect:'manual',signal:AbortSignal.timeout(10000)});
 let image=await get(large);
 if(large!==url&&[404,410].includes(image.status)){await image.body?.cancel();image=await get(url);}
 if(!image.ok){if([403,404,410].includes(image.status)||image.status>=300&&image.status<400)return null;throw Error('image_service');}
 const type=(image.headers.get('Content-Type')||'').split(';')[0].trim();
 if(!['image/jpeg','image/webp','image/png'].includes(type)||Number(image.headers.get('Content-Length'))>3*1024*1024)return null;
 const r=await env.RECOGNITION.fetch('https://recognition.internal/v1/sales/read-photo',{method:'POST',headers:{Authorization:'Bearer '+env.RECOGNITION_SHOP_TOKEN,'Content-Type':type},body:image.body});
 if([400,413,415,422].includes(r.status))return null;
 if(!r.ok)throw Error('recognition_service');
 return r.json();
}

export function photoIssue(row,spec){
 const p=row.photo_evidence;
 if(!p)return '';
 const seen=number(p.cardNumber),wanted=number(spec.number);
 if(seen&&wanted&&(seen.split('/')[0]!==wanted.split('/')[0]||seen.includes('/')&&wanted.includes('/')&&seen!==wanted))
  return '商品圖讀到卡號 '+p.cardNumber+'，庫存卡號為 '+spec.number;
 if(p.kind&&p.kind!=='raw'&&p.grade&&spec.group!==p.kind.toUpperCase()+'-'+p.grade)return '商品圖的評級與庫存不同';
 if(p.language&&languages.one(spec.edition)!==languages.one(p.language))return '商品圖的卡面語言與庫存不同';
 return '';
}
