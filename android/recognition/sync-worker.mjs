import {serveRecognition} from './worker.mjs';
const origin='https://slabpilot.invalid';
const browserOrigins=new Set([origin,'https://slabdesk-shop-demo.docileplume8.chatgpt.site','http://localhost:8000','http://127.0.0.1:8000']);
export {Shop} from './shop.mjs';
export default {async fetch(request,env){
 if(['GET','HEAD'].includes(request.method)&&!new URL(request.url).pathname.startsWith('/v1/')&&env.ASSETS)return env.ASSETS.fetch(request);
 if(!new URL(request.url).pathname.startsWith('/v1/shop/'))return serveRecognition(request,env);
 const caller=request.headers.get('Origin');
 const allowed=new Set([...browserOrigins,'http://127.0.0.1:8765','http://localhost:8765',new URL(request.url).origin]);
 if(caller&&!allowed.has(caller))return new Response(null,{status:403});
 const cors={'Access-Control-Allow-Origin':caller||origin,'Access-Control-Allow-Methods':'GET, POST, OPTIONS','Access-Control-Allow-Headers':'Authorization, Content-Type','Cache-Control':'no-store','Vary':'Origin'};
 if(request.method==='OPTIONS')return new Response(null,{status:204,headers:cors});
 if(!env.SHOP_SCAN_TOKEN||!env.SHOP)return Response.json({error:'configuration'},{status:503,headers:cors});
 if(request.headers.get('Authorization')!=='Bearer '+env.SHOP_SCAN_TOKEN)return Response.json({error:'shop_access'},{status:401,headers:cors});
 const result=await env.SHOP.get(env.SHOP.idFromName('main-shop-v1')).fetch(request);
 const response=new Response(result.body,result);for(const [k,v] of Object.entries(cors))response.headers.set(k,v);return response;
}};
