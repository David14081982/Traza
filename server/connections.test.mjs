import test from 'node:test';
import assert from 'node:assert/strict';
import {createConnectionChecks} from './connections.mjs';
import {configuration,createServer} from './index.mjs';
import {supabaseHeaders} from './supabase-rest.mjs';
const json=(value,status=200)=>new Response(JSON.stringify(value),{status,headers:{'Content-Type':'application/json'}});
const env={APP_ORIGIN:'http://localhost:5173',SUPABASE_URL:'https://example.supabase.co',SUPABASE_PUBLISHABLE_KEY:'sb_publishable_test',SUPABASE_SECRET_KEY:'sb_secret_never_return',OPENAI_API_KEY:'openai_never_return',OPENAI_MODEL:'explicit-model',STRIPE_SECRET_KEY:'sk_test_never_return',STRIPE_WEBHOOK_SECRET:'whsec_never_return',HF_API_KEY:'hf_never_return'};
const tableNames=['projects','project_versions','billing_events','commercial_accounts','commercial_admins','commercial_orders','commercial_prices','credit_batches','credit_operations','credit_ledger','project_entitlements','ai_daily_budgets','ai_cost_operations'];
const functionNames=['commercial_account_snapshot','reserve_credits','settle_credits','create_test_order','apply_test_billing_event','reserve_ai_budget','settle_ai_budget','ai_budget_snapshot','image_enhancement_capability','commercial_admin_accounts','commercial_admin_account_detail'];
const paths=()=>Object.fromEntries([...tableNames.map(name=>`/${name}`),...functionNames.map(name=>`/rpc/${name}`)].map(name=>[name,{}]));
const success=async(url)=>{
 if(url.endsWith('/auth/v1/health'))return json({name:'GoTrue',version:'v2'});
 if(url.endsWith('/rest/v1/'))return json({paths:paths()});
 if(url.includes('/storage/'))return json({id:'sketches',public:false});
 if(url.includes('openai.com'))return json({object:'model',id:'explicit-model'});
 if(url.includes('stripe.com'))return json({object:'balance',livemode:false,available:[{amount:999999999,currency:'mxn'}]});
 throw new Error('Unexpected URL');
};
async function withServer(options,run){const server=createServer(options);await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));try{await run(`http://127.0.0.1:${server.address().port}`);}finally{await new Promise(resolve=>{server.close(resolve);server.closeAllConnections();});}}
const post=(url,payload,headers={})=>fetch(url+'/api/connections',{method:'POST',headers:{Origin:'http://localhost:5173','Content-Type':'application/json',...headers},body:JSON.stringify(payload)});

