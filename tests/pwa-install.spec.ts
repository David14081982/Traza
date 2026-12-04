import { expect, test, type Page } from '@playwright/test';
import { mkdtemp } from 'node:fs/promises';
import { resolve } from 'node:path';

// Browser install events are explicit test doubles; these tests do not claim an OS installation.
async function offer(page: Page, outcome: 'accepted' | 'dismissed') {
  await page.evaluate(outcome => {
    const event = new Event('beforeinstallprompt', { cancelable: true });
    Object.assign(event, {
      prompt: async () => { document.documentElement.dataset.installPrompts = String(Number(document.documentElement.dataset.installPrompts || 0) + 1); },
      userChoice: Promise.resolve({ outcome }),
    });
    window.dispatchEvent(event);
  }, outcome);
}
async function profile(page: Page) {
  await page.getByRole('button', { name: 'Perfil', exact: true }).filter({ visible: true }).click();
}
const banner = (page: Page) => page.getByRole('complementary', { name: 'Instalar la app de TRAZA' });

test('native request needs a click; dismissal persists and profile offers another attempt', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('.category-open').first()).toBeVisible();
  await offer(page, 'dismissed');
  await expect(banner(page)).toBeVisible();
  expect(await page.locator('html').getAttribute('data-install-prompts')).toBeNull();
  await banner(page).getByRole('button', { name: 'Instalar TRAZA', exact: true }).click();
  await expect(banner(page)).toHaveCount(0);
  await expect(page.locator('html')).toHaveAttribute('data-install-prompts', '1');
  await page.reload();
  await expect(page.locator('.category-open').first()).toBeVisible();
  await offer(page, 'accepted');
  await expect(banner(page)).toHaveCount(0);
  await profile(page);
  await page.getByRole('button', { name: /^Instalar TRAZA/ }).click();
  await expect(page.locator('html')).toHaveAttribute('data-install-prompts', '1');
  await expect(page.getByRole('button', { name: /ya está instalada/ })).toHaveCount(0);
  await page.evaluate(() => window.dispatchEvent(new Event('appinstalled')));
  await expect(page.getByRole('button', { name: /ya está instalada/ })).toBeDisabled();
});

test('iPhone offers Home Screen instructions without inventing a native prompt', async ({ browser }, info) => {
  const context = await browser.newContext({ baseURL: 'http://127.0.0.1:4173', viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true,
    userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1' });
  try {
    const page = await context.newPage();
    // Suppress Chromium's event while exercising the iOS UI branch in browser emulation.
    await page.addInitScript(() => window.addEventListener('beforeinstallprompt', event => { event.preventDefault(); event.stopImmediatePropagation(); }));
    await page.goto('/');
    await expect(banner(page)).toBeVisible();
    await page.screenshot({ path: info.outputPath('iphone-install-invitation.png'), fullPage: true });
    await banner(page).getByRole('button', { name: 'Instalar TRAZA', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Instala TRAZA' });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByText('Compartir', { exact: true })).toBeVisible();
    await expect(dialog.getByText('Agregar a Inicio', { exact: true })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: info.outputPath('iphone-install-instructions.png') });
    await page.keyboard.press('Escape');
    await expect(dialog).not.toBeVisible();
    await expect(banner(page)).toHaveCount(0);
    await profile(page);
    await page.getByRole('button', { name: /^Instalar TRAZA/ }).click();
    await expect(dialog).toBeVisible();
    await dialog.getByRole('button', { name: 'Entendido', exact: true }).click();
    await expect(dialog).not.toBeVisible();
  } finally { await context.close(); }
});

test('Android has a menu fallback and postponing it keeps the catalog usable', async ({ page }, info) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'userAgent', { get: () => 'Mozilla/5.0 (Linux; Android 14) Chrome/131.0 Mobile Safari/537.36' });
    window.addEventListener('beforeinstallprompt', event => { event.preventDefault(); event.stopImmediatePropagation(); });
  });
  await page.goto('/');
  await expect(banner(page)).toBeVisible();
  await banner(page).getByRole('button', { name: 'Instalar TRAZA', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Instala TRAZA' });
  await expect(dialog.getByText('Instalar app', { exact: true })).toBeVisible();
  await page.screenshot({ path: info.outputPath('android-install-fallback.png') });
  await dialog.getByRole('button', { name: 'Entendido', exact: true }).click();
  await expect(banner(page)).toHaveCount(0);
  await page.locator('.category-open').first().click();
  await expect(page.getByRole('button', { name: 'Adaptar a mi terreno', exact: true })).toBeVisible();
});

test('standalone launch does not ask to install again', async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(navigator, 'standalone', { get: () => true }));
  await page.goto('/');
  await expect(page.locator('.category-open').first()).toBeVisible();
  await offer(page, 'accepted');
  await expect(banner(page)).toHaveCount(0);
  await profile(page);
  await expect(page.getByRole('button', { name: /ya está instalada/ })).toBeDisabled();
});

test('insecure context explains HTTPS instead of pretending installation is available', async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(window, 'isSecureContext', { get: () => false }));
  await page.goto('/');
  await expect(page.locator('.category-open').first()).toBeVisible();
  await offer(page, 'accepted');
  await expect(banner(page)).toHaveCount(0);
  await profile(page);
  await page.getByRole('button', { name: /^Instalar TRAZA/ }).click();
  await expect(page.getByRole('dialog').getByText(/dirección HTTPS/)).toBeVisible();
  expect(await page.locator('html').getAttribute('data-install-prompts')).toBeNull();
});

test('production manifest and Apple touch icon resolve to actual installation resources', async ({ playwright }) => {
  // Installation is forbidden in Playwright's default incognito contexts. Inspect a real fresh profile.
  const profilePath = await mkdtemp(resolve('artifacts/pwa-install-profile-'));
  const context = await playwright.chromium.launchPersistentContext(profilePath, { channel: process.env.PLAYWRIGHT_CHANNEL || 'msedge', headless: true });
  try {
  const page = await context.newPage();
  await page.goto('http://127.0.0.1:4173');
  const resources = await page.evaluate(async () => {
    const manifestUrl = document.querySelector<HTMLLinkElement>('link[rel="manifest"]')!.href;
    const manifest = await (await fetch(manifestUrl)).json();
    const appleIcon = document.querySelector<HTMLLinkElement>('link[rel="apple-touch-icon"]')!.href;
    const icon = new Image(); icon.src = appleIcon; await icon.decode();
    await navigator.serviceWorker.ready;
    return { manifest, appleIcon, width: icon.naturalWidth, height: icon.naturalHeight };
  });
  expect(resources.manifest).toMatchObject({ id: '/', scope: '/', short_name: 'Traza', start_url: '/', display: 'standalone' });
  expect(resources.manifest.icons).toEqual(expect.arrayContaining([expect.objectContaining({ sizes: '192x192' }), expect.objectContaining({ sizes: '512x512', purpose: 'any maskable' })]));
  expect(resources.width).toBe(192); expect(resources.height).toBe(192);
  const cdp = await page.context().newCDPSession(page);
  const result = await cdp.send('Page.getInstallabilityErrors');
  expect(result.installabilityErrors).toEqual([]);
  } finally { await context.close(); }
});
