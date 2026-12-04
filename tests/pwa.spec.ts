import { expect, test, type Page } from '@playwright/test';

async function createProject(page: Page) {
  await page.locator('.category-open').filter({ has: page.getByRole('heading', { name: 'Departamentos para rentar', exact: true }) }).tap();
  await page.getByRole('button', { name: 'Adaptar a mi terreno' }).tap();
  await page.getByRole('textbox', { name: 'Nombre del proyecto', exact: true }).fill('Proyecto sin conexión');
  await page.getByRole('button', { name: 'Continuar', exact: true }).tap();
  await page.getByRole('button', { name: 'Generar distribución editable' }).tap();
  await expect(page.getByTestId('room')).toHaveCount(19);
}

async function projectDownload(page: Page) {
  await page.getByRole('button', { name: 'Exportar', exact: true }).tap();
  const pending = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Descargar proyecto JSON' }).tap();
  const download = await pending;
  const stream = await download.createReadStream();
  const chunks: Buffer[] = [];
  for await (const chunk of stream!) chunks.push(Buffer.from(chunk));
  return Buffer.concat(chunks);
}

test('installed production PWA preserves the project and visited 3D when offline', async ({ page, context }, testInfo) => {
  const errors: string[] = [];
  const requests: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  context.on('request', request => requests.push(request.url()));
  await page.goto('/');
  await expect(page.getByRole('heading', { name: '¿Qué quieres construir?' })).toBeVisible();

  const install = await page.evaluate(async () => {
    const href = document.querySelector<HTMLLinkElement>('link[rel="manifest"]')!.href;
    const manifest = await (await fetch(href)).json();
    const sizes: number[][] = [];
    for (const icon of manifest.icons) {
      const image = new Image();
      image.src = new URL(icon.src, href).href;
      await image.decode();
      sizes.push([image.naturalWidth, image.naturalHeight]);
    }
    const registration = await navigator.serviceWorker.ready;
    return { manifest, sizes, active: registration.active?.state, touch: navigator.maxTouchPoints };
  });
  expect(install.manifest).toMatchObject({ short_name: 'Traza', display: 'standalone', start_url: '/' });
  expect(install.sizes).toEqual(expect.arrayContaining([[192, 192], [512, 512]]));
  await expect.poll(() => page.evaluate(async () => (await navigator.serviceWorker.ready).active?.state)).toBe('activated');
  expect(install.touch).toBeGreaterThan(0);
  expect(requests.filter(url => /Scene3D|three[^/]*\.js/i.test(url)), 'Initial SW precache must not download the 3D bundle').toEqual([]);

  await page.reload();
  await expect.poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller))).toBe(true);
  await createProject(page);
  await page.getByRole('button', { name: '3D', exact: true }).tap();
  await expect(page.locator('canvas[aria-label^="Modelo arquitectónico 3D"]')).toBeVisible();
  await expect.poll(() => page.evaluate(async () => {
    for (const name of await caches.keys()) {
      const cache = await caches.open(name);
      if ((await cache.keys()).some(request => /Scene3D/.test(request.url))) return true;
    }
    return false;
  })).toBe(true);
  await page.getByRole('button', { name: 'Guardar proyecto' }).tap();
  await expect(page.getByText('Guardado en este dispositivo', { exact: true })).toBeVisible();

  await context.setOffline(true);
  await page.reload();
  await expect(page.getByText('Sin conexión · puedes editar y guardar localmente')).toBeVisible();
  await page.getByRole('button', { name: 'Proyectos', exact: true }).tap();
  await page.getByRole('button', { name: 'Abrir proyecto' }).tap();
  await expect(page.getByTestId('room')).toHaveCount(19);
  await page.getByTestId('room').first().tap();
  await page.getByRole('textbox', { name: 'Nombre del elemento', exact: true }).fill('Editada sin internet');
  await page.getByRole('button', { name: 'Guardar proyecto' }).tap();
  await expect(page.getByText('Guardado en este dispositivo', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: '3D', exact: true }).tap();
  await expect(page.locator('canvas[aria-label^="Modelo arquitectónico 3D"]')).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);
  const exported = JSON.parse((await projectDownload(page)).toString('utf8'));
  expect(exported.rooms[0].name).toBe('Editada sin internet');
  expect(exported.plot).toEqual({ width: 14, depth: 18 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  await page.screenshot({ path: testInfo.outputPath('offline-mobile-3d.png') });
  expect(errors).toEqual([]);
});

