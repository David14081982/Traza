import test from 'node:test';
import assert from 'node:assert/strict';
import { configureSmtp, smtpSettings } from './configure-smtp.mjs';

const env = {
  SUPABASE_URL: 'https://trazatest.supabase.co', SUPABASE_ACCESS_TOKEN: 'private-management-token',
  SMTP_HOST: 'smtp.example.com', SMTP_PORT: '587', SMTP_USER: 'smtp-user',
  SMTP_PASS: 'private-smtp-password', SMTP_FROM_EMAIL: 'cuentas@example.com',
};
function provider(name = 'TRAZA') {
  const calls = [];
  let config = { smtp_host: '', mailer_autoconfirm: false, site_url: 'http://localhost:5173' };
  return { calls, fetcher: async (url, options) => {
    calls.push({ url, ...options });
    if (!url.endsWith('/config/auth')) return Response.json({ id: 'trazatest', name });
    if (options.method === 'PATCH') config = { ...config, ...JSON.parse(options.body) };
    return Response.json({ ...config, smtp_pass: '********' });
  } };
}
test('missing secrets and mismatched project URLs fail before network', async () => {
  await assert.rejects(configureSmtp({}, { fetcher: () => assert.fail('network') }), /Faltan variables/);
  assert.throws(() => smtpSettings({ ...env, VITE_SUPABASE_URL: 'https://other.supabase.co' }), /no coinciden/);
  assert.throws(() => smtpSettings({ ...env, SMTP_PORT: '25' }), /Revisa/);
});
test('default check is read-only and does not report email delivery', async () => {
  const mock = provider();
  const result = await configureSmtp(env, mock);
  assert.equal(result.readyToApply, true);
  assert.equal(result.deliveryVerified, false);
  assert.ok(mock.calls.every(call => call.method === 'GET'));
  assert.ok(!JSON.stringify(result).includes(env.SMTP_PASS));
});
test('refuses to modify another named project', async () => {
  const mock = provider('Other project');
  await assert.rejects(configureSmtp(env, { ...mock, apply: true }), /no se identifica como TRAZA/);
  assert.equal(mock.calls.length, 1);
});
test('applies only SMTP and email settings, preserves mandatory confirmation', async () => {
  const mock = provider();
  const result = await configureSmtp(env, { ...mock, apply: true });
  const patch = mock.calls.find(call => call.method === 'PATCH');
  const body = JSON.parse(patch.body);
  assert.equal(body.mailer_autoconfirm, false);
  assert.equal(body.smtp_sender_name, 'TRAZA');
  assert.equal(body.smtp_pass, env.SMTP_PASS);
  assert.equal(body.site_url, undefined);
  assert.deepEqual(result, { applied: true, configurationVerified: true, deliveryVerified: false });
  assert.ok(!JSON.stringify(result).includes(env.SUPABASE_ACCESS_TOKEN));
});
test('provider error bodies cannot leak credentials', async () => {
  await assert.rejects(configureSmtp(env, {
    fetcher: async () => new Response(env.SMTP_PASS, { status: 400 }),
  }), error => error.message === 'Supabase rechazó GET (HTTP 400).');
});
