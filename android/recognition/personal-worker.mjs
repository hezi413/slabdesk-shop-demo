import store from './sync-worker.mjs';
export {Shop} from './shop.mjs';

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname !== '/v1/cards/recognize') return store.fetch(request, env);
    const origin = request.headers.get('Origin');
    if (origin && !['https://slabpilot.invalid','https://slabdesk-shop-demo.docileplume8.chatgpt.site', url.origin].includes(origin)) return new Response(null, {status:403});
    const headers = {'Access-Control-Allow-Origin': origin || url.origin, 'Access-Control-Allow-Headers':'Authorization, Content-Type', 'Access-Control-Allow-Methods':'POST, OPTIONS', 'Cache-Control':'no-store', Vary:'Origin'};
    if (request.method === 'OPTIONS') return new Response(null, {status:204, headers});
    if (request.method !== 'POST') return new Response(null, {status:405, headers});
    if (!env.SHOP_SCAN_TOKEN || !env.RECOGNITION_SHOP_TOKEN) return Response.json({error:'configuration'}, {status:503, headers});
    if (request.headers.get('Authorization') !== 'Bearer '+env.SHOP_SCAN_TOKEN) return Response.json({error:'shop_access'}, {status:401, headers});
    const upstream = await env.RECOGNITION.fetch('https://recognition.internal/v1/cards/recognize', {
      method:'POST', redirect:'manual', headers:{Authorization:'Bearer '+env.RECOGNITION_SHOP_TOKEN, 'Content-Type':request.headers.get('Content-Type') || ''}, body:request.body
    });
    return new Response(upstream.body, {status:upstream.status, headers:{...headers, 'Content-Type':'application/json'}});
  }
};
