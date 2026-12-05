import { Buffer } from 'node:buffer';
import { createRequestHandler } from './index.mjs';

// The same API handler serves Node locally and Fetch-based HTTPS hosting.
// Supabase verifies every user token; no platform identity header grants access.
const handlers = new WeakMap();
export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (!url.pathname.startsWith('/api/')) {
      if (!env.ASSETS) return new Response('TRAZA: recursos no disponibles.', {status: 503});
      return env.ASSETS.fetch(request);
    }
    if (env.NODE_ENV !== 'production') return new Response('TRAZA: falta configuración de producción.', {status: 503});
    const allowedOrigin = request.headers.get('origin') === env.APP_ORIGIN;
    const cors = allowedOrigin ? {'Access-Control-Allow-Origin':env.APP_ORIGIN,'Vary':'Origin'} : {};
    if (request.method === 'OPTIONS') {
      const method = request.headers.get('access-control-request-method');
      const names = (request.headers.get('access-control-request-headers') || '').toLowerCase().split(',').map(s=>s.trim()).filter(Boolean);
      if (!allowedOrigin || !['GET','POST'].includes(method) || names.some(n=>!['authorization','content-type','apikey','x-client-info'].includes(n))) return new Response(null,{status:403});
      return new Response(null,{status:204,headers:{...cors,'Access-Control-Allow-Methods':'GET, POST, OPTIONS','Access-Control-Allow-Headers':'authorization, content-type, apikey, x-client-info','Access-Control-Max-Age':'600'}});
    }
    let handler = handlers.get(env);
    if (!handler) { handler = createRequestHandler({env}); handlers.set(env, handler); }
    const headers = Object.fromEntries(request.headers);
    headers.host = url.host;
    const req = {
      method: request.method, url: url.pathname + url.search, headers,
      socket: {},
      async *[Symbol.asyncIterator]() {
        if (!request.body) return;
        for await (const chunk of request.body) yield Buffer.from(chunk);
      },
    };
    let status = 500, responseHeaders, payload;
    await handler(req, {
      writeHead(code, values) { status = code; responseHeaders = values; },
      end(value) { payload = value; },
    });
    return new Response(payload, {status, headers: {...responseHeaders,...cors}});
  },
};
