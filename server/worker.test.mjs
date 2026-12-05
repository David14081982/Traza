import test from 'node:test';
import assert from 'node:assert/strict';
import worker from './worker.mjs';

const origin = 'https://traza.example';
const env = {NODE_ENV:'production',APP_ORIGIN:origin,SUPABASE_URL:'https://test.supabase.co',SUPABASE_PUBLISHABLE_KEY:'public',SUPABASE_SECRET_KEY:'secret',TRAZA_FREE_ACCESS:'true'};
test('hosted API preserves public status and protected account boundaries', async () => {
  const status = await worker.fetch(new Request(origin+'/api/status'),env);
  assert.equal(status.status,200);
  assert.equal((await status.json()).freeAccess,true);
  assert.equal(status.headers.get('cache-control'),'no-store');
  for(const path of ['/api/account','/api/admin','/api/connections']) {
    assert.equal((await worker.fetch(new Request(origin+path),env)).status,401);
  }
  assert.equal((await worker.fetch(new Request('https://foreign.example/api/status'),env)).status,403);
  assert.equal((await worker.fetch(new Request(origin+'/api/status',{headers:{origin:'https://foreign.example'}}),env)).status,403);
});
test('worker passes binary assets intact and refuses missing production configuration', async () => {
  const bytes = new Uint8Array([0,255,32,127]);
  const assetsEnv = {...env,ASSETS:{fetch:async () => new Response(bytes,{headers:{'content-type':'image/png'}})}};
  const result = await worker.fetch(new Request(origin+'/icon-192.png'),assetsEnv);
  assert.deepEqual(new Uint8Array(await result.arrayBuffer()),bytes);
  assert.equal((await worker.fetch(new Request(origin+'/api/status'),{})).status,503);
});
test('separate API accepts only exact frontend CORS and still requires user authentication',async()=>{
  const edgeEnv={...env,API_ORIGIN:'https://test.supabase.co'};
  const url='https://test.supabase.co/api/account';
  const headers={origin,'access-control-request-method':'POST','access-control-request-headers':'authorization, content-type'};
  const preflight=await worker.fetch(new Request(url,{method:'OPTIONS',headers}),edgeEnv);
  assert.equal(preflight.status,204);
  assert.equal(preflight.headers.get('access-control-allow-origin'),origin);
  const denied=await worker.fetch(new Request(url,{method:'OPTIONS',headers:{...headers,origin:'https://other.example'}}),edgeEnv);
  assert.equal(denied.status,403);assert.equal(denied.headers.get('access-control-allow-origin'),null);
  const anonymous=await worker.fetch(new Request(url,{headers:{origin}}),edgeEnv);
  assert.equal(anonymous.status,401);assert.equal(anonymous.headers.get('access-control-allow-origin'),origin);
});
