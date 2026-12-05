import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createServer, configuration, CATALOG, validateRequirements } from './index.mjs';
import { prepareRecognition, validateRecognition } from './recognition-schema.mjs';

test('unreadable dimensions remain uncertain without fabricating scale or changing geometry', () => {
  const dimension = { id: 'd1', roomId: null, axis: 'reference', start: { x: .1, y: .2 }, end: { x: .8, y: .2 }, valueM: null, source: 'written', label: 'ilegible', confidence: .95 };
  const input = { coordinateSystem: 'normalized-image', rooms: [], walls: [], openings: [], dimensions: [dimension], annotations: [], warnings: [] };
  const output = prepareRecognition(input);
  assert.equal(output.dimensions[0].source, 'missing');
  assert.equal(output.dimensions[0].valueM, null);
  assert.ok(output.dimensions[0].confidence < .85);
  assert.equal(input.dimensions[0].source, 'written');
  assert.equal(output.warnings.length, 1);
  const collapsed = { ...dimension, end: dimension.start };
  const uncertain = prepareRecognition({ ...input, dimensions: [collapsed] });
  assert.equal(uncertain.dimensions.length, 0);
  assert.match(uncertain.annotations[0].text, /ilegible/);
  assert.throws(() => prepareRecognition({ ...input, dimensions: [{ ...collapsed, valueM: 3 }] }), /longitud/);
  assert.throws(() => prepareRecognition({ ...input, walls: [{ id: 'w', roomId: null, start: dimension.start, end: dimension.start, confidence: 1 }] }), /longitud/);
  const legible = { ...dimension, valueM: 1, label: '1 m' };
  assert.deepEqual(prepareRecognition({ ...input, dimensions: [legible] }).dimensions, [legible]);
});

const enabledEnv = { APP_ORIGIN: 'http://localhost:5173', SUPABASE_URL: 'https://example.supabase.co', SUPABASE_ANON_KEY: 'public', ENABLE_PAID_AI: 'true', OPENAI_API_KEY: 'private', OPENAI_MODEL: 'explicit-model', OPENAI_INPUT_USD_PER_1M: '1', OPENAI_OUTPUT_USD_PER_1M: '1', OPENAI_MODEL_MAX_INPUT_TOKENS: '128000', OPENAI_MAX_COST_USD: '1' };
const requirements = { lot: { width: 14, depth: 18 }, rooms: [{ name: 'Departamento', width: 4, depth: 7, count: 6, dimensionsConfirmed: true }], notes: ['Requiere validación geométrica.'], missingMeasurements: [] };
const json = value => new Response(JSON.stringify(value), { headers: { 'Content-Type': 'application/json' } });

async function withServer(options, run) {
  const server = createServer(options);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const url = `http://127.0.0.1:${server.address().port}`;
  try { await run(url); } finally { await new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }); }
}
const post = (url, path, payload, headers = {}) => fetch(url + path, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: 'http://localhost:5173', Authorization: 'Bearer valid.token', ...headers }, body: JSON.stringify(payload) });

test('free access keeps billing off and still requires an AI budget',async()=>{
 const env={...enabledEnv,TRAZA_FREE_ACCESS:'true',SUPABASE_SECRET_KEY:'server-only',STRIPE_SECRET_KEY:'sk_test_unused',STRIPE_WEBHOOK_SECRET:'unused',ENABLE_STRIPE_TEST:'true'};
 assert.equal(configuration(env).status.ai,false);
 assert.equal(configuration({...env,AI_DAILY_BUDGET_USD:'1'}).status.ai,true);
 await withServer({env,fetchImpl:()=>assert.fail('External call in disabled operation')},async url=>{
  const status=await (await fetch(url+'/api/status')).json();assert.equal(status.freeAccess,true);assert.equal(status.stripeTest,false);assert.equal(status.credits,false);
  assert.equal((await post(url,'/api/billing/checkout',{product:'plus_month'})).status,503);
  assert.equal((await post(url,'/api/admin/prices',{})).status,503);
 });
});

