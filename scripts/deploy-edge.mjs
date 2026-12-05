import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
import {configuration} from '../server/index.mjs';
try{process.loadEnvFile()}catch(e){if(e.code!=='ENOENT')throw e}
const origin='https://david14081982.github.io';
const url=new URL(process.env.SUPABASE_URL);
assert.equal(url.origin,new URL(process.env.VITE_SUPABASE_URL).origin);
const ref=url.hostname.split('.')[0];
const endpoint='https://api.supabase.com/v1/projects/'+ref;
const headers={Authorization:'Bearer '+process.env.SUPABASE_ACCESS_TOKEN};
async function api(path,options={}){const r=await fetch(endpoint+path,{...options,headers:{...headers,...options.headers},signal:AbortSignal.timeout(120000)});if(!r.ok)throw Error('Supabase '+path+' HTTP '+r.status+': '+(await r.text()).slice(0,250));const text=await r.text();return text?JSON.parse(text):null}
const project=await api('');assert.equal(project.name.toUpperCase(),'TRAZA');
const keys=['SUPABASE_URL','SUPABASE_PUBLISHABLE_KEY','SUPABASE_SECRET_KEY','OPENAI_API_KEY','OPENAI_MODEL','OPENAI_REASONING_EFFORT','OPENAI_INPUT_USD_PER_1M','OPENAI_OUTPUT_USD_PER_1M','OPENAI_MODEL_MAX_INPUT_TOKENS','OPENAI_MAX_COST_USD','ENABLE_PAID_AI','AI_DAILY_BUDGET_USD','ENABLE_IMAGE_ENHANCEMENT','OPENAI_IMAGE_MODEL','OPENAI_IMAGE_COST_CEILING_USD','OPENAI_IMAGE_MAX_COST_USD'];
const runtime=Object.fromEntries(keys.filter(k=>process.env[k]).map(k=>[k,process.env[k]]));
Object.assign(runtime,{APP_ORIGIN:origin,API_ORIGIN:url.origin,NODE_ENV:'production',TRAZA_FREE_ACCESS:'true',ENABLE_STRIPE_TEST:'false',ENABLE_COMMERCIAL_TEST:'false'});
assert.equal(configuration(runtime).status.ai,true);assert.equal(runtime.AI_DAILY_BUDGET_USD,'3');
if(runtime.ENABLE_IMAGE_ENHANCEMENT==='true'){assert.equal(configuration(runtime).imageEnhancement.enabled,true);assert(Number(runtime.OPENAI_IMAGE_MAX_COST_USD)<=Number(runtime.AI_DAILY_BUDGET_USD));}
await api('/secrets',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify([{name:'TRAZA_RUNTIME_CONFIG',value:JSON.stringify(runtime)}])});
const file=await fs.readFile('artifacts/edge/index.js');
for(const key of ['OPENAI_API_KEY','SUPABASE_SECRET_KEY','SUPABASE_ACCESS_TOKEN'])if(process.env[key]&&file.includes(Buffer.from(process.env[key])))throw Error('Private value in bundle');
const form=new FormData();form.set('metadata',JSON.stringify({name:'TRAZA API',entrypoint_path:'index.js',verify_jwt:false}));form.append('file',new Blob([file],{type:'application/javascript'}),'index.js');
const result=await api('/functions/deploy?slug=traza-api',{method:'POST',body:form});
console.log(JSON.stringify({slug:result.slug,status:result.status,version:result.version,authorization:'Supabase user verification inside TRAZA API'}));
const before=await api('/config/auth');const entries=(before.uri_allow_list||'').split(',').filter(Boolean);
const redirect=origin+'/Traza/';
await api('/config/auth',{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({site_url:redirect,uri_allow_list:[...new Set([...entries,redirect,redirect+'**'])].join(',')})});
const after=await api('/config/auth');assert.equal(after.site_url,redirect);assert.equal(after.mailer_autoconfirm,before.mailer_autoconfirm);
console.log('TRAZA auth redirects updated; existing redirects and confirmation preserved.');
