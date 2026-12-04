import { expect, test, type Page } from '@playwright/test';
import { parseProject, validateProject, type Project } from '../src/engine';

async function assistant(page: Page, name: string) {
  await page.goto('/');
  await page.locator('.category-open').filter({ has: page.getByRole('heading', { name: 'Casas económicas', exact: true }) }).click();
  await page.getByRole('button', { name: 'Adaptar a mi terreno' }).click();
  await page.getByRole('textbox', { name: 'Nombre del proyecto', exact: true }).fill(name);
  await page.getByRole('button', { name: 'Continuar', exact: true }).click();
}
async function exported(page: Page): Promise<Project> {
  await page.getByRole('button', { name: 'Exportar', exact: true }).click();
  const pending = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Descargar proyecto JSON' }).click();
  const stream = await (await pending).createReadStream();
  const chunks: Buffer[] = [];
  for await (const chunk of stream!) chunks.push(Buffer.from(chunk));
  return parseProject(JSON.parse(Buffer.concat(chunks).toString('utf8')));
}
async function noOverflow(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), 'No horizontal overflow at the actual viewport').toBe(true);
}

test('measured workshop and two offices require confirmation and become exact editable geometry', async ({ page }, testInfo) => {
  const errors: string[] = [], requests: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('request', request => { if (new URL(request.url()).pathname.startsWith('/api/')) requests.push(request.url()); });
  await assistant(page, 'Taller con dos oficinas');
  await page.getByRole('button', { name: 'Definir espacios con medidas' }).click();
  await expect(page.getByRole('heading', { name: 'Espacios y medidas' })).toBeVisible();
  const search = page.getByRole('button', { name: 'Buscar distribución del programa' });
  await expect(search).toBeDisabled();
  await page.locator('.program-room').nth(0).getByRole('textbox', { name: 'Nombre', exact: true }).fill('Taller');
  await page.getByRole('spinbutton', { name: 'width espacio 1', exact: true }).fill('4');
  await page.getByRole('spinbutton', { name: 'depth espacio 1', exact: true }).fill('5');
  await page.getByRole('button', { name: 'Agregar espacio' }).click();
  await page.locator('.program-room').nth(1).getByRole('textbox', { name: 'Nombre', exact: true }).fill('Oficina');
  await page.getByRole('spinbutton', { name: 'count espacio 2', exact: true }).fill('2');
  await page.getByRole('spinbutton', { name: 'width espacio 2', exact: true }).fill('3');
  await page.getByRole('spinbutton', { name: 'depth espacio 2', exact: true }).fill('3');
  await expect(search).toBeDisabled();
  await page.getByRole('checkbox', { name: 'Confirmar medidas espacio 1', exact: true }).click();
  await expect(search).toBeDisabled();
  await page.getByRole('checkbox', { name: 'Confirmar medidas espacio 2', exact: true }).click();
  await expect(search).toBeEnabled();
  await page.getByRole('spinbutton', { name: 'width espacio 1', exact: true }).fill('4.1');
  await expect(page.getByRole('checkbox', { name: 'Confirmar medidas espacio 1', exact: true })).not.toBeChecked();
  await expect(search).toBeDisabled();
  await page.getByRole('spinbutton', { name: 'width espacio 1', exact: true }).fill('4');
  await page.getByRole('checkbox', { name: 'Confirmar medidas espacio 1', exact: true }).click();
  await search.click();
  await expect(page.locator('.alternative-card')).toHaveCount(3);
  await expect(page.getByRole('alert')).toHaveCount(0);
  await noOverflow(page);
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: testInfo.outputPath('program-alternatives.png'), fullPage: true });
  await page.getByRole('button', { name: 'Editar programa propuesto', exact: true }).first().click();
  await expect(page.getByTestId('room')).toHaveCount(4);
  const project = await exported(page);
  expect(project.rooms.map(room => room.name).sort()).toEqual(['Taller', 'Oficina 1', 'Oficina 2', 'Circulación'].sort());
  expect(project.rooms.filter(room => room.name === 'Taller')).toHaveLength(1);
  const workshop = project.rooms.find(room => room.name === 'Taller')!;
  expect([workshop.width, workshop.depth].sort((a, b) => a - b)).toEqual([4, 5]);
  for (const office of project.rooms.filter(room => room.name.startsWith('Oficina'))) expect([office.width, office.depth]).toEqual([3, 3]);
  expect(project.rooms.every(room => room.height === 2.8)).toBe(true);
  expect(validateProject(project).filter(issue => issue.severity === 'error')).toEqual([]);
  expect(project.rooms.every(room => room.doors.length > 0)).toBe(true);
  expect(project.notes.join(' ')).toMatch(/no.*[óo]ptimo global/i);
  await page.getByRole('button', { name: '3D', exact: true }).click();
  await expect(page.locator('canvas[aria-label^="Modelo arquitectónico 3D"]')).toBeVisible();
  await expect(page.getByTestId('scene-3d')).toHaveAttribute('data-room-count', '4');
  await page.getByRole('combobox', { name: 'Vista de cámara' }).selectOption('walk');
  await expect(page.getByRole('button', { name: 'Avanzar', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Avanzar', exact: true }).click();
  await page.getByRole('combobox', { name: 'Vista de cámara' }).selectOption('orbit');
  await noOverflow(page);
  await page.screenshot({ path: testInfo.outputPath('program-editor-3d.png'), fullPage: true });
  await page.getByRole('button', { name: 'Guardar proyecto' }).click();
  await expect(page.getByText('Guardado en este dispositivo', { exact: true })).toBeVisible();
  await page.reload();
  await page.getByRole('button', { name: /^(Mis proyectos|Proyectos)$/ }).filter({ visible: true }).first().click();
  await page.getByRole('button', { name: 'Abrir proyecto' }).click();
  expect((await exported(page)).rooms).toEqual(project.rooms);
  expect(errors).toEqual([]);
  expect(requests, 'The measured local program must not call a paid/external AI API').toEqual([]);
});

test('an intercepted interpretation fixture stays in review until missing measurements are entered', async ({ page }) => {
  // This is a deterministic UI contract fixture, not a claim of a real AI call.
  let intercepted = 0;
  await page.route('**/api/interpret', async route => {
    intercepted++;
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ source: 'openai', geometryValidated: false, requirements: { lot: { width: null, depth: null }, rooms: [{ name: 'Consultorio', width: null, depth: 4, count: 1, dimensionsConfirmed: false }], notes: ['Entrada de prueba interceptada: revisar acceso independiente.'], missingMeasurements: ['Ancho del consultorio pendiente de confirmar.'] } }) });
  });
  await assistant(page, 'Programa interpretado en revisión');
  await page.getByRole('textbox', { name: 'Describe tu proyecto' }).fill('Un consultorio de cuatro metros de fondo, ancho por confirmar');
  await page.getByRole('button', { name: 'Interpretar con IA conectada' }).click();
  await expect(page.getByRole('heading', { name: 'Espacios y medidas' })).toBeVisible();
  expect(intercepted).toBe(1);
  await expect(page.getByRole('spinbutton', { name: 'width espacio 1', exact: true })).toHaveValue('');
  await expect(page.getByText('Ancho del consultorio pendiente de confirmar.', { exact: true })).toBeVisible();
  await expect(page.getByTestId('room')).toHaveCount(0);
  const search = page.getByRole('button', { name: 'Buscar distribución del programa' });
  await expect(search).toBeDisabled();
  await page.getByRole('checkbox', { name: 'Confirmar medidas espacio 1', exact: true }).click();
  await search.click();
  await expect(page.getByRole('alert')).toContainText('Confirma nombres, cantidades y dimensiones');
  await expect(page.locator('.alternative-card')).toHaveCount(0);
  await page.getByRole('spinbutton', { name: 'width espacio 1', exact: true }).fill('3.2');
  await expect(search).toBeDisabled();
  await page.getByRole('checkbox', { name: 'Confirmar medidas espacio 1', exact: true }).click();
  await search.click();
  await expect(page.locator('.alternative-card')).toHaveCount(3);
  await page.getByRole('button', { name: 'Editar programa propuesto', exact: true }).first().click();
  const project = await exported(page);
  expect(project.rooms).toHaveLength(2);
  const room = project.rooms.find(room => room.name === 'Consultorio')!;
  expect([room.width, room.depth].sort((a, b) => a - b)).toEqual([3.2, 4]);
  expect(project.notes.join(' ')).toContain('revisar acceso independiente');
  expect(validateProject(project).filter(issue => issue.severity === 'error')).toEqual([]);
  await noOverflow(page);
});