test('default capabilities are honest and disabled without external calls', async () => {
  await withServer({ env: {}, fetchImpl: () => { throw new Error('Unexpected external call'); } }, async url => {
    const status = await (await fetch(url + '/api/status')).json();
    assert.equal(status.ai, false); assert.equal(status.stripeTest, false); assert.equal(status.credits, false);
    assert.equal((await post(url, '/api/interpret', { prompt: 'Casa' })).status, 503);
  });
});
test('production keys and nonlocal app origins are rejected', () => {
  assert.throws(() => configuration({ STRIPE_SECRET_KEY: 'sk_live_never' }), /sk_test/);
  assert.throws(() => configuration({ APP_ORIGIN: 'https://remote.example' }), /local/);
  assert.equal(configuration({ ...enabledEnv, ENABLE_PAID_AI: 'false' }).status.ai, false);
});
test('foreign origins cannot invoke the local service', async () => {
  await withServer({ env: {} }, async url => {
    assert.equal((await post(url, '/api/interpret', {}, { Origin: 'https://attacker.example' })).status, 403);
    const status = await new Promise((resolve, reject) => {
      http.get(url + '/api/status', { headers: { Host: 'rebind.attacker.example' } }, response => { response.resume(); resolve(response.statusCode); }).on('error', reject);
    });
    assert.equal(status, 403);
  });
});
test('AI requires a valid bearer session', async () => {
  await withServer({ env: enabledEnv, fetchImpl: async () => new Response('', { status: 401 }) }, async url => {
    assert.equal((await post(url, '/api/interpret', { prompt: 'Casa' })).status, 401);
  });
});
test('structured AI request uses server key, no storage, validated output', async () => {
  const calls = [];
  assert.throws(()=>configuration({...enabledEnv,OPENAI_REASONING_EFFORT:'unbounded'}),/OPENAI_REASONING_EFFORT/);
  await withServer({ env: {...enabledEnv,OPENAI_REASONING_EFFORT:'medium'}, fetchImpl: async (url, options) => {
    calls.push({ url, options });
    if (url.includes('/auth/')) return json({ id: 'user-1' });
    return json({ status: 'completed', output: [{ content: [{ type: 'output_text', text: JSON.stringify(requirements) }] }] });
  } }, async url => {
    const response = await post(url, '/api/interpret', { prompt: 'Terreno 14 x 18, departamentos 4 x 7.' });
    assert.equal(response.status, 200);
    const result = await response.json();
    assert.equal(result.geometryValidated, false); assert.deepEqual(result.requirements, requirements);
    const request = JSON.parse(calls[1].options.body);
    assert.equal(request.store, false); assert.equal(request.text.format.strict, true);
    assert.deepEqual(request.reasoning,{effort:'medium'});
    assert.equal(calls[1].options.headers.Authorization, 'Bearer private');
    assert.equal(JSON.stringify(result).includes('private'), false);
  });
});
test('model refusal does not become geometry', async () => {
  await withServer({ env: enabledEnv, fetchImpl: async url => url.includes('/auth/') ? json({ id: 'user-1' }) : json({ status: 'completed', output: [{ content: [{ type: 'refusal', refusal: 'No' }] }] }) }, async url => {
    assert.equal((await post(url, '/api/interpret', { prompt: 'Casa' })).status, 422);
  });
});
test('sketch forbids remote URLs and request bodies are bounded', async () => {
  await withServer({ env: enabledEnv, fetchImpl: async () => json({ id: 'user-1' }) }, async url => {
    assert.equal((await post(url, '/api/sketch', { prompt: 'Analiza el boceto', imageDataUrl: 'http://169.254.169.254' })).status, 400);
    assert.equal((await post(url, '/api/interpret', { prompt: 'x'.repeat(21000) })).status, 413);
  });
});
test('invalid AI dimensions are rejected', () => {
  assert.throws(() => validateRequirements({ ...requirements, lot: { width: -2, depth: 18 } }), /inválidos/);
  assert.throws(() => validateRequirements({ ...requirements, rooms: [{ ...requirements.rooms[0], count: 99999 }] }), /inválidas/);
});
test('Stripe test checkout trusts catalog prices and fixed return URLs only', async () => {
  let checkout;
  const env = { ...enabledEnv, ENABLE_STRIPE_TEST: 'true', STRIPE_SECRET_KEY: 'sk_test_example', STRIPE_WEBHOOK_SECRET: 'whsec_example', SUPABASE_SERVICE_ROLE_KEY: 'service' };
  await withServer({ env, fetchImpl: async () => json({ id: 'user-1' }), stripeFactory: () => ({ checkout: { sessions: { create: async input => { checkout = input; return { url: 'https://checkout.stripe.com/test', livemode: false }; } } } }) }, async url => {
    const response = await post(url, '/api/billing/checkout', { product: 'plus_year', amount: 1, success_url: 'https://attacker.example' });
    assert.equal(response.status, 200);
    assert.equal(checkout.line_items[0].price_data.unit_amount, 191040);
    assert.equal(checkout.success_url, 'http://localhost:5173/?checkout=test-success');
    assert.equal(checkout.mode, 'subscription');
    assert.equal((await response.json()).fulfillment, false);
    assert.equal((await post(url, '/api/billing/checkout', { product: '__proto__' })).status, 400);
  });
});
test('webhook rejects invalid signature and live events', async () => {
  const env = { ...enabledEnv, ENABLE_STRIPE_TEST: 'true', STRIPE_SECRET_KEY: 'sk_test_example', STRIPE_WEBHOOK_SECRET: 'whsec_example', SUPABASE_SERVICE_ROLE_KEY: 'service' };
  await withServer({ env, stripeFactory: () => ({ webhooks: { constructEvent: () => { throw new Error('Signature'); } } }) }, async url => {
    assert.equal((await post(url, '/api/billing/webhook', {})).status, 400);
  });
  await withServer({ env, stripeFactory: () => ({ webhooks: { constructEvent: () => ({ livemode: true }) } }) }, async url => {
    assert.equal((await post(url, '/api/billing/webhook', {})).status, 400);
  });
});
test('verified test webhook is idempotently stored without granting credits', async () => {
  const env = { ...enabledEnv, ENABLE_STRIPE_TEST: 'true', STRIPE_SECRET_KEY: 'sk_test_example', STRIPE_WEBHOOK_SECRET: 'whsec_example', SUPABASE_SERVICE_ROLE_KEY: 'service' };
  let captured;
  await withServer({ env, fetchImpl: async (url, options) => { captured = { url, options }; return new Response('', { status: 201 }); },
    stripeFactory: () => ({ webhooks: { constructEvent: () => ({ id: 'evt_test', type: 'checkout.session.completed', livemode: false }) } }) }, async url => {
    const response = await post(url, '/api/billing/webhook', {});
    assert.equal(response.status, 200);
    assert.equal((await response.json()).fulfillment, false);
    assert.equal(captured.options.headers.Prefer, 'resolution=ignore-duplicates');
    assert.equal(JSON.parse(captured.options.body).id, 'evt_test');
  });
});
test('catalog preserves prototype prices including annual and credit packs', () => {
  assert.equal(CATALOG.plus_month.amount, 19900); assert.equal(CATALOG.pro_year.amount, 479040);
  assert.equal(CATALOG.team_year.amount, 1247040); assert.equal(CATALOG.project.amount, 39900);
  assert.equal(CATALOG.credits25.amount, 9900); assert.equal(CATALOG.credits100.amount, 29900); assert.equal(CATALOG.credits300.amount, 69900);
});
test('multimodal endpoint requests strict geometry, retains uncertainty and validates references', async () => {
  const recognition = { coordinateSystem: 'normalized-image', rooms: [{ id: 'r1', name: 'Sala', bounds: { x: .1, y: .1, width: .5, depth: .6 }, confidence: .8 }], walls: [], openings: [], dimensions: [], annotations: [], warnings: ['Sin medidas legibles.'] };
  let request;
  await withServer({ env: enabledEnv, fetchImpl: async (url, options) => {
    if (url.includes('/auth/')) return json({ id: 'user-1' });
    request = JSON.parse(options.body);
    return json({ status: 'completed', output: [{ content: [{ type: 'output_text', text: JSON.stringify(recognition) }] }] });
  } }, async url => {
    const response = await post(url, '/api/sketch', { prompt: 'Reconoce este boceto', imageDataUrl: 'data:image/png;base64,aGVsbG8=' });
    assert.equal(response.status, 200);
    assert.equal(request.text.format.name, 'sketch_geometry');
    assert.equal(request.input[0].content[1].detail, 'high');
    assert.deepEqual((await response.json()).recognition, recognition);
    assert.throws(() => validateRecognition({ ...recognition, openings: [{ id: 'o1', roomId: 'foreign', kind: 'door', wall: 'north', offsetRatio: .2, widthRatio: .2, confidence: .9 }] }));
  });
});

