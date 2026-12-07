// Printed set codes and regular numbering (not totals including secret rares).
// https://www.pkmnindex.com/pokemon-sets/?lang=ja
// https://bulbapedia.bulbagarden.net/wiki/Pok%C3%A9mon_Trading_Card_Game_Classic_(TCG)
const japanese = new Map([
  ['SM6A', ['Dragon Storm', 53]], ['CLL', ['Classic', 32]], ['CLK', ['Classic', 32]], ['CLF', ['Classic', 32]],
  ['SV1S', ['Scarlet ex', 78]], ['SV1V', ['Violet ex', 78]],
  ['SV1A', ['Triplet Beat', 73]], ['SV2D', ['Clay Burst', 71]],
  ['SV2P', ['Snow Hazard', 71]], ['SV2A', ['151', 165]],
  ['SV3', ['Ruler of the Black Flame', 108]], ['SV3A', ['Raging Surf', 62]],
  ['SV4K', ['Ancient Roar', 66]], ['SV4M', ['Future Flash', 66]],
  ['SV4A', ['Shiny Treasure ex', 190]], ['SV5K', ['Wild Force', 71]],
  ['SV5M', ['Cyber Judge', 71]], ['SV5A', ['Crimson Haze', 66]],
  ['SV6', ['Mask of Change', 101]], ['SV6A', ['Night Wanderer', 64]],
  ['SV7', ['Stellar Miracle', 102]], ['SV7A', ['Paradise Dragona', 64]],
  ['SV8', ['Super Electric Breaker', 106]], ['SV8A', ['Terastal Festival ex', 187]],
  ['SV9', ['Battle Partners', 100]], ['SV9A', ['Heat Wave Arena', 63]],
  ['SV10', ['The Glory of Team Rocket', 98]], ['SV11B', ['Black Bolt', 86]],
  ['SV11W', ['White Flare', 86]]
]);
const english = new Map([['MEW', ['151', 165]]]);
const text = value => typeof value === 'string' ? value.normalize('NFKC').trim().slice(0,180) : '';
function code(value){
  const normalized=text(value).toUpperCase();
  return /^[A-Z][A-Z0-9-]{1,9}$/.test(normalized)?normalized:'';
}
// Name + full collector number anchors for visually similar codes. A number by
// itself is not unique across languages, expansions, or even the Classic decks.
const referenceCards=new Map([
  // Pokémon Japan card search #34795 (SM6a) and #43327 (SV2a).
  ['charizard|3/53','SM6A'], ['charizard ex|6/165','SV2A'],
  // Japanese Trading Card Game Classic deck checklists.
  ['charizard|3/32','CLL'], ['blastoise|3/32','CLK'], ['venusaur|3/32','CLF'],
  ['pikachu|8/32','CLL']
]);
function oneLetterApart(a,b){
  if(a.length!==b.length)return false;
  let differences=0;
  for(let i=0;i<a.length;i++)if(a[i]!==b[i])differences++;
  return differences===1;
}
export function printedEdition(result,language,edition){
  const face=code(result.faceSetCode), label=result.kind==='raw'?'':code(result.labelSetCode);
  let printed=face||label;
  const number=text(result.cardNumber);
  const fraction=number.match(/^#?\s*(\d+)\s*\/\s*(\d+)$/);
  const total=fraction?Number(fraction[2]):null;
  const sets=language==='Japanese'?japanese:language==='English'?english:null;
  if(face&&label&&face!==label)return '';
  const title=text(result.printedSetName);
  const name=text(result.name).toLowerCase();
  const anchor=language==='Japanese'&&fraction?referenceCards.get(name+'|'+Number(fraction[1])+'/'+total):null;
  if(anchor&&printed&&anchor!==printed){
    // Two genuine Classic deck codes can share the number 003/032. A direct
    // contradiction between those prints needs confirmation, not a fuzzy match.
    if(japanese.get(printed)?.[1]===total||!oneLetterApart(printed,anchor))return '';
    printed=anchor;
  }
  if(anchor&&!printed){
    const description=(title+' '+edition).toUpperCase();
    const codes=description.match(/\b(?:SM\d+[A-Z]?|SV\d+[A-Z]?|CL[FKL])\b/g)||[];
    if(description.includes(japanese.get(anchor)[0].toUpperCase())||codes.includes(anchor))printed=anchor;
    else if(codes.length===1&&oneLetterApart(codes[0],anchor)&&japanese.get(codes[0])?.[1]!==total)printed=anchor;
  }
  const reference=sets?.get(printed);
  const variant=text(result.variant);
  if(reference){
    if(total!==null&&total!==reference[1])return '';
    return [printed+' '+reference[0],variant].filter(Boolean).join(' · ');
  }
  if((language==='Japanese'||language==='English')&&total!==null&&total!==165&&
      /(?:pok[eé]mon(?: card)?|scarlet\s*&\s*violet)\s*[-–:]?\s*151\b|^151\b/i.test((title+' '+edition).trim()))return '';
  if(printed&&title)return [printed,title,variant].filter(Boolean).join(' · ');
  if(printed&&!edition)return [printed,variant].filter(Boolean).join(' · ');
  return edition;
}
