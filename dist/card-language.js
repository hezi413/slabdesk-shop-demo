// Use the same language vocabulary for scanned cards and sale evidence.
function createCardLanguages(definitions){
  const aliases=new Map();
  for(const [name,words] of Object.entries(definitions)){
    for(const word of [name,...words])aliases.set(word.toLowerCase(),name);
  }
  for(const word of ["Chinese","中文","中文版"])aliases.set(word.toLowerCase(),"Chinese");
  const terms=[...aliases.keys()].sort((a,b)=>b.length-a.length).map(word=>{
    const escaped=word.replace(/[.*+?^$\x7b\x7d()|[\]\\]/g,"\\$&");
    return /^[a-z]/i.test(word)?"(?<![a-z0-9])"+escaped+"(?![a-z0-9])":escaped;
  });
  const pattern=new RegExp(terms.join("|"),"gi");
  const detect=s=>[...new Set(Array.from(String(s||"").matchAll(pattern),m=>aliases.get(m[0].toLowerCase())))];
  function one(s){const hits=detect(s);return hits.length===1&&definitions[hits[0]]?hits[0]:""}
  function strip(s){return String(s||"").replace(pattern," ").replace(/^[\s·,;|/–-]+|[\s·,;|/–-]+$/g,"").trim()}
  return {definitions,detect,one,strip};
}
if(typeof module!=="undefined"&&module.exports)module.exports=createCardLanguages;
let cardLanguageData;
function loadCardLanguages(){
  return cardLanguageData??=(fetch("card-languages.json").then(r=>{
    if(!r.ok)throw Error("Card languages unavailable");
    return r.json();
  }).then(createCardLanguages).catch(e=>{cardLanguageData=null;throw e}));
}
function cardLanguageSelect(tools,selected){
  return '<label>'+dual("Card language","卡牌語言")+'<select class="field" name="card_language"><option value="">'+dual("Unconfirmed","待確認")+'</option>'+
    Object.entries(tools.definitions).map(([name,[hk]])=>'<option value="'+name+'"'+(selected===name?' selected':'')+'>'+dual(name,hk)+'</option>').join("")+'</select></label>';
}