const commercialEnv = { ...enabledEnv, ENABLE_COMMERCIAL_TEST: 'true', SUPABASE_SERVICE_ROLE_KEY: 'private-service', ENABLE_STRIPE_TEST: 'true', STRIPE_SECRET_KEY: 'sk_test_example', STRIPE_WEBHOOK_SECRET: 'whsec_example', AI_DAILY_BUDGET_USD: '10' };
const accountId = '11111111-1111-4111-8111-111111111111';
const operationId = '22222222-2222-4222-8222-222222222222';

test('AI fails closed without tariffs and rejects operations above the configured cost ceiling', async () => {
  assert.equal(configuration({ ...enabledEnv, OPENAI_INPUT_USD_PER_1M: '' }).status.ai, false);
  assert.equal(configuration({ ...enabledEnv, OPENAI_MODEL_MAX_INPUT_TOKENS: '-1' }).status.ai, false);
  const calls = [];
  await withServer({ env: { ...enabledEnv, OPENAI_MAX_COST_USD: '.01' }, fetchImpl: async url => { calls.push(url); return json({ id: accountId }); } }, async url => {
    assert.equal((await post(url, '/api/sketch', { prompt: 'Reconoce croquis', imageDataUrl: 'data:image/png;base64,aGVsbG8=' })).status, 403);
    assert.equal(calls.length, 1); assert.ok(calls[0].includes('/auth/'));
  });
});

