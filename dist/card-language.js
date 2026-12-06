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
  function identityIssues(spec){
    const issues=[];
    const add=(field,hk,en)=>issues.push({field,hk,en});
    if(!String(spec.en||"").trim()){
      if(String(spec.name||"").trim())add("english_name","英文卡名未能辨識，請填寫英文卡名","English card name could not be read. Enter it manually.");
      else add("english_name","缺少英文卡名","English card name is missing.");
    }
    if(!String(spec.number||"").trim())add("number","缺少卡號","Card number is missing.");
    if(!strip(spec.edition||""))add("edition","缺少系列／版本","Set / variant is missing.");
    if(!one(spec.edition)){
      const markers=detect(spec.edition);
      if(markers.length>1)add("card_language","有多個語言標記，請選擇卡面語言","Multiple languages detected. Select the printed language.");
      else if(markers.includes("Chinese"))add("card_language","請確認卡牌是繁體中文還是簡體中文","Select Traditional or Simplified Chinese.");
      else add("card_language","卡面語言未確認，請選擇語言","Card language is unconfirmed. Select the printed language.");
    }
    const group=spec.group||"";
    if(group.startsWith("raw-")){
      if(!/^raw-(NM|LP|MP|HP|DMG)$/.test(group))add("group","裸卡卡況未確認，請核對庫存資料","Raw condition is unconfirmed. Check the inventory entry.");
    }else if(!/^(PSA|CGC)-(10|[1-9](?:\.5)?)$/.test(group)){
      add("group","評級分數或評級公司無效，請核對庫存資料","Invalid grade or grading company. Check the inventory entry.");
    }
    if(group.startsWith("CGC-")&&!["pristine","gem-mint","legacy-perfect","legacy-gem-mint"].includes(spec.label)){
      add("label",spec.label?"CGC 盒標等級無法識別，請重新選擇":"缺少 CGC 盒標等級",spec.label?"CGC label designation is unrecognized. Select it again.":"CGC label designation is missing.");
    }
    return issues;
  }
  return {definitions,detect,one,strip,identityIssues};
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
