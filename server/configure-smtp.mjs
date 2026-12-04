import { pathToFileURL } from 'node:url';

// Administrative CLI only. Never import this module into the web application.
export function smtpSettings(env) {
  const required = ['SUPABASE_ACCESS_TOKEN', 'SUPABASE_URL', 'SMTP_HOST', 'SMTP_PORT', 'SMTP_USER', 'SMTP_PASS', 'SMTP_FROM_EMAIL'];
  const missing = required.filter(key => !env[key]?.trim());
  if (missing.length) throw new Error(`Faltan variables en .env: ${missing.join(', ')}`);
  const url = new URL(env.SUPABASE_URL);
  if (url.protocol !== 'https:' || !/^[a-z0-9]+\.supabase\.co$/.test(url.hostname)
    || url.username || url.password || url.port || url.search || url.hash || url.pathname !== '/') {
    throw new Error('SUPABASE_URL debe ser la URL HTTPS del proyecto alojado.');
  }
  if (env.VITE_SUPABASE_URL && new URL(env.VITE_SUPABASE_URL).origin !== url.origin) {
    throw new Error('Las URLs de Supabase del navegador y servidor no coinciden.');
  }
  if (!/^[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?$/i.test(env.SMTP_HOST)
    || !['465', '587', '2525'].includes(env.SMTP_PORT)
    || !/^[^\s<>@]+@[^\s<>@]+\.[^\s<>@]+$/.test(env.SMTP_FROM_EMAIL)
    || /[\r\n]/.test(env.SMTP_USER + env.SMTP_PASS + (env.SMTP_SENDER_NAME || ''))) {
    throw new Error('Revisa host, puerto SMTP (465/587/2525), remitente y credenciales sin saltos de línea.');
  }
  return {
    ref: url.hostname.split('.')[0],
    body: {
      smtp_host: env.SMTP_HOST, smtp_port: env.SMTP_PORT,
      smtp_user: env.SMTP_USER, smtp_pass: env.SMTP_PASS,
      smtp_admin_email: env.SMTP_FROM_EMAIL,
      smtp_sender_name: env.SMTP_SENDER_NAME?.trim() || 'TRAZA',
      external_email_enabled: true, mailer_autoconfirm: false,
    },
  };
}

export async function configureSmtp(env, { apply = false, fetcher = fetch } = {}) {
  const { ref, body } = smtpSettings(env);
  const request = async (path, method = 'GET', payload) => {
    let response;
    try {
      response = await fetcher(`https://api.supabase.com/v1/projects/${ref}${path}`, {
        method, redirect: 'error', signal: AbortSignal.timeout(20000),
        headers: { Authorization: `Bearer ${env.SUPABASE_ACCESS_TOKEN}`, 'Content-Type': 'application/json' },
        ...(payload ? { body: JSON.stringify(payload) } : {}),
      });
    } catch {
      throw new Error('No se pudo completar la conexión con Supabase. Comprueba el estado antes de reintentar.');
    }
    // Provider error bodies may contain configuration values: never log them.
    if (!response.ok) throw new Error(`Supabase rechazó ${method} (HTTP ${response.status}).`);
    try { return await response.json(); }
    catch { throw new Error('Respuesta de Supabase no válida; comprueba el estado antes de reintentar.'); }
  };
  const project = await request('');
  if ((project.id || project.ref) !== ref || project.name !== 'TRAZA') {
    throw new Error('Operación detenida: el proyecto de destino no se identifica como TRAZA.');
  }
  const before = await request('/config/auth');
  if (!apply) return { applied: false, customSmtpConfigured: Boolean(before.smtp_host), readyToApply: true, deliveryVerified: false };
  await request('/config/auth', 'PATCH', body);
  const after = await request('/config/auth');
  // Passwords may be masked in GET responses. Delivery requires a separate real test.
  const verified = Object.entries(body).filter(([key]) => key !== 'smtp_pass')
    .every(([key, value]) => String(after[key]) === String(value));
  if (!verified) throw new Error('Configuración enviada, pero la lectura posterior no coincide. No se verificó la entrega de correos.');
  return { applied: true, configurationVerified: true, deliveryVerified: false };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    if (process.argv.slice(2).some(arg => arg !== '--apply')) throw new Error('Único argumento admitido: --apply. Sin él solo se comprueba la configuración.');
    console.log(JSON.stringify(await configureSmtp(process.env, { apply: process.argv.includes('--apply') })));
  } catch (error) {
    console.error(error instanceof Error ? error.message : 'No se pudo configurar SMTP.');
    process.exitCode = 1;
  }
}