test('production requires exact HTTPS origin and commercial credits for paid AI', async () => {
  assert.throws(() => configuration({ NODE_ENV: 'production', APP_ORIGIN: 'http://example.com' }), /HTTPS/);
  assert.throws(() => configuration({ NODE_ENV: 'production', APP_ORIGIN: 'https://example.com/path' }), /HTTPS/);
  assert.equal(configuration({ ...enabledEnv, NODE_ENV: 'production', APP_ORIGIN: 'https://traza.example' }).status.ai, false);
  const env = { ...commercialEnv, NODE_ENV: 'production', APP_ORIGIN: 'https://traza.example' };
  await withServer({ env }, async url => {
    const response = await fetch(url + '/api/status', { headers: { Host: 'traza.example', Origin: 'https://traza.example' } });
    assert.equal(response.status, 200);
    const status = await response.json(); assert.equal(status.localOnly, false); assert.equal(status.configured.ai, true); assert.equal(status.enabled.ai, true);
    const foreignHost = await new Promise((resolve, reject) => {
      http.get(url + '/api/status', { headers: { Host: 'untrusted.example' } }, response => { response.resume(); resolve(response.statusCode); }).on('error', reject);
    });
    assert.equal(foreignHost, 403);
    assert.equal((await fetch(url + '/api/status', { headers: { Origin: 'https://traza.example.evil' } })).status, 403);
  });
});

