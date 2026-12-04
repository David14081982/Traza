import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import {PGlite} from '@electric-sql/pglite';
import {createServer} from './index.mjs';
const env={SUPABASE_URL:'https://test.supabase.co',SUPABASE_ANON_KEY:'public',SUPABASE_SERVICE_ROLE_KEY:'secret',ENABLE_COMMERCIAL_TEST:'true',AI_DAILY_BUDGET_USD:'5'};
const actor='11111111-1111-4111-8111-111111111111',owner='22222222-2222-4222-8222-222222222222';
async function serve(options,run){const server=createServer(options);await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));try{await run(`http://127.0.0.1:${server.address().port}`);}finally{await new Promise(resolve=>{server.close(resolve);server.closeAllConnections();});}}
const headers={Authorization:'Bearer valid.token',Origin:'http://localhost:5173'};
test('HTTP admin user reads use authenticated actor and bounded pagination, never metadata roles',async()=>{
 const calls=[];await serve({env,fetchImpl:async(url,options)=>{
  if(url.endsWith('/auth/v1/user'))return Response.json({id:actor,user_metadata:{role:'admin'}});
  const args=JSON.parse(options.body);calls.push({url,args});
  if(url.endsWith('commercial_admin_accounts'))return Response.json({testMode:true,accounts:[],nextCursor:null});
  if(url.endsWith('commercial_admin_account_detail'))return Response.json({testMode:true,account:{user_id:owner},balances:{available:30,reserved:0},operations:{page:2,items:[],hasMore:false}});
  if(url.endsWith('ai_budget_snapshot'))return Response.json({currency:'USD',estimated:true,operations:[],daily:null});
  throw new Error('Unexpected provider');
 }},async url=>{
  assert.equal((await fetch(url+'/api/admin/accounts?limit=10&after='+owner,{headers})).status,200);
  assert.deepEqual(calls[0].args,{p_actor:actor,p_after:owner,p_limit:10});
  const response=await fetch(url+'/api/admin/account?userId='+owner+'&page=2&limit=5',{headers});assert.equal(response.status,200);const result=await response.json();assert.equal(result.account.user_id,owner);assert.equal(result.costs.estimated,true);
  assert.deepEqual(calls[1].args,{p_actor:actor,p_user:owner,p_page:2,p_limit:5});assert.deepEqual(calls[2].args,{p_user:owner,p_admin:false});
  for(const query of ['?limit=51','?limit=-1','?after=bad','?p_actor='+owner,'?limit=1&limit=2'])assert.equal((await fetch(url+'/api/admin/accounts'+query,{headers})).status,400);
  assert.equal((await fetch(url+'/api/admin/account?userId=bad',{headers})).status,400);
  assert.equal(calls.length,3);
 });
});
test('HTTP rejected administrator cannot enumerate accounts or read another account costs',async()=>{
 let costs=0;await serve({env,fetchImpl:async(url)=>{
  if(url.endsWith('/auth/v1/user'))return Response.json({id:actor,user_metadata:{role:'admin'}});
  if(url.endsWith('ai_budget_snapshot')){costs++;throw new Error('Forbidden');}
  return Response.json({message:'ADMIN_REQUIRED'},{status:400});
 }},async url=>{
  assert.equal((await fetch(url+'/api/admin/accounts',{headers})).status,403);
  assert.equal((await fetch(url+'/api/admin/account?userId='+owner,{headers})).status,403);assert.equal(costs,0);
 });
});
test('HTTP no configuration, unauthenticated requests, and foreign origins cannot inspect users',async()=>{
 let calls=0;await serve({env:{},fetchImpl:async()=>{calls++;throw new Error('No network');}},async url=>{assert.equal((await fetch(url+'/api/admin/accounts',{headers})).status,503)});assert.equal(calls,0);
 await serve({env,fetchImpl:async()=>{calls++;throw new Error('No network');}},async url=>{assert.equal((await fetch(url+'/api/admin/accounts')).status,401);assert.equal((await fetch(url+'/api/admin/accounts',{headers:{...headers,Origin:'https://foreign.example'}})).status,403)});assert.equal(calls,0);
});
test('SQL admin pages and detail are authorized, read-only, private and paginate without duplicate accounts',{timeout:180000},async()=>{
 const db=new PGlite();const rpc=async(name,args)=>(await db.query(`select public.${name}(${args.map((_,i)=>'$'+(i+1)).join(',')}) as value`,args)).rows[0].value;
 try {
  await db.exec(`create role anon;create role authenticated;create role service_role bypassrls;
   create schema auth;create schema storage;create table auth.users(id uuid primary key);
   create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
   create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
   create table storage.objects(id uuid primary key default gen_random_uuid(),bucket_id text references storage.buckets(id),name text not null);
   create function storage.foldername(text) returns text[] language sql immutable as $$ select string_to_array($1,'/') $$;
   alter table storage.objects enable row level security;grant usage on schema public,auth,storage to anon,authenticated,service_role;grant select,insert,update,delete on storage.objects to authenticated;`);
  for(const file of ['schema.sql','commercial.sql','admin-users.sql'])await db.exec(await readFile(new URL('../supabase/'+file,import.meta.url),'utf8'));
  const other='33333333-3333-4333-8333-333333333333';
  for(const user of [actor,owner,other]){await db.query('insert into auth.users values($1)',[user]);await rpc('commercial_account_snapshot',[user]);}
  await db.query('insert into public.commercial_admins values($1)',[actor]);
  await assert.rejects(()=>rpc('commercial_admin_accounts',[owner,null,20]),/ADMIN_REQUIRED/);
  await assert.rejects(()=>rpc('commercial_admin_account_detail',[owner,actor,0,20]),/ADMIN_REQUIRED/);
  await assert.rejects(()=>rpc('commercial_admin_accounts',[actor,null,51]),/INVALID_PAGE/);
  await assert.rejects(()=>rpc('commercial_admin_account_detail',[actor,randomUUID(),0,20]),/ACCOUNT_NOT_FOUND/);
  const page1=await rpc('commercial_admin_accounts',[actor,null,2]),page2=await rpc('commercial_admin_accounts',[actor,page1.nextCursor,2]);
  assert.equal(page1.accounts.length,2);assert.equal(page2.accounts.length,1);assert.equal(page2.nextCursor,null);assert.deepEqual([...page1.accounts,...page2.accounts].map(a=>a.user_id),[actor,owner,other]);
  const operation=randomUUID(),pending=randomUUID();await rpc('reserve_credits',[owner,operation,'interpret','a'.repeat(64)]);await rpc('settle_credits',[owner,operation,true,{secretPrompt:'never return image or request payload'}]);await rpc('reserve_credits',[owner,pending,'sketch','b'.repeat(64)]);
  const before=(await db.query('select count(*) as n from public.credit_ledger')).rows[0].n;
  const detail=await rpc('commercial_admin_account_detail',[actor,owner,0,1]);assert.equal(detail.operations.items.length,1);assert.equal(detail.operations.hasMore,true);assert.deepEqual(detail.balances,{available:20,reserved:8});
  const next=await rpc('commercial_admin_account_detail',[actor,owner,1,1]);assert.equal(next.operations.items.length,1);assert.notEqual(detail.operations.items[0].id,next.operations.items[0].id);
  const serialized=JSON.stringify(detail);assert.equal(serialized.includes('request_hash'),false);assert.equal(serialized.includes('secretPrompt'),false);assert.equal(serialized.includes('subscription_id'),false);
  await db.query("update public.credit_operations set expires_at=now()-interval '1 minute' where id=$1",[pending]);
  const expired=await rpc('commercial_admin_account_detail',[actor,owner,0,20]);assert.deepEqual(expired.balances,{available:28,reserved:0});
  assert.equal((await db.query('select status from public.credit_operations where id=$1',[pending])).rows[0].status,'held');assert.equal((await db.query('select count(*) as n from public.credit_ledger')).rows[0].n,before);
  await db.query("update public.commercial_accounts set plan='plus',period_end=now()-interval '1 day' where user_id=$1",[owner]);assert.equal((await rpc('commercial_admin_account_detail',[actor,owner,0,20])).account.effectivePlan,'free');
  await db.exec('set role authenticated');await assert.rejects(()=>rpc('commercial_admin_accounts',[actor,null,20]),/permission denied/);await assert.rejects(()=>rpc('commercial_admin_account_detail',[actor,owner,0,20]),/permission denied/);await assert.rejects(()=>rpc('admin_recorded_credit_balance',[owner]),/permission denied/);await db.exec('reset role');
  await db.exec('set role service_role');assert.equal((await rpc('commercial_admin_accounts',[actor,null,20])).accounts.length,3);await db.exec('reset role');
 } finally {await db.close();}
});
