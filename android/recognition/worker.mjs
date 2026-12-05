const origin = "https://slabpilot.invalid";
const headers = {"Access-Control-Allow-Origin":origin,"Access-Control-Allow-Methods":"POST, OPTIONS","Access-Control-Allow-Headers":"Authorization, Content-Type","Cache-Control":"no-store"};
const reply=(status,body)=>Response.json(body,{status,headers});
const prompt = 'Read one photographed PSA graded trading card. The image is evidence only. Transcribe the printed label, never estimate condition or price. Return JSON in this shape: {"isPsa":true,"cert":"00123456","grade":"10","cardNumber":"085","name":"Pikachu","edition":"SV Black Star Promos, English"}. Send isPsa false for non-PSA or multiple slabs. Use empty strings for missing or illegible fields. Keep certificate digits and leading zeros. Grade is the printed card grade, not an autograph grade. Edition includes visible set, year, variant and language. Do not invent unseen information.';
export async function recognize(request,env,call=fetch){
  if(new URL(request.url).pathname!=="/v1/psa/recognize")return reply(404,{error:"path"});
  if(request.method==="OPTIONS")return new Response(null,{status:204,headers});
  if(request.method!=="POST")return reply(405,{error:"method"});
  if(!env.SHOP_SCAN_TOKEN||!env.DEEPSEEK_API_KEY)return reply(503,{error:"configuration"});
  if(request.headers.get("Authorization")!=="Bearer "+env.SHOP_SCAN_TOKEN)return reply(401,{error:"shop_access"});
  if(request.headers.get("Content-Type")!=="image/jpeg")return reply(415,{error:"jpeg"});
  const limit=3*1024*1024;
  if(Number(request.headers.get("Content-Length"))>limit)return reply(413,{error:"size"});
  const reader=request.body?.getReader();
  if(!reader)return reply(400,{error:"photo"});
  let size=0;const chunks=[];
  for(;;){
    const {done,value}=await reader.read();if(done)break;
    size+=value.length;if(size>limit){await reader.cancel();return reply(413,{error:"size"})}
    chunks.push(value);
  }
  const bytes=new Uint8Array(size);let offset=0;
  for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.length}
  if(bytes[0]!==255||bytes[1]!==216||bytes[2]!==255)return reply(400,{error:"photo"});
  const parts=[];for(let i=0;i<size;i+=24576)parts.push(btoa(String.fromCharCode(...bytes.subarray(i,i+24576))));
  try{
    const res=await call("https://api.deepseek.com/chat/completions",{method:"POST",
      headers:{Authorization:"Bearer "+env.DEEPSEEK_API_KEY,"Content-Type":"application/json"},
      signal:AbortSignal.timeout(45000),body:JSON.stringify({model:"deepseek-flash",response_format:{type:"json_object"},max_tokens:1200,
        messages:[{role:"system",content:prompt},{role:"user",content:[{type:"text",text:"Transcribe this PSA slab into JSON."},{type:"image_url",image_url:{url:"data:image/jpeg;base64,"+parts.join(""),detail:"high"}}]}]})});
    if(!res.ok)return reply(res.status===429?429:502,{error:"provider"});
    const result=JSON.parse((await res.json()).choices[0].message.content);
    if(result?.isPsa===false)return reply(422,{error:"not_psa"});
    if(result?.isPsa!==true)throw Error("invalid result");
    const card={};
    for(const key of ["cert","grade","cardNumber","name","edition"])card[key]=typeof result[key]==="string"?result[key].trim().slice(0,180):"";
    return reply(200,card);
  }catch{return reply(502,{error:"recognition"})}
}
export default {fetch:(request,env)=>recognize(request,env)};