test('commercial account and admin use the authenticated actor, with no client role escalation', async () => {
  const calls = [];
  await withServer({ env: commercialEnv, fetchImpl: async (url, options) => {
    if (url.includes('/auth/')) return json({ id: accountId, user_metadata: { role: 'admin' } });
    calls.push({ url, args: JSON.parse(options.body) });
    if (url.endsWith('commercial_admin_snapshot')) return new Response(JSON.stringify({ message: 'ADMIN_REQUIRED' }), { status: 400 });
    return json({ testMode: true, account: { user_id: accountId }, limits: { projects: 1 } });
  } }, async url => {
    const headers = { Authorization: 'Bearer valid.token' };
    assert.equal((await fetch(url + '/api/account?user_id=foreign', { headers })).status, 200);
    assert.deepEqual(calls[0].args, { p_user: accountId });
    assert.equal((await fetch(url + '/api/admin', { headers })).status, 403);
    assert.deepEqual(calls.find(call => call.url.endsWith('commercial_admin_snapshot')).args, { p_actor: accountId });
  });
});

test('commercial checkout uses locked database price snapshot and Stripe idempotency', async () => {
  let stripeRequest, stripeOptions, orderArgs;
  await withServer({ env: commercialEnv, fetchImpl: async (url, options) => {
    if (url.includes('/auth/')) return json({ id: accountId });
    if (url.endsWith('/create_test_order')) { orderArgs = JSON.parse(options.body); return json({ id: operationId, product: 'credits25', amount: 12345, interval: null }); }
    return new Response(null, { status: 204 });
  }, stripeFactory: () => ({ checkout: { sessions: { create: async (request, options) => { stripeRequest = request; stripeOptions = options; return { id: 'cs_test_1', livemode: false, url: 'https://checkout.stripe.com/test_1' }; } } } }) }, async url => {
    const response = await post(url, '/api/billing/checkout', { product: 'credits25', orderId: operationId, amount: 1, userId: 'foreign', success_url: 'https://evil.example' });
    assert.equal(response.status, 200); assert.equal((await response.json()).fulfillment, true);
    assert.equal(orderArgs.p_user, accountId); assert.equal(orderArgs.p_id, operationId);
    assert.equal(stripeRequest.line_items[0].price_data.unit_amount, 12345);
    assert.equal(stripeRequest.success_url, 'http://localhost:5173/?checkout=test-success');
    assert.equal(stripeOptions.idempotencyKey, `traza-test-${operationId}`);
  });
});

test('AI reserves then captures credits once and replays saved output without a second provider call', async () => {
  let output, providerCalls = 0; const stages = [];
  await withServer({ env: commercialEnv, fetchImpl: async (url, options) => {
    if (url.includes('/auth/')) return json({ id: accountId });
    if (url.endsWith('/reserve_ai_budget')) return json({status:'held',replayed:false});
    if (url.endsWith('/settle_ai_budget')) return json({status:'captured'});
    if (url.endsWith('/reserve_credits')) { stages.push('reserve'); return json(output ? { replayed: true, status: 'captured', result: output } : { replayed: false, status: 'held' }); }
    if (url.endsWith('/settle_credits')) { const args = JSON.parse(options.body); stages.push('capture'); assert.equal(args.p_capture, true); output = args.p_result; return json({ status: 'captured', result: output }); }
    providerCalls++; stages.push('provider'); return json({ status: 'completed', output: [{ content: [{ type: 'output_text', text: JSON.stringify(requirements) }] }] });
  } }, async url => {
    const first = await post(url, '/api/interpret', { prompt: 'Casa con medidas', operationId });
    const second = await post(url, '/api/interpret', { prompt: 'Casa con medidas', operationId });
    assert.equal(first.status, 200); assert.equal(second.status, 200); assert.deepEqual(await first.json(), await second.json());
    assert.equal(providerCalls, 1); assert.deepEqual(stages, ['reserve', 'provider', 'capture', 'reserve']);
  });
});

