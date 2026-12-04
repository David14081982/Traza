import { expect, test, type Page } from '@playwright/test';
import type { Project } from '../src/engine';

async function expectNoPageOverflow(page: Page) {
  const widths = await page.evaluate(() => ({
    viewport: document.documentElement.clientWidth,
    document: document.documentElement.scrollWidth,
    body: document.body.scrollWidth,
  }));
  expect(widths.document, 'Document must fit the viewport').toBeLessThanOrEqual(widths.viewport + 1);
  expect(widths.body, 'Body must fit the viewport').toBeLessThanOrEqual(widths.viewport + 1);
}

test('catalog preserves the design, fits the viewport and defers the 3D engine', async ({ page }, testInfo) => {
  const errors: string[] = [];
  const requestedScripts: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('request', request => {
    if (request.resourceType() === 'script') requestedScripts.push(request.url());
  });
  await page.goto('/');
  await expect(page.getByRole('heading', { name: '¿Qué quieres construir?' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Explora por tipo' })).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  await expectNoPageOverflow(page);
  expect(await page.getByRole('heading', { name: '¿Qué quieres construir?' }).evaluate(element => getComputedStyle(element).fontFamily)).toContain('Manrope');
  expect(requestedScripts.filter(url => /three(?:\.js|\.module|\/|_|-)|Scene3D|Viewer3D|View3D/i.test(url)), '3D engine should only load when requested').toEqual([]);
  expect(errors).toEqual([]);
  await page.screenshot({ path: testInfo.outputPath('home.png'), fullPage: true });
});

async function createApartmentProject(page: Page) {
  await page.goto('/');
  await page.locator('.category-open').filter({ has: page.getByRole('heading', { name: 'Departamentos para rentar', exact: true }) }).click();
  await page.getByRole('button', { name: 'Adaptar a mi terreno' }).click();
  await page.getByRole('textbox', { name: 'Nombre del proyecto', exact: true }).fill('Casa de prueba TRAZA');
  await page.getByRole('spinbutton', { name: 'Frente (m)', exact: true }).fill('14');
  await page.getByRole('spinbutton', { name: 'Fondo (m)', exact: true }).fill('18');
  await page.getByRole('button', { name: 'Continuar', exact: true }).click();
  await page.getByRole('textbox', { name: 'Describe tu proyecto' }).fill('Quiero departamentos de 4 × 7 metros, con baño, cocina, ventilación y acceso común.');
  await page.getByRole('button', { name: 'Generar distribución editable' }).click();
  await expect(page.getByTestId('plan-2d')).toBeVisible();
  await expect(page.getByTestId('room')).toHaveCount(19);
}

async function exportProject(page: Page): Promise<Project> {
  await page.getByRole('button', { name: 'Exportar', exact: true }).click();
  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Descargar proyecto JSON' }).click();
  const download = await downloadPromise;
  expect(download.suggestedFilename()).toMatch(/^traza-.+\.json$/);
  const stream = await download.createReadStream();
  const chunks: Buffer[] = [];
  for await (const chunk of stream!) chunks.push(Buffer.from(chunk));
  return JSON.parse(Buffer.concat(chunks).toString('utf8')) as Project;
}

test('creates real geometry, edits dimensions, renders 3D, validates and persists an editable export', async ({ page }, testInfo) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await createApartmentProject(page);
  await expectNoPageOverflow(page);
  await page.screenshot({ path: testInfo.outputPath('editor-2d.png'), fullPage: true });

  await page.getByRole('textbox', { name: 'Nombre del proyecto', exact: true }).fill('Proyecto conservado');
  await page.getByTestId('room').first().click();
  await page.getByRole('textbox', { name: 'Nombre del elemento', exact: true }).fill('Estancia editada');
  await page.getByRole('spinbutton', { name: 'Ancho (m)', exact: true }).first().fill('3.8');
  await expect(page.getByTestId('room').first()).toContainText('3.8 ×');
  await page.getByRole('button', { name: 'Deshacer', exact: true }).click();
  await expect(page.getByRole('spinbutton', { name: 'Ancho (m)', exact: true }).first()).toHaveValue('4');
  await page.getByRole('button', { name: 'Rehacer', exact: true }).click();
  await expect(page.getByRole('spinbutton', { name: 'Ancho (m)', exact: true }).first()).toHaveValue('3.8');

  await page.getByRole('button', { name: '3D', exact: true }).click();
  await expect(page.locator('canvas[aria-label^="Modelo arquitectónico 3D"]')).toBeVisible();
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expectNoPageOverflow(page);
  await page.screenshot({ path: testInfo.outputPath('editor-3d.png'), fullPage: true });
  await page.getByRole('button', { name: 'Mostrar cubiertas' }).click();
  await expect(page.getByRole('button', { name: 'Ocultar cubiertas' })).toBeVisible();
  await page.getByRole('button', { name: '2D', exact: true }).click();
  await expect(page.getByTestId('room').first()).toHaveAccessibleName('Seleccionar Estancia editada');
  await expect(page.getByTestId('room').first()).toContainText('3.8 ×');

  await page.getByRole('spinbutton', { name: 'Posición X (m)', exact: true }).fill('-1');
  await page.getByRole('button', { name: /^Revisión/ }).click();
  await expect(page.getByText('Estancia editada: está fuera del terreno.', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Deshacer', exact: true }).click();
  await expect(page.getByText('Estancia editada: está fuera del terreno.', { exact: true })).toHaveCount(0);
  const before = await exportProject(page);
  expect(before.plot).toEqual({ width: 14, depth: 18 });
  expect(before.rooms[0]).toMatchObject({ name: 'Estancia editada', width: 3.8, x: 0 });
  expect(before.rooms[0].doors.length).toBeGreaterThan(0);
  expect(before.rooms[0].windows.length).toBeGreaterThan(0);
  await page.getByRole('button', { name: 'Guardar proyecto' }).click();
  await expect(page.getByText('Guardado en este dispositivo', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Volver a proyectos' }).click();
  await expect(page.getByRole('heading', { name: 'Proyecto conservado', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Abrir proyecto' }).click();
  await expect(page.getByTestId('plan-2d')).toBeVisible();
  await page.reload();
  const projectNav = page.getByRole('button', { name: /^(Mis proyectos|Proyectos)$/ });
  await projectNav.filter({ visible: true }).first().click();
  await page.getByRole('button', { name: 'Abrir proyecto' }).click();
  const after = await exportProject(page);
  expect(after.id).toBe(before.id);
  expect(after.name).toBe('Proyecto conservado');
  expect(after.plot).toEqual(before.plot);
  expect(after.rooms).toEqual(before.rooms);
  expect(after.furniture).toEqual(before.furniture);
  expect(errors).toEqual([]);
});
