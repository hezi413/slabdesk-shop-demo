const {readFileSync}=require('node:fs');
const vm=require('node:vm');
const assert=require('node:assert/strict');
const source=readFileSync(__dirname+'/content.js','utf8');
function card({id='377682366321',title='PSA 10 Pikachu Grey Felt Hat SVP EN 085',price='HKD 16,953.21',tail='27 bids\n+HKD 736.88 delivery',photo}={}){
  return {innerText:'Sold Dec 5, 2026\n'+title+'\n'+price+'\n'+tail,querySelector(selector){
    if(selector.includes('a[href'))return {href:'https://www.ebay.com/itm/'+id};
    if(selector.includes('__title'))return {innerText:title};
    if(selector.includes('__price'))return {innerText:price};
    if(selector.includes(' img')&&photo)return {currentSrc:photo};
    return null;
  }};
}
function read(cards,body='Sold listings',href='https://www.ebay.com/sch/i.html?LH_Sold=1',heading='60 results'){
  const context={URL,Date,location:{href},document:{body:{innerText:body},querySelector:()=>({innerText:heading}),querySelectorAll:()=>cards},chrome:{runtime:{id:'test',onMessage:{addListener(){}}}}};
  vm.createContext(context);vm.runInContext(source,context);
  return JSON.parse(JSON.stringify(context.readSoldPage()));
}
const actual=read([card()]).items[0];
const photo='https://i.ebayimg.com/images/g/example/s-l500.webp';
assert.equal(read([card({photo})]).items[0].seller_image,photo);
assert.equal(read([card({photo:'https://other.example/test.jpg'})]).items[0].seller_image,undefined);
assert.equal(actual.currency,'HKD');assert.equal(actual.bids,27);assert.equal(actual.sale_format,'auction');
assert.equal(actual.price,16953.21);assert.equal(actual.shipping_cost,undefined);assert.equal(actual.evidence_version,3);
assert.equal(actual.price_confirmed,false);
const japan=read([card({price:'JPY 325,458',tail:'21 bids\n+JPY 12,298 shipping'})]).items[0];
assert.equal(japan.price,325458);assert.equal(japan.currency,'JPY');assert.equal(japan.shipping_cost,undefined);
const offer=read([card({price:'US$ 100',tail:'Offer accepted for USD 82.50'})]).items[0];
assert.equal(offer.sale_format,'offer');assert.equal(offer.price,82.5);assert.equal(offer.offer_disclosed,true);
assert.equal(read([card({tail:'Best offer accepted'})]).items[0].best_offer,true);
assert.match(read([], 'Please verify yourself to continue').error,/暂停/);
assert.match(read([], '429 Too Many Requests').error,/暂停/);
assert.match(read([], 'Access Denied').error,/暂停/);
assert.ok(read([], 'Sold listings','https://signin.ebay.com/').error);
assert.ok(read([card({price:'$123.45'})]).error); // Bare $ is ambiguous.
assert.equal(read(Array.from({length:100},()=>card())).items.length,60);
const fuzzy=read(Array.from({length:60},()=>card()),'Results matching fewer words',undefined,'0 results for Mewtwo');
assert.equal(fuzzy.meta.result_count,0);assert.equal(fuzzy.meta.related_results,true);assert.equal(fuzzy.items.length,60);
console.log('Reader: auction, offer, currency, shipping, challenge, rate limit and page-size checks passed.');