test('failed AI releases a reservation and insufficient balance makes no provider call', async () => {
  let release, providerCalls = 0;
  await withServer({ env: commercialEnv, fetchImpl: async (url, options) => {
    if (url.includes('/auth/')) return json({ id: accountId });
    if (url.endsWith('/reserve_ai_budget')) return json({status:'held',replayed:false});
    if (url.endsWith('/settle_ai_budget')) { const args = JSON.parse(options.body); assert.equal(args.p_estimated_micros, 131500); return json({status:'captured'}); }
    if (url.endsWith('/reserve_credits')) return json({ replayed: false, status: 'held' });
    if (url.endsWith('/settle_credits')) { release = JSON.parse(options.body); return json({ status: 'released' }); }
    providerCalls++; return new Response('', { status: 500 });
  } }, async url => {
    assert.equal((await post(url, '/api/interpret', { prompt: 'Casa con medidas', operationId })).status, 502);
    assert.equal(release.p_capture, false); assert.equal(release.p_operation, operationId); assert.equal(providerCalls, 1);
  });
  await withServer({ env: commercialEnv, fetchImpl: async url => {
    if (url.includes('/auth/')) return json({ id: accountId });
    assert.ok(url.endsWith('/reserve_credits'));
    return new Response(JSON.stringify({ message: 'INSUFFICIENT_CREDITS' }), { status: 400 });
  } }, async url => assert.equal((await post(url, '/api/interpret', { prompt: 'Casa con medidas', operationId })).status, 402));
});

test('commercial signed webhook passes verified ownership and payment data into one SQL transaction', async () => {
  let transaction;
  const event = { id: 'evt_test_1', type: 'checkout.session.completed', livemode: false, data: { object: { id: 'cs_test_1', metadata: { order_id: operationId }, client_reference_id: accountId, amount_total: 9900, currency: 'mxn', payment_status: 'paid' } } };
  await withServer({ env: commercialEnv, fetchImpl: async (url, options) => { assert.ok(url.endsWith('/apply_test_billing_event')); transaction = JSON.parse(options.body); return json({ received: true, fulfillment: true, testMode: true }); }, stripeFactory: () => ({ webhooks: { constructEvent: () => event } }) }, async url => {
    const response = await post(url, '/api/billing/webhook', {});
    assert.equal(response.status, 200); assert.equal((await response.json()).fulfillment, true);
    assert.equal(transaction.p_context.userId, accountId); assert.equal(transaction.p_context.orderId, operationId); assert.deepEqual(transaction.p_event, event);
  });
});

test('commercial AI requires a daily monetary budget even when all other credentials are present', () => {
  assert.equal(configuration({...commercialEnv, AI_DAILY_BUDGET_USD:''}).status.ai,false);
  assert.equal(configuration({...commercialEnv, AI_DAILY_BUDGET_USD:'-1'}).status.configured.dailyBudget,false);
  assert.equal(configuration({...commercialEnv, AI_DAILY_BUDGET_USD:'NaN'}).status.ai,false);
});

test('global monetary exhaustion releases credits without making a provider call', async () => {
  const calls=[]; let creditRelease;
  await withServer({env:commercialEnv,fetchImpl:async (url,options)=>{
    calls.push(url);
    if(url.includes('/auth/'))return json({id:accountId});
    if(url.endsWith('/reserve_credits'))return json({status:'held',replayed:false});
    if(url.endsWith('/reserve_ai_budget')) {
      const args=JSON.parse(options.body); assert.equal(args.p_daily_micros,10000000);assert.equal(args.p_max_micros,131500);assert.equal(args.p_user,accountId);
      return json({status:'exhausted',replayed:false});
    }
    if(url.endsWith('/settle_credits')) {creditRelease=JSON.parse(options.body);return json({status:'released'});}
    throw new Error('Unexpected provider call');
  }},async url=>{
    const response=await post(url,'/api/interpret',{prompt:'Casa con medidas',operationId});
    assert.equal(response.status,429);assert.equal(creditRelease.p_capture,false);
    assert.ok(calls.every(call=>!call.includes('api.openai.com')));
  });
});