test('saved categories, comparison, free limit and JSON restore work through the UI', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Guardar Departamentos para rentar', exact: true }).tap();
  await page.getByRole('button', { name: 'Guardados', exact: true }).tap();
  await expect(page.locator('.category-card')).toHaveCount(1);
  await page.reload();
  await page.getByRole('button', { name: 'Guardados', exact: true }).tap();
  await expect(page.locator('.category-card')).toHaveCount(1);
  await page.locator('.category-open').first().tap();
  await page.locator('.variant .compare-button').nth(0).tap();
  await page.locator('.variant .compare-button').nth(1).tap();
  await expect(page.locator('.comparison article')).toHaveCount(2);
  await page.getByRole('button', { name: 'Explorar', exact: true }).tap();
  await createProject(page);
  const backup = await projectDownload(page);
  const saved = JSON.parse(backup.toString('utf8'));
  await page.getByRole('button', { name: 'Volver a proyectos' }).tap();
  await page.getByRole('button', { name: 'Nuevo proyecto' }).tap();
  await page.getByRole('button', { name: 'Continuar', exact: true }).tap();
  await page.getByRole('button', { name: 'Generar distribución editable' }).tap();
  await expect(page.getByRole('alert')).toContainText('1 proyecto activo');
  await page.getByRole('button', { name: 'Proyectos', exact: true }).tap();
  page.once('dialog', dialog => dialog.accept());
  await page.getByRole('button', { name: 'Eliminar Proyecto sin conexión', exact: true }).tap();
  await expect(page.getByRole('heading', { name: 'Tu próximo espacio empieza aquí.' })).toBeVisible();
  await page.locator('input[type="file"][accept=".json,application/json"]').setInputFiles({ name: 'traza-restaurado.json', mimeType: 'application/json', buffer: backup });
  await expect(page.getByTestId('room')).toHaveCount(19);
  const restored = JSON.parse((await projectDownload(page)).toString('utf8'));
  expect(restored.id).toBe(saved.id);
  expect(restored.rooms).toEqual(saved.rooms);
  expect(restored.furniture).toEqual(saved.furniture);
});

test('an infeasible apartment request explains the dimensions and does not save an empty result', async ({ page }) => {
  await page.goto('/');
  await page.locator('.category-open').filter({ has: page.getByRole('heading', { name: 'Departamentos para rentar', exact: true }) }).tap();
  await page.getByRole('button', { name: 'Adaptar a mi terreno' }).tap();
  await page.getByRole('spinbutton', { name: 'Frente (m)', exact: true }).fill('3');
  await page.getByRole('spinbutton', { name: 'Fondo (m)', exact: true }).fill('6');
  await page.getByRole('button', { name: 'Continuar', exact: true }).tap();
  await page.getByRole('textbox', { name: 'Describe tu proyecto' }).fill('Departamentos de 4 × 7 metros con acceso común.');
  await page.getByRole('button', { name: 'Generar distribución editable' }).tap();
  await expect(page.getByRole('alert')).toContainText('No cabe una unidad de 4 × 7 m');
  await expect(page.getByTestId('plan-2d')).toHaveCount(0);
  await page.getByRole('button', { name: 'Proyectos', exact: true }).tap();
  await expect(page.getByRole('heading', { name: 'Tu próximo espacio empieza aquí.' })).toBeVisible();
  await expect(page.locator('.project-card')).toHaveCount(0);
});
