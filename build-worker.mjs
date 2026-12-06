import {readFileSync, writeFileSync, mkdirSync, readdirSync} from "node:fs";
const assets={};
for(const name of readdirSync("dist")){
  if(!/\.(js|json|html|css|png|txt)$/.test(name)) continue;
  const binary=name.endsWith(".png");
  const mime={json:"application/json",js:"text/javascript",html:"text/html",css:"text/css",txt:"text/plain",png:"image/png"}[name.split(".").pop()];
  assets["/"+name]={body:readFileSync("dist/"+name,binary?"base64":"utf8"),mime};
}
const route=readFileSync("worker/psa.mjs","utf8")+
  "\nconst assets="+JSON.stringify(assets)+";\n"+`
export default {async fetch(request,env){
  const path=new URL(request.url).pathname;
  if(request.method!=="GET" && request.method!=="HEAD")return new Response("",{status:405});
  if(path.startsWith("/api/psa/"))return lookupPsa(path.slice(9),env);
  const a=Object.hasOwn(assets,path==="/"?"/index.html":path)?assets[path==="/"?"/index.html":path]:null;
  if(!a)return new Response("Not found",{status:404});
  const body=request.method==="HEAD"?null:a.mime==="image/png"?Uint8Array.from(atob(a.body),c=>c.charCodeAt(0)):a.body;
  return new Response(body,{headers:{"Content-Type":a.mime+(a.mime==="image/png"?"":"; charset=utf-8")}});
}};
`;
mkdirSync("dist/server",{recursive:true});
writeFileSync("dist/server/index.js",route);