test('successful provider usage settles estimated USD while failed outputs still count provider spending', async () => {
  for(const invalid of [false,true]) {
    let moneyCapture,creditSettlement;
    await withServer({env:commercialEnv,fetchImpl:async (url,options)=>{
      if(url.includes('/auth/'))return json({id:accountId});
      if(url.endsWith('/reserve_credits')||url.endsWith('/reserve_ai_budget'))return json({status:'held',replayed:false});
      if(url.endsWith('/settle_ai_budget')) {moneyCapture=JSON.parse(options.body);return json({status:'captured'});}
      if(url.endsWith('/settle_credits')) {creditSettlement=JSON.parse(options.body);return json({status:creditSettlement.p_capture?'captured':'released'});}
      return json({status:'completed',usage:{input_tokens:100,output_tokens:50},output:[{content:[{type:'output_text',text:JSON.stringify(invalid?{bad:true}:requirements)}]}]});
    }},async url=>{
      const response=await post(url,'/api/interpret',{prompt:'Casa con medidas',operationId});
      assert.equal(response.status,invalid?502:200);assert.equal(moneyCapture.p_estimated_micros,150);
      assert.equal(creditSettlement.p_capture,!invalid);
    });
  }
});

test('budget interpretation: strict catalog schema, engine-computed quantities, interpret credits', async () => {
  const budget = { items: [{ concept: 'firme', quantity: null, length: 4, width: 5, height: null, count: null, params: [{ key: 'espesor', value: '10' }, { key: 'refuerzo', value: 'inventada' }], source: 'firme de 10 cm de 4x5', assumption: '', customName: null, customUnit: null, customUnitPrice: null }], spaces: [{ name: 'Cuarto', width: 4, depth: 4, height: null, count: 1, scope: 'obra_completa', doors: null, windows: null, finishes: [], source: 'cuarto de 4x4' }], questions: [], notes: [], unrecognized: [] };
  const calls = [], kinds = [];
  await withServer({ env: commercialEnv, fetchImpl: async (url, options) => {
    calls.push({ url, options });
    if (url.includes('/auth/')) return json({ id: accountId });
    if (url.endsWith('/reserve_ai_budget')) return json({ status: 'held', replayed: false });
    if (url.endsWith('/settle_ai_budget')) return json({ status: 'captured' });
    if (url.endsWith('/reserve_credits')) { kinds.push(JSON.parse(options.body).p_kind); return json({ replayed: false, status: 'held' }); }
    if (url.endsWith('/settle_credits')) return json({ status: 'captured' });
    return json({ status: 'completed', output: [{ content: [{ type: 'output_text', text: JSON.stringify(budget) }] }] });
  } }, async url => {
    const response = await post(url, '/api/budget', { prompt: 'Un cuarto de 4x4 y un firme de 10 cm de 4x5', operationId });
    assert.equal(response.status, 200);
    const result = await response.json();
    assert.equal(result.source, 'openai'); assert.equal(result.quantitiesFromEngine, true);
    assert.deepEqual(result.budget.items[0].params, [{ key: 'espesor', value: '10' }]);
    assert.match(result.budget.notes[0], /inventada/);
    assert.deepEqual(kinds, ['interpret']);
    const request = JSON.parse(calls.find(c => c.url.includes('openai.com')).options.body);
    assert.equal(request.text.format.name, 'construction_budget'); assert.equal(request.text.format.strict, true); assert.equal(request.store, false);
    assert.match(request.instructions, /No inventes precios/); assert.match(request.instructions, /malla6610/);
  });
  await withServer({ env: enabledEnv, fetchImpl: async u => u.includes('/auth/') ? json({ id: 'user-1' }) : json({ status: 'completed', output: [{ content: [{ type: 'output_text', text: JSON.stringify({ ...budget, items: [{ ...budget.items[0], concept: 'demolicion' }] }) }] }] }) }, async url => {
    assert.equal((await post(url, '/api/budget', { prompt: 'Demoler un muro' })).status, 502);
    assert.equal((await post(url, '/api/budget', { prompt: 'x' })).status, 400);
  });
  await withServer({ env: {}, fetchImpl: () => assert.fail('External call in disabled operation') }, async url => {
    assert.equal((await post(url, '/api/budget', { prompt: 'Cuarto de 4x4' })).status, 503);
  });
});