test('connection inventory never contacts providers or exposes values; missing credentials stay unverified',async()=>{
 let calls=0;const checks=createConnectionChecks(configuration({}),async()=>{calls++;throw new Error('Unexpected');});
 assert.ok(checks.snapshot().providers.every(row=>!row.configured&&!row.verified));
 await checks.verify();assert.equal(calls,0);assert.ok(checks.snapshot().providers.every(row=>row.checkedAt===null));
});
test('configured credentials are not verified until real GET probes succeed; probes never generate or return secrets/balances',async()=>{
 const calls=[];const checks=createConnectionChecks(configuration(env),async(url,options)=>{calls.push({url,options});return success(url);});
 assert.ok(checks.snapshot().providers.every(row=>row.configured&&!row.verified));
 const result=await checks.verify();
 assert.ok(result.providers.filter(row=>row.provider!=='higgsfield').every(row=>row.verified));
 assert.equal(result.providers.find(row=>row.provider==='higgsfield').verified,false);
 assert.ok(calls.every(call=>call.options.method==='GET'&&call.options.redirect==='error'));
 assert.ok(calls.every(call=>!call.url.includes('responses')&&!call.url.includes('checkout')&&!call.url.includes('higgsfield')));
 const serialized=JSON.stringify(result);for(const secret of [env.SUPABASE_SECRET_KEY,env.OPENAI_API_KEY,env.STRIPE_SECRET_KEY,env.HF_API_KEY,'999999999'])assert.equal(serialized.includes(secret),false);
 assert.deepEqual(supabaseHeaders('sb_secret_value'),{apikey:'sb_secret_value'});
 assert.deepEqual(supabaseHeaders('legacy-jwt'),{apikey:'legacy-jwt',Authorization:'Bearer legacy-jwt'});
});
test('missing exposed migration objects and public photo bucket cannot report verified',async()=>{
 const checks=createConnectionChecks(configuration(env),async url=>{
  if(url.endsWith('/rest/v1/')){const visible=paths();delete visible['/rpc/reserve_ai_budget'];return json({paths:visible});}
  if(url.includes('/storage/'))return json({id:'sketches',public:true});
  return success(url);
 });
 const row=(await checks.verify('supabase')).providers.find(row=>row.provider==='supabase');
 assert.equal(row.verified,false);assert.equal(row.migrations.find(item=>item.id==='ai-budget.sql').state,'missing');
 assert.equal(row.checks.find(item=>item.id==='private_sketch_bucket').code,'unsafe_storage');
});
test('provider failures are sanitized and verification expires after five minutes',async()=>{
 let clock=Date.now();const checks=createConnectionChecks(configuration(env),success,()=>clock);
 await checks.verify('openai');assert.equal(checks.summary().openai.verified,true);
 clock+=300001;assert.equal(checks.summary().openai.verified,false);
 const rejected=createConnectionChecks(configuration(env),async()=>json({error:{message:env.OPENAI_API_KEY}},401));
 const result=await rejected.verify('openai');assert.equal(result.providers[1].checks[0].code,'credentials_rejected');assert.equal(JSON.stringify(result).includes(env.OPENAI_API_KEY),false);
});
test('local diagnostic endpoint requires exact origin for probes and does not accept credentials or arbitrary URLs',async()=>{
 let calls=0;
 await withServer({env:{},fetchImpl:async()=>{calls++;throw new Error('Unexpected');}},async url=>{
  assert.equal((await fetch(url+'/api/connections')).status,200);
  assert.equal((await post(url,{},{Origin:'https://evil.example'})).status,403);
  assert.equal((await post(url,{apiKey:'do-not-return'})).status,400);
  assert.equal((await post(url,{provider:'http://169.254.169.254'})).status,400);
  assert.equal((await post(url,{})).status,200);assert.equal(calls,0);
 });
});
test('production diagnostics require a verified administrator, ignoring client role metadata',async()=>{
 const user='11111111-1111-4111-8111-111111111111';let probes=0;
 await withServer({env:{...env,NODE_ENV:'production',APP_ORIGIN:'https://traza.example'},fetchImpl:async url=>{
  if(url.includes('/auth/v1/user'))return json({id:user,user_metadata:{role:'admin'}});
  if(url.includes('/commercial_admins?'))return json([]);
  probes++;return success(url);
 }},async url=>{
  assert.equal((await fetch(url+'/api/connections')).status,401);
  assert.equal((await fetch(url+'/api/connections',{headers:{Authorization:'Bearer valid.token'}})).status,403);
  assert.equal(probes,0);
 });
});
test('Supabase modern keys retain legacy compatibility and reject secret keys in the public slot',()=>{
 assert.equal(configuration(env).serviceKey,env.SUPABASE_SECRET_KEY);
 assert.equal(configuration(env).supabaseKey,env.SUPABASE_PUBLISHABLE_KEY);
 assert.throws(()=>configuration({...env,SUPABASE_PUBLISHABLE_KEY:'sb_secret_accidental'}),/pública/);
 assert.throws(()=>configuration({...env,SUPABASE_URL:'https://user:secret@supabase.co'}),/HTTPS/);
 assert.throws(()=>configuration({...env,SUPABASE_URL:'http://169.254.169.254'}),/HTTPS/);
});
