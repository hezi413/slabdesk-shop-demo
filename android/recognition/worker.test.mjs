import {test} from "node:test";
import assert from "node:assert/strict";
import {recognize} from "./worker.mjs";
const env={SHOP_SCAN_TOKEN:"local-shop",DEEPSEEK_API_KEY:"local-model"};
function req(token="local-shop"){
 return new Request("https://shop.test/v1/psa/recognize",{method:"POST",headers:{Authorization:"Bearer "+token,"Content-Type":"image/jpeg"},body:new Uint8Array([255,216,255,217])});
}
const card={cert:"00123456",grade:"9",cardNumber:"085",edition:"SVP English",name:"Pikachu"};
test("calls the vision API and preserves leading zeros",async()=>{
 const r=await recognize(req(),env,async(url,opts)=>{
  assert.equal(url,"https://api.deepseek.com/chat/completions");const payload=JSON.parse(opts.body);
  assert.equal(payload.model,"deepseek-flash");assert.match(payload.messages[1].content[1].image_url.url,/^data:image\/jpeg;base64,/);
  return Response.json({choices:[{message:{content:JSON.stringify({...card,isPsa:true,price:99})}}]});
 });assert.deepEqual(await r.json(),card);
});
test("handles missing secrets, access denial, other slabs and unusable responses",async()=>{
 assert.equal((await recognize(req(),{})).status,503);assert.equal((await recognize(req("other"),env)).status,401);
 for(const [content,status] of [['{"isPsa":false}',422],["invalid",502]]){
  const r=await recognize(req(),env,async()=>Response.json({choices:[{message:{content}}]}));assert.equal(r.status,status);
 }
});
for(const kind of ["raw","cgc","psa","unsupported"]){
 test("multi-card contract: "+kind, async()=>{
  const original=req();
  const request=new Request("https://shop.test/v1/cards/recognize",original);
  const result=await recognize(request,env,async()=>Response.json({choices:[{message:{content:JSON.stringify({...card,kind,designation:"Pristine",condition:"NM",price:100})}}]}));
  assert.equal(result.status,kind==="unsupported"?422:200);
  if(result.ok)assert.deepEqual(await result.json(),{...card,kind,designation:kind==="cgc"?"Pristine":"",cert:kind==="raw"?"":card.cert,grade:kind==="raw"?"":card.grade});
 });
}
test("shop website and Android can preflight and still need a valid shop token", async()=>{
 const {serveRecognition}=await import("./worker.mjs");
 for(const origin of ["https://slabpilot.invalid","https://slabdesk-shop-demo.docileplume8.chatgpt.site","http://localhost:8000"]){
  const url="https://shop.test/v1/cards/recognize";
  const preflight=await serveRecognition(new Request(url,{method:"OPTIONS",headers:{Origin:origin}}),env);
  assert.equal(preflight.status,204);
  assert.equal(preflight.headers.get("Access-Control-Allow-Origin"),origin);
  assert.equal(preflight.headers.get("Vary"),"Origin");
  const denied=await serveRecognition(new Request(url,{method:"POST",headers:{Origin:origin}}),env);
  assert.equal(denied.status,401);
 }
 const other=await serveRecognition(new Request("https://shop.test/v1/cards/recognize",{method:"OPTIONS",headers:{Origin:"https://other.test"}}),env);
 assert.equal(other.status,403);
 assert.equal(other.headers.get("Access-Control-Allow-Origin"),null);
});
test("invalid model output and provider account errors are distinct",async()=>{
 for(const [res,status,error] of [[new Response(null,{status:401}),503,"model_access"],[new Response(null,{status:402}),503,"model_balance"],[new Response(null,{status:429}),429,"provider"],[Response.json({choices:[{message:{content:"  "}}]}),502,"model_output"]]){
   const response=await recognize(req(),env,async()=>res);
   assert.equal(response.status,status);
   assert.equal((await response.json()).error,error);
 }
});

test('printed language is kept separate from slab labels and carried to older clients',async()=>{
 const request=new Request('https://shop.test/v1/cards/recognize',req());
 const r=await recognize(request,env,async()=>Response.json({choices:[{message:{content:JSON.stringify({...card,kind:'psa',edition:'EX Holon Phantoms',language:'Deutsch'})}}]}));
 const data=await r.json();assert.equal(data.language,'German');assert.equal(data.edition,'EX Holon Phantoms · German');
});

test('scan confirmation resolves the set from the print, before either inventory or intake receives it',async()=>{
 async function scan(fields){
  const original={kind:'psa',language:'Japanese',name:'Charizard',cardNumber:'003/032',edition:'2023 Pokémon Card 151 (CLL) Classic Collection',variant:'Holo',...fields};
  const request=new Request('https://shop.test/v1/cards/recognize',req());
  const response=await recognize(request,env,async()=>Response.json({choices:[{message:{content:JSON.stringify(original)}}]}));
  assert.equal(response.status,200);return (await response.json()).edition;
 }
 assert.equal(await scan({faceSetCode:'cll'}),'CLL Classic · Holo · Japanese');
 assert.equal(await scan({printedSetName:'Trading Card Game Classic'}),'CLL Classic · Holo · Japanese');
 assert.equal(await scan({kind:'cgc',name:'Blastoise',labelSetCode:'CLK'}),'CLK Classic · Holo · Japanese');
 assert.equal(await scan({kind:'raw',faceSetCode:'SM6a',cardNumber:'003/053'}),'SM6A Dragon Storm · Holo · Japanese');
 assert.equal(await scan({name:'Charizard ex',cardNumber:'201/165',faceSetCode:'SV2a',variant:'Special Art Rare'}),'SV2A 151 · Special Art Rare · Japanese');
 assert.equal(await scan({faceSetCode:'CLL',labelSetCode:'SV2a'}),'Japanese');
 assert.equal(await scan({faceSetCode:'SV2a'}),'Japanese');
 assert.equal(await scan({faceSetCode:'CLF'}),'Japanese');
 assert.equal(await scan({name:'Charizard',edition:'Pokémon Card 151'}),'Japanese');
 assert.equal(await scan({name:'Some other card',edition:'Pokémon Card 151'}),'Japanese');
 assert.equal(await scan({faceSetCode:'SM6b',edition:'SM6B',cardNumber:'003/053'}),'SM6A Dragon Storm · Holo · Japanese');
 assert.equal(await scan({faceSetCode:'MEW',language:'English',edition:'151',cardNumber:'199/165',variant:'SIR'}),'MEW 151 · SIR · English');
 assert.equal(await scan({language:'English',faceSetCode:'SVP',cardNumber:'085',edition:'SV Black Star Promos Grey Felt Hat'}),'SV Black Star Promos Grey Felt Hat · English');
});
