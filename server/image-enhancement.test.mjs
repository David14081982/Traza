import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer,configuration} from './index.mjs';
import {createImageEnhancement} from './image-enhancement.mjs';

const env={SUPABASE_URL:'https://test.supabase.co',SUPABASE_ANON_KEY:'public',SUPABASE_SERVICE_ROLE_KEY:'private',OPENAI_API_KEY:'secret',OPENAI_IMAGE_MODEL:'gpt-image-2',OPENAI_IMAGE_COST_CEILING_USD:'0.4',OPENAI_IMAGE_MAX_COST_USD:'0.5',AI_DAILY_BUDGET_USD:'5',ENABLE_COMMERCIAL_TEST:'true',ENABLE_PAID_AI:'true',ENABLE_IMAGE_ENHANCEMENT:'true'};
const png='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aZ1sAAAAASUVORK5CYII=';
const input={imageDataUrl:png,sourceSignature:'a'.repeat(64),prompt:'Soft daylight',operationId:'11111111-1111-4111-8111-111111111111',confirmCost:true};
const user={id:'22222222-2222-4222-8222-222222222222'};
function harness({budget='held',replay,providerStatus=200,result}={}){
 const calls=[],providers=[];
 const commercial={rpc:async(name,args)=>{calls.push({name,args});if(name==='reserve_credits')return replay||{status:'held',replayed:false};if(name==='reserve_ai_budget')return {status:budget,replayed:false};if(name==='settle_credits')return {status:args.p_capture?'captured':'released'};return {status:'captured'};}};
 const fetchImpl=async(url,options)=>{providers.push({url,options});return new Response(JSON.stringify(result||{data:[{b64_json:png.split(',')[1]}]}),{status:providerStatus});};
 return {run:createImageEnhancement(configuration(env),commercial,fetchImpl),calls,providers};
}
test('image capability requires all flags, explicit price/model, credits and daily budget',()=>{
 assert.equal(configuration(env).imageEnhancement.enabled,true);
 for(const key of ['OPENAI_IMAGE_MODEL','OPENAI_IMAGE_COST_CEILING_USD','OPENAI_IMAGE_MAX_COST_USD','AI_DAILY_BUDGET_USD','SUPABASE_SERVICE_ROLE_KEY','ENABLE_COMMERCIAL_TEST','ENABLE_PAID_AI','ENABLE_IMAGE_ENHANCEMENT'])assert.equal(configuration({...env,[key]:''}).imageEnhancement.enabled,false,key);
 assert.equal(configuration({...env,OPENAI_IMAGE_MAX_COST_USD:'0.1'}).imageEnhancement.enabled,false);
});
test('valid image reserves 15 credits and global money before the single official image edit request',async()=>{
 const h=harness(),original=structuredClone(input),result=await h.run(user,input);
 assert.deepEqual(input,original);assert.equal(result.sourceSignature,input.sourceSignature);assert.equal(result.geometryModified,false);assert.equal(result.geometryVerified,false);
 assert.equal(h.calls[0].args.p_kind,'render');assert.equal(h.calls[1].args.p_max_micros,400000);assert.equal(h.calls[1].args.p_daily_micros,5000000);
 assert.equal(h.providers.length,1);assert.equal(h.providers[0].url,'https://api.openai.com/v1/images/edits');
 const body=JSON.parse(h.providers[0].options.body);assert.deepEqual(body.images,[{image_url:png}]);assert.equal(body.n,1);assert.equal(body.output_format,'png');assert.equal(body.model,'gpt-image-2');assert.equal(body.quality,'high');assert.equal(body.size,'1024x1024');
 assert.equal(h.calls[2].name,'settle_ai_budget');assert.equal(h.calls[2].args.p_estimated_micros,400000);assert.equal(h.calls[3].args.p_capture,true);
});
test('missing confirmation, remote images, injected model and malformed signatures never reserve or call provider',async()=>{
 for(const altered of [{confirmCost:false},{imageDataUrl:'https://private.example/image.png'},{model:'arbitrary'},{sourceSignature:'invalid'},{imageDataUrl:'data:image/png;base64,YmFk'}]){const h=harness();await assert.rejects(()=>h.run(user,{...input,...altered}),error=>error.status===400);assert.equal(h.calls.length,0);assert.equal(h.providers.length,0);}
});
test('budget exhaustion releases credits and makes zero image requests',async()=>{
 const h=harness({budget:'exhausted'});await assert.rejects(()=>h.run(user,input),error=>error.status===429);assert.equal(h.providers.length,0);assert.equal(h.calls.at(-1).name,'settle_credits');assert.equal(h.calls.at(-1).args.p_capture,false);
});
test('captured replay returns stored bitmap without money reserve or provider request',async()=>{
 const stored={...input,result:true},h=harness({replay:{replayed:true,status:'captured',result:stored}});assert.deepEqual(await h.run(user,input),stored);assert.equal(h.providers.length,0);assert.equal(h.calls.length,1);
});
test('provider errors and invalid images release credits but retain conservative estimated provider expense',async()=>{
 for(const setup of [{providerStatus:500},{result:{data:[{b64_json:'invalid'}]}}]){const h=harness(setup);await assert.rejects(()=>h.run(user,input),error=>error.status===502);assert.equal(h.providers.length,1);assert.equal(h.calls.at(-2).name,'settle_ai_budget');assert.equal(h.calls.at(-2).args.p_estimated_micros,400000);assert.equal(h.calls.at(-1).args.p_capture,false);}
});
test('HTTP disabled flags reject before authentication or provider requests',async()=>{
 let calls=0;const server=createServer({env:{},fetchImpl:async()=>{calls++;throw new Error('Unexpected network');}});await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 try{const response=await fetch(`http://127.0.0.1:${server.address().port}/api/image-enhancement`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(input)});assert.equal(response.status,503);assert.equal(calls,0);}finally{await new Promise(resolve=>server.close(resolve));}
});
test('HTTP authenticated render uses server price and returns independent PNG',async()=>{
 const h=harness();const server=createServer({env,fetchImpl:async(url,options)=>{if(url.endsWith('/auth/v1/user'))return Response.json(user);if(url.includes('/rest/v1/rpc/')){const name=url.split('/').at(-1),args=JSON.parse(options.body);h.calls.push({name,args});return Response.json({status:name==='settle_credits'?'captured':'held',replayed:false});}h.providers.push({url,options});return Response.json({data:[{b64_json:png.split(',')[1]}]});}});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));try{const response=await fetch(`http://127.0.0.1:${server.address().port}/api/image-enhancement`,{method:'POST',headers:{Authorization:'Bearer test.token','Content-Type':'application/json',Origin:'http://localhost:5173'},body:JSON.stringify(input)});assert.equal(response.status,200);assert.equal((await response.json()).credits,15);assert.equal(h.providers.length,1);assert.equal(h.calls[0].args.p_kind,'render');}finally{await new Promise(resolve=>server.close(resolve));}
});
