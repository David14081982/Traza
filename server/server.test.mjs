import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createServer, configuration, CATALOG, validateRequirements } from './index.mjs';

const enabledEnv = { APP_ORIGIN: 'http://localhost:5173', SUPABASE_URL: 'https://example.supabase.co', SUPABASE_ANON_KEY: 'public', ENABLE_PAID_AI: 'true', OPENAI_API_KEY: 'private', OPENAI_MODEL: 'explicit-model' };
const requirements = { lot: { width: 14, depth: 18 }, rooms: [{ name: 'Departamento', width: 4, depth: 7, count: 6, dimensionsConfirmed: true }], notes: ['Requiere validación geométrica.'], missingMeasurements: [] };
const json = value => new Response(JSON.stringify(value), { headers: { 'Content-Type': 'application/json' } });

async function withServer(options, run) {
  const server = createServer(options);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const url = `http://127.0.0.1:${server.address().port}`;
  try { await run(url); } finally { await new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }); }
}
const post = (url, path, payload, headers = {}) => fetch(url + path, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: 'http://localhost:5173', Authorization: 'Bearer valid.token', ...headers }, body: JSON.stringify(payload) });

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
  await withServer({ env: enabledEnv, fetchImpl: async (url, options) => {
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
