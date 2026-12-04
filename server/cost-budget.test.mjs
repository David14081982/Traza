import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';

test('global estimated USD budget is transactional and private in PostgreSQL/WASM', async t=>{
 const db=new PGlite();
 const a='11111111-1111-4111-8111-111111111111',b='22222222-2222-4222-8222-222222222222';
 const id=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
 const hash='a'.repeat(64);
 const rpc=async(sql,args)=> (await db.query(sql,args)).rows[0].value;
 const reserve=(owner,op,max,limit=1000)=>rpc('select public.reserve_ai_budget($1,$2,$3,$4,$5) as value',[owner,id(op),hash,max,limit]);
 const settle=(owner,op,cost)=>rpc('select public.settle_ai_budget($1,$2,$3,$4) as value',[owner,id(op),cost,cost===null?'provider not called':'provider usage estimate']);
 const budget=async()=> (await db.query('select * from public.ai_daily_budgets')).rows[0];
 try {
  await db.exec(`create role anon; create role authenticated; create role service_role bypassrls;
   create schema auth; create table auth.users(id uuid primary key);
   create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
   create table public.commercial_admins(user_id uuid primary key references auth.users(id));
   grant usage on schema auth,public to anon,authenticated,service_role;
   insert into auth.users values('${a}'),('${b}');`);
  await db.exec(await readFile(new URL('../supabase/ai-budget.sql',import.meta.url),'utf8'));

  await t.test('active reservations across accounts exhaust one shared daily ceiling',async()=>{
   assert.equal((await reserve(a,1,400)).status,'held');assert.equal((await reserve(b,2,500)).status,'held');
   assert.equal((await reserve(a,3,200)).status,'exhausted');
   assert.equal(Number((await budget()).reserved_micros),900);
   assert.equal((await reserve(b,2,500)).replayed,true);
   assert.equal(Number((await budget()).reserved_micros),900);
   await assert.rejects(()=>reserve(a,2,500),/identity mismatch/);
  });
  await t.test('capture and release are idempotent and only charge the estimated usage',async()=>{
   assert.equal((await settle(a,1,100)).status,'captured');await settle(a,1,999);
   assert.equal((await settle(b,2,null)).status,'released');await settle(b,2,999);
   assert.equal(Number((await budget()).spent_micros),100);assert.equal(Number((await budget()).reserved_micros),0);
   assert.equal((await reserve(a,3,200)).status,'held');await settle(a,3,150);
   assert.equal(Number((await budget()).spent_micros),250);
  });
  await t.test('interrupted calls conservatively spend their maximum and cannot bypass the daily cap',async()=>{
   await reserve(b,4,300);
   await db.query('update public.ai_cost_operations set expires_at=now()-interval \'1 minute\' where id=$1',[id(4)]);
   assert.equal((await reserve(a,5,500)).status,'exhausted');
   assert.equal(Number((await budget()).spent_micros),550);assert.equal(Number((await budget()).reserved_micros),0);
   const operation=(await db.query('select status,estimated_micros from public.ai_cost_operations where id=$1',[id(4)])).rows[0];
   assert.equal(operation.status,'captured');assert.equal(Number(operation.estimated_micros),300);
  });
  await t.test('lower limits commit even on denial; higher config cannot expand today’s limit',async()=>{
   assert.equal((await reserve(a,6,100,600)).status,'exhausted');
   assert.equal(Number((await budget()).limit_micros),600);
   assert.equal((await reserve(a,6,100,5000)).status,'exhausted');
   assert.equal(Number((await budget()).limit_micros),600);
   assert.equal((await reserve(a,7,50,600)).status,'held');
  });
  await t.test('client roles cannot reserve, settle, raise budgets or inspect another account',async()=>{
   await db.exec(`set role authenticated; set request.jwt.claim.sub='${a}';`);
   await assert.rejects(()=>reserve(a,8,1),/permission denied/);
   await assert.rejects(()=>settle(a,7,null),/permission denied/);
   await assert.rejects(()=>db.exec('update public.ai_daily_budgets set limit_micros=999999'),/permission denied/);
   const others=await db.query('select id from public.ai_cost_operations where user_id=$1',[b]);assert.equal(others.rows.length,0);
   const own=await db.query('select id from public.ai_cost_operations');assert.ok(own.rows.length>0);
   await db.exec('reset role');
   await assert.rejects(()=>rpc('select public.ai_budget_snapshot($1,true) as value',[a]),/ADMIN_REQUIRED/);
   await db.query('insert into public.commercial_admins values($1)',[a]);
   const admin=await rpc('select public.ai_budget_snapshot($1,true) as value',[a]);
   assert.equal(admin.estimated,true);assert.equal(admin.currency,'USD');assert.equal(Number(admin.daily.spent_micros),550);
   const user=await rpc('select public.ai_budget_snapshot($1,false) as value',[b]);
   assert.equal(user.daily,null);assert.ok(user.operations.every(op=>op.user_id===b));
  });
 } finally {await db.close();}
});
