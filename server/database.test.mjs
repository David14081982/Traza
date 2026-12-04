import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { PGlite } from '@electric-sql/pglite'

// Actual PostgreSQL/WASM executes the unchanged migrations and every RLS policy.
// Supabase-specific auth/storage tables and session identity are minimal fixtures.
// PGlite serializes one connection: these tests do not certify hosted concurrency,
// JWT verification, PostgREST privileges, Storage APIs, Stripe or Supabase uptime.
test('real SQL migrations, RLS, revisions and TEST commercial accounting', { timeout: 180000 }, async t => {
  const db = new PGlite()
  const role = (name, user, sql, params = []) => db.transaction(async tx => {
    await tx.exec(`set local role ${name}`)
    if (user) await tx.query("select set_config('request.jwt.claim.sub',$1,true)", [user])
    return tx.query(sql, params)
  })
  const asUser = (user, sql, params) => role('authenticated', user, sql, params)
  const service = (sql, params) => role('service_role', null, sql, params)
  const user = async () => { const id = randomUUID(); await db.query('insert into auth.users(id) values($1)', [id]); return id }
  const save = (owner, id, revision = null, name = 'Proyecto real') => asUser(owner, 'select * from public.save_project($1,$2,$3,$4)', [id, name, { id, name, rooms: [] }, revision])
  const snapshot = async owner => (await service('select public.commercial_account_snapshot($1) as data', [owner])).rows[0].data
  const reserve = async (owner, id, kind = 'interpret', hash = 'a'.repeat(64)) => (await service('select public.reserve_credits($1,$2,$3,$4) as data', [owner, id, kind, hash])).rows[0].data
  const settle = async (owner, id, capture, result = null) => (await service('select public.settle_credits($1,$2,$3,$4) as data', [owner, id, capture, result])).rows[0].data
  const order = async (owner, product, project = null, id = randomUUID()) => (await service('select * from public.create_test_order($1,$2,$3,$4)', [owner, id, product, project])).rows[0]
  const event = async (row, type = 'checkout.session.completed', extra = {}, eventId = `evt_test_${randomUUID()}`) => (await service('select public.apply_test_billing_event($1,$2) as data', [{ id: eventId, type, livemode: false }, { orderId: row.id, userId: row.user_id, amount: row.amount, currency: 'mxn', checkoutId: `cs_test_${row.id}`, paymentStatus: 'paid', ...extra }])).rows[0].data
  try {
    await db.exec(`
      create role anon nologin;
      create role authenticated nologin;
      create role service_role nologin bypassrls;
      create schema auth;
      create schema storage;
      create table auth.users(id uuid primary key);
      create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
      create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
      create table storage.objects(id uuid primary key default gen_random_uuid(),bucket_id text references storage.buckets(id),name text not null);
      create function storage.foldername(text) returns text[] language sql immutable as $$ select string_to_array($1,'/') $$;
      alter table storage.objects enable row level security;
      grant usage on schema public,auth,storage to anon,authenticated,service_role;
      grant select,insert,update,delete on storage.objects to authenticated;
    `)
    await db.exec(await readFile(new URL('../supabase/schema.sql', import.meta.url), 'utf8'))
    await db.exec(await readFile(new URL('../supabase/commercial.sql', import.meta.url), 'utf8'))
    await db.exec(await readFile(new URL('../supabase/image-enhancement.sql', import.meta.url), 'utf8'))

    await t.test('advanced render reserves and captures exactly 15 credits with immutable replay and service-only permission', async () => {
      const owner=await user(), id=randomUUID()
      assert.equal((await reserve(owner,id,'render')).status,'held')
      assert.equal((await snapshot(owner)).balances.available,15)
      assert.equal((await snapshot(owner)).balances.reserved,15)
      assert.equal((await reserve(owner,id,'render')).replayed,true)
      await assert.rejects(()=>reserve(owner,id,'sketch'),/identity mismatch/)
      await assert.rejects(()=>asUser(owner,'select public.reserve_credits($1,$2,$3,$4)',[owner,randomUUID(),'render','a'.repeat(64)]),/permission denied/)
      await assert.rejects(()=>asUser(owner,'select public.image_enhancement_capability()'),/permission denied/)
      const result={imageDataUrl:'mock-test-only',sourceSignature:'a'.repeat(64),geometryModified:false}
      assert.equal((await settle(owner,id,true,result)).status,'captured')
      assert.deepEqual((await reserve(owner,id,'render')).result,result)
      assert.equal((await snapshot(owner)).balances.available,15)
      const failed=randomUUID();await reserve(owner,failed,'render');await settle(owner,failed,false)
      assert.equal((await snapshot(owner)).balances.available,15)
      const capability=(await service('select public.image_enhancement_capability() as data')).rows[0].data
      assert.deepEqual(capability,{version:1,credits:15,kind:'render'})
    })

    await t.test('two owners see only their projects and immutable revisions', async () => {
      const a = await user(), b = await user(), pa = randomUUID(), pb = randomUUID()
      assert.equal((await save(a, pa)).rows[0].revision, 1)
      await save(b, pb)
      assert.deepEqual((await asUser(a, 'select id from public.projects')).rows.map(r => r.id), [pa])
      assert.deepEqual((await asUser(b, 'select id from public.projects')).rows.map(r => r.id), [pb])
      assert.equal((await asUser(b, 'update public.projects set name=$1 where id=$2 returning id', ['Ataque', pa])).rows.length, 0)
      assert.equal((await asUser(b, 'delete from public.projects where id=$1 returning id', [pa])).rows.length, 0)
      await assert.rejects(save(b, pa), /duplicate key|limit exceeded|row-level security/i)
      assert.deepEqual((await asUser(a, 'select project_id,revision from public.project_versions')).rows, [{ project_id: pa, revision: 1 }])
      for (const sql of ['delete from public.project_versions', 'update public.project_versions set revision=9', "insert into public.project_versions(project_id,revision,payload) values($1,99,'{}')"]) await assert.rejects(asUser(a, sql, sql.includes('$1') ? [pa] : []), /permission denied/i)
      assert.equal((await save(a, pa, 1, 'Revisión dos')).rows[0].revision, 2)
      const versions = (await asUser(a, 'select revision,payload from public.project_versions order by revision')).rows
      assert.deepEqual(versions.map(v => v.revision), [1, 2])
      assert.equal(versions[0].payload.name, 'Proyecto real')
      assert.equal(versions[1].payload.name, 'Revisión dos')
      await assert.rejects(save(a, pa, 1), /Conflict/i)
      const attempts = await Promise.allSettled([save(a, pa, 2, 'A'), save(a, pa, 2, 'B')])
      assert.equal(attempts.filter(r => r.status === 'fulfilled').length, 1)
      assert.equal((await asUser(a, 'select count(*)::int as n from public.project_versions')).rows[0].n, 3)
      await assert.rejects(role('anon', null, 'select * from public.projects'), /permission denied/i)
    })

    await t.test('private sketch policies enforce the authenticated folder on read/write/delete', async () => {
      const a = await user(), b = await user()
      const object = (await asUser(a, "insert into storage.objects(bucket_id,name) values('sketches',$1) returning id", [`${a}/boceto.png`])).rows[0]
      await assert.rejects(asUser(b, "insert into storage.objects(bucket_id,name) values('sketches',$1)", [`${a}/spoof.png`]), /row-level security/i)
      assert.equal((await asUser(b, 'select * from storage.objects')).rows.length, 0)
      assert.equal((await asUser(b, 'delete from storage.objects where id=$1 returning id', [object.id])).rows.length, 0)
      assert.equal((await asUser(a, 'delete from storage.objects where id=$1 returning id', [object.id])).rows.length, 1)
    })

    await t.test('end users cannot mint credits, mutate ledger, impersonate admins or call service RPCs', async () => {
      const a = await user(), b = await user()
      await snapshot(a); await snapshot(b)
      assert.equal((await asUser(a, 'select * from public.commercial_accounts')).rows.length, 1)
      assert.ok((await asUser(a, 'select * from public.credit_batches')).rows.every(row => row.user_id === a))
      assert.ok((await asUser(a, 'select * from public.credit_ledger')).rows.every(row => row.user_id === a))
      const denied = [
        ['update public.credit_batches set remaining=999', []],
        ['delete from public.credit_ledger', []],
        ['insert into public.commercial_admins(user_id) values($1)', [a]],
        ['select public.commercial_account_snapshot($1)', [b]],
        ['select public.reserve_credits($1,$2,$3,$4)', [a, randomUUID(), 'interpret', 'a'.repeat(64)]],
        ['select public.apply_test_billing_event($1,$2)', [{ id: 'fake', livemode: false }, {}]],
        ['select public.commercial_grant($1,$2,$3,999,now())', [a, 'forged', 'promo']],
      ]
      for (const [sql, params] of denied) await assert.rejects(asUser(a, sql, params), /permission denied/i)
      await assert.rejects(service('select public.commercial_admin_snapshot($1)', [a]), /ADMIN_REQUIRED/)
    })

    await t.test('welcome grant, reservations, capture, refund and replay reconcile exactly once', async () => {
      const a = await user(), b = await user(), op = randomUUID()
      assert.equal((await snapshot(a)).balances.available, 30)
      assert.equal((await snapshot(a)).balances.available, 30)
      assert.deepEqual(await reserve(a, op), { status: 'held', replayed: false })
      assert.equal((await reserve(a, op)).replayed, true)
      assert.deepEqual((await snapshot(a)).balances, { available: 28, reserved: 2 })
      await assert.rejects(reserve(a, op, 'sketch'), /identity mismatch/i)
      await assert.rejects(reserve(b, op), /identity mismatch/i)
      await assert.rejects(settle(a, op, true), /Successful result required/)
      assert.equal((await settle(a, op, true, { project: 'validated' })).status, 'captured')
      assert.equal((await settle(a, op, true, { project: 'repeated' })).result.project, 'validated')
      assert.equal((await reserve(a, op)).result.project, 'validated')
      assert.deepEqual((await snapshot(a)).balances, { available: 28, reserved: 0 })
      const failed = randomUUID(); await reserve(a, failed, 'sketch')
      assert.deepEqual((await snapshot(a)).balances, { available: 20, reserved: 8 })
      assert.equal((await settle(a, failed, false)).status, 'released')
      await settle(a, failed, false)
      assert.deepEqual((await snapshot(a)).balances, { available: 28, reserved: 0 })
      const rows = (await db.query('select amount,reason from public.credit_ledger where user_id=$1 order by id', [a])).rows
      assert.deepEqual(rows.map(r => r.amount), [30, -2, 0])
    })

    await t.test('reservations cannot overspend and interrupted holds expire without consuming credits', async () => {
      const a = await user()
      const ops = [randomUUID(), randomUUID(), randomUUID(), randomUUID()]
      const attempts = await Promise.allSettled(ops.map(id => reserve(a, id, 'sketch')))
      assert.equal(attempts.filter(r => r.status === 'fulfilled').length, 3)
      assert.match(String(attempts.find(r => r.status === 'rejected').reason), /INSUFFICIENT_CREDITS/)
      assert.deepEqual((await snapshot(a)).balances, { available: 6, reserved: 24 })
      await db.query("update public.credit_operations set expires_at=now()-interval '1 second' where user_id=$1", [a])
      assert.deepEqual((await snapshot(a)).balances, { available: 30, reserved: 0 })
      assert.ok((await snapshot(a)).operations.every(op => op.status === 'released'))
      await db.query("update public.credit_batches set expires_at=now()-interval '1 second' where user_id=$1", [a])
      assert.equal((await snapshot(a)).balances.available, 0)
      await assert.rejects(reserve(a, randomUUID()), /INSUFFICIENT_CREDITS/)
    })

    await t.test('test purchases reject live/spoofed events and fulfill idempotently at the trusted price', async () => {
      const a = await user(), b = await user(), purchase = await order(a, 'credits25')
      const retry = await order(a, 'credits25', null, purchase.id)
      assert.equal(retry.id, purchase.id)
      await assert.rejects(order(a, 'credits100', null, purchase.id), /identity mismatch/i)
      await assert.rejects(event(purchase, 'checkout.session.completed', { amount: 1 }), /amount mismatch/i)
      await assert.rejects(event(purchase, 'checkout.session.completed', { userId: b }), /identity mismatch|owner|user/i)
      for (const livemode of [true, null, undefined]) await assert.rejects(service('select public.apply_test_billing_event($1,$2)', [{ id: `live-${randomUUID()}`, type: 'checkout.session.completed', livemode }, {}]), /Live events forbidden/)
      const eid = `evt_test_${randomUUID()}`
      assert.equal((await event(purchase, undefined, {}, eid)).fulfillment, true)
      assert.equal((await event(purchase, undefined, {}, eid)).duplicate, true)
      await event(purchase)
      assert.equal((await snapshot(a)).balances.available, 55)
      assert.equal((await db.query('select count(*)::int as n from public.credit_batches where source=$1', [`order:${purchase.id}`])).rows[0].n, 1)
      assert.equal((await asUser(b, 'select * from public.commercial_orders')).rows.length, 0)
    })

    await t.test('Free one-project and Plus five-project limits are enforced by actual triggers', async () => {
      const a = await user(), first = randomUUID()
      await save(a, first)
      await assert.rejects(save(a, randomUUID()), /project limit exceeded/i)
      const plan = await order(a, 'plus_month')
      const start = Math.floor(Date.now() / 1000), end = start + 30 * 86400
      await event(plan, 'invoice.paid', { invoiceId: `in_test_${plan.id}`, subscriptionId: `sub_test_${plan.id}`, periodStart: start, periodEnd: end })
      assert.equal((await snapshot(a)).account.plan, 'plus')
      assert.equal((await snapshot(a)).limits.projects, 5)
      assert.equal((await snapshot(a)).balances.available, 80)
      const additional = []
      for (let i = 0; i < 4; i++) { const id = randomUUID(); additional.push(id); await save(a, id) }
      await assert.rejects(save(a, randomUUID()), /project limit exceeded/i)
      await event(plan, 'invoice.paid', { invoiceId: `in_test_${plan.id}`, subscriptionId: `sub_test_${plan.id}`, periodStart: start, periodEnd: end })
      assert.equal((await snapshot(a)).balances.available, 80)
      await db.query("update public.commercial_accounts set period_end=now()-interval '1 second' where user_id=$1", [a])
      assert.equal((await snapshot(a)).account.plan, 'free')
      const earliest = (await db.query('select id from public.projects where owner_id=$1 order by created_at,id limit 1', [a])).rows[0].id
      assert.equal((await save(a, earliest, 1)).rows[0].revision, 2)
      const blocked = additional.find(id => id !== earliest)
      await assert.rejects(save(a, blocked, 1), /project limit exceeded/i)
      const b = await user()
      await assert.rejects(asUser(a, "update public.projects set created_at='1900-01-01',owner_id=$1 where id=$2", [b, blocked]), /project limit exceeded/i)
    })

    await t.test('annual subscriptions grant monthly allowances, skip expired months and honor cancellation', async () => {
      const a = await user(), annual = await order(a, 'plus_year')
      const now = Math.floor(Date.now() / 1000), subscriptionId = `sub_test_${annual.id}`
      const fresh = { invoiceId: `in_test_${annual.id}`, subscriptionId, periodStart: now, periodEnd: now + 365 * 86400 }
      await event(annual, 'invoice.paid', fresh)
      assert.equal((await snapshot(a)).balances.available, 80, 'Annual payment grants 50 monthly credits plus 30 welcome, not 600 upfront')
      await event(annual, 'invoice.paid', fresh)
      assert.equal((await snapshot(a)).balances.available, 80)
      await event(annual, 'customer.subscription.updated', { subscriptionId, status: 'active', cancelAtPeriodEnd: true })
      assert.equal((await snapshot(a)).account.status, 'cancel_at_period_end')
      assert.equal((await snapshot(a)).account.plan, 'plus')
      await event(annual, 'customer.subscription.deleted', { subscriptionId })
      assert.equal((await snapshot(a)).account.plan, 'free')

      const b = await user(), older = await order(b, 'plus_year')
      const past = { invoiceId: `in_test_${older.id}`, subscriptionId: `sub_test_${older.id}`, periodStart: now - 125 * 86400, periodEnd: now + 240 * 86400 }
      await event(older, 'invoice.paid', past)
      // Expire the welcome batch to isolate annual allowance behavior. The past
      // invoice itself sets next_credit_at to an old month, exercising real SQL.
      await db.query("update public.credit_batches set expires_at=now()-interval '1 second' where user_id=$1 and kind='promo'", [b])
      const current = await snapshot(b)
      assert.equal(current.balances.available, 50, 'Missed expired months do not accumulate')
      assert.equal((await db.query("select count(*)::int as n from public.credit_batches where user_id=$1 and kind='plan'", [b])).rows[0].n, 2, 'Only the original expired cycle and current monthly cycle are granted')
      assert.ok(new Date(current.account.next_credit_at).getTime() > Date.now())
      await event(older, 'invoice.paid', past)
      assert.equal((await snapshot(b)).balances.available, 50, 'Invoice replay and catch-up replay cannot grant a second current allowance')
      await db.query("update public.commercial_accounts set period_end=now()-interval '1 second' where user_id=$1", [b])
      assert.equal((await snapshot(b)).account.plan, 'free')
    })

    await t.test('individual test purchase grants only its project and expires after its editing window', async () => {
      const a = await user(), extra = randomUUID()
      await save(a, randomUUID())
      const purchase = await order(a, 'project', extra)
      await event(purchase)
      await save(a, extra)
      await assert.rejects(save(a, randomUUID()), /project limit exceeded/i)
      const entitlement = (await asUser(a, 'select * from public.project_entitlements')).rows[0]
      assert.equal(entitlement.project_id, extra)
      const days = (new Date(entitlement.expires_at).getTime() - Date.now()) / 86400000
      assert.ok(days > 89 && days <= 90.01)
      await db.query("update public.project_entitlements set expires_at=now()-interval '1 second' where user_id=$1", [a])
      await assert.rejects(save(a, extra, 1), /editing period has expired/i)
    })

    await t.test('admin price updates require role and auditable reason without changing existing orders', async () => {
      const a = await user(), b = await user(), purchase = await order(b, 'credits25')
      await assert.rejects(service('select public.update_commercial_price($1,$2,$3,true,$4)', [a, 'credits25', 10000, 'Prueba de cambio']), /ADMIN_REQUIRED/)
      await db.query('insert into public.commercial_admins(user_id) values($1)', [a])
      await assert.rejects(service('select public.update_commercial_price($1,$2,$3,true,$4)', [a, 'credits25', 10000, 'no']), /reason/i)
      await service('select public.update_commercial_price($1,$2,$3,true,$4)', [a, 'credits25', 10000, 'Cambio de precio de prueba'])
      const admin = (await service('select public.commercial_admin_snapshot($1) as data', [a])).rows[0].data
      assert.equal(admin.audit.length, 1)
      assert.equal(admin.audit[0].actor_id, a)
      assert.equal(admin.prices.find(p => p.product === 'credits25').amount, 10000)
      await event(purchase)
      assert.equal((await snapshot(b)).balances.available, 55)
      await assert.rejects(asUser(a, 'select * from public.commercial_audit'), /permission denied/i)
    })
    await t.test('free access removes subscriptions without weakening isolation or operation identity',async()=>{
      await db.exec(await readFile(new URL('../supabase/free-access.sql',import.meta.url),'utf8'));
      const a=await user(),b=await user(),ids=[randomUUID(),randomUUID(),randomUUID()];
      for(const id of ids)assert.equal((await save(a,id)).rows[0].revision,1);
      assert.equal((await asUser(b,'select id from public.projects')).rows.length,0);
      assert.equal((await asUser(b,'update public.projects set name=$1 where id=$2 returning id',['foreign',ids[0]])).rows.length,0);
      await assert.rejects(()=>asUser(a,'update public.traza_access_settings set free_access=false'),/permission denied/i);
      const op=randomUUID();await reserve(a,op,'render');
      assert.equal((await service('select amount from public.credit_operations where id=$1',[op])).rows[0].amount,0);
      assert.equal((await snapshot(a)).balances.available,30);
      await settle(a,op,true,{verified:'local SQL test'});
      assert.equal((await reserve(a,op,'render')).replayed,true);
      await assert.rejects(()=>reserve(b,op,'render'),/identity mismatch/);
      assert.equal((await snapshot(a)).balances.available,30);
      await service('update public.traza_access_settings set free_access=false');
      await assert.rejects(()=>save(a,randomUUID()),/limit exceeded/);
    });
  } finally { await db.close() }
})
