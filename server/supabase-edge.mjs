import worker from './worker.mjs';

// A single dedicated secret avoids changing configuration used by legacy functions.
const env = JSON.parse(Deno.env.get('TRAZA_RUNTIME_CONFIG') || '{}');
Deno.serve(request => {
  const url = new URL(request.url);
  url.pathname = url.pathname.replace(/^\/(?:functions\/v1\/)?traza-api(?=\/|$)/, '');
  if (!url.pathname.startsWith('/api/')) return new Response('Not found',{status:404});
  return worker.fetch(new Request(url,request),env);
});
