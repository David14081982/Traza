import { test, expect, type Page } from '@playwright/test';
import { parseProject, plotBoundary, validateProject, type Project } from '../src/engine';
import { generateAlternatives } from '../src/planner';

async function brief(page: Page, category: string, description: string) {
  await page.goto('/');
  await page.locator('.category-open').filter({ has: page.getByRole('heading', { name: category, exact: true }) }).click();
  await page.getByRole('button', { name: 'Adaptar a mi terreno' }).click();
  await page.getByRole('button', { name: 'Continuar', exact: true }).click();
  await page.getByLabel('Describe tu proyecto', { exact: true }).fill(description);
}
async function exported(page: Page): Promise<Project> {
  await page.getByRole('button', { name: 'Exportar', exact: true }).click();
  const event = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Descargar proyecto JSON', exact: true }).click();
  const stream = await (await event).createReadStream(), chunks: Buffer[] = [];
  for await (const chunk of stream!) chunks.push(Buffer.from(chunk));
  return parseProject(JSON.parse(Buffer.concat(chunks).toString('utf8')));
}
function geometryErrors(project: Project) { return validateProject(project).filter(i => i.severity === 'error'); }
async function noHorizontalOverflow(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
}

test('upper-floor proposal preserves the exact ground floor and exposes unresolved structure', async ({ page }, info) => {
  const pageErrors: string[] = []; page.on('pageerror', e => pageErrors.push(e.message));
  await brief(page, 'Casas económicas', 'Casa con dos recámaras, un baño, cocina y sala');
  await page.getByRole('button', { name: 'Generar distribución editable', exact: true }).click();
  await expect(page.getByTestId('room')).toHaveCount(6);
  const original = await exported(page);
  await page.getByRole('button', { name: 'Diseñar', exact: true }).click();
  await page.getByRole('button', { name: 'Proponer segundo piso', exact: true }).click();
  await expect(page.getByLabel('Cambio arquitectónico')).toHaveValue('Quiero agregar un segundo piso a la construcción existente');
  await page.getByRole('button', { name: 'Buscar alternativas editables', exact: true }).click();
  await expect(page.locator('.alternative-card').first()).toBeVisible();
  await expect(page.locator('.alternative-card h3').first()).toContainText('Planta alta propuesta');
  await page.screenshot({ path: info.outputPath('upper-alternatives.png'), fullPage: true });
  await page.getByRole('button', { name: 'Editar esta alternativa', exact: true }).first().click();
  await expect(page.locator('.issue.error')).toHaveCount(0);
  await expect(page.locator('.inspector-body').getByText(/capacidad estructural/).first()).toBeVisible();
  await expect(page.locator('.inspector-body').getByText(/escalera y acceso vertical pendientes/).first()).toBeVisible();
  const proposal = await exported(page);
  expect(proposal.rooms.filter(r => r.level === 0)).toEqual(original.rooms);
  expect(plotBoundary(proposal.plot)).toEqual(plotBoundary(original.plot));
  expect(proposal.levels).toHaveLength(2);
  expect(proposal.rooms.filter(r => r.level === 1)).toHaveLength(6);
  expect(geometryErrors(proposal)).toEqual([]);
  expect(proposal.notes.join(' ')).toContain('provisional');
  await page.getByLabel('Nivel visible', { exact: true }).selectOption('-1');
  await expect(page.getByTestId('scene-3d')).toHaveAttribute('data-room-count', String(proposal.rooms.length));
  await expect(page.locator('canvas[aria-label^="Modelo arquitectónico 3D"]')).toBeVisible();
  await page.getByRole('button', { name: 'Revisión', exact: true }).click();
  await page.screenshot({ path: info.outputPath('upper-all-levels-3d.png'), fullPage: true });
  await page.getByTestId('scene-3d').screenshot({ path: info.outputPath('upper-model-detail.png') });
  await noHorizontalOverflow(page); expect(pageErrors).toEqual([]);
});

test('every explicit courtyard alternative retains a real editable central courtyard', async ({ page }, info) => {
  await brief(page, 'Departamentos para rentar', 'Departamentos de 4 x 7 metros alrededor de un patio central');
  await page.getByRole('button', { name: 'Comparar alternativas de distribución', exact: true }).click();
  const cards = page.locator('.alternative-card');
  await expect(cards.first()).toBeVisible();
  const count = await cards.count(); expect(count).toBeGreaterThan(0); expect(count).toBeLessThanOrEqual(3);
  for (let i = 0; i < count; i++) {
    await expect(cards.nth(i).getByRole('heading', { level: 3 })).toContainText('Patio central');
    await expect(cards.nth(i).getByTestId('site-feature').filter({ hasText: 'Patio central abierto' })).toHaveCount(1);
  }
  await page.screenshot({ path: info.outputPath('courtyard-alternatives.png'), fullPage: true });
  await noHorizontalOverflow(page);
  await page.getByRole('button', { name: 'Editar esta alternativa', exact: true }).first().click();
  const project = await exported(page);
  expect(project.siteFeatures?.filter(f => f.kind === 'courtyard' && f.name === 'Patio central abierto')).toHaveLength(1);
  expect(geometryErrors(project)).toEqual([]);
  await info.attach('courtyard-project', { body: JSON.stringify(project, null, 2), contentType: 'application/json' });
});

test('ventilation action changes real openings while preserving rooms and valid geometry', async ({ page }, info) => {
  await brief(page, 'Casas económicas', 'Casa con tres recámaras, dos baños, cocina y sala');
  await page.getByRole('button', { name: 'Generar distribución editable', exact: true }).click();
  await page.getByRole('button', { name: 'Seleccionar Estancia-comedor', exact: true }).press('Enter');
  await page.getByRole('button', { name: 'Eliminar ventana 1', exact: true }).click();
  const original = await exported(page);
  await page.getByRole('button', { name: 'Diseñar', exact: true }).click();
  await page.getByRole('button', { name: 'Mejorar aberturas exteriores', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Aberturas revisadas hacia caras exteriores libres.' })).toBeVisible();
  const improved = await exported(page);
  const withoutWindows = (p: Project) => p.rooms.map(({ windows, ...room }) => room);
  expect(withoutWindows(improved)).toEqual(withoutWindows(original));
  expect(improved.rooms.flatMap(r => r.windows)).not.toEqual(original.rooms.flatMap(r => r.windows));
  expect(improved.rooms.flatMap(r => r.windows).length).toBeGreaterThan(0);
  expect(geometryErrors(improved)).toEqual([]);
  expect(validateProject(improved).some(i => /ventana está bloqueada/.test(i.message))).toBe(false);
  expect(improved.notes.join(' ')).toContain('no caudal');
  await page.getByRole('button', { name: 'Revisión', exact: true }).click();
  await expect(page.locator('.issue.error')).toHaveCount(0);
  await page.screenshot({ path: info.outputPath('ventilation-reviewed.png'), fullPage: true });
  await noHorizontalOverflow(page);
  await info.attach('ventilation-project', { body: JSON.stringify(improved, null, 2), contentType: 'application/json' });
});

test('records one bounded planner profile for three 14×18 programs without a timing threshold', async ({}, info) => {
  test.skip(info.project.name !== 'desktop', 'One profile run only; browser scenarios run on both viewports.');
  const samples = [
    { category: 'Departamentos', description: 'La mayor cantidad posible de departamentos de 4 x 7' },
    { category: 'Locales comerciales', description: 'Tres locales de 4 x 6 con tres cajones de estacionamiento' },
    { category: 'Casas', description: 'Casa con tres recámaras y dos baños' },
  ].map(input => {
    const started = performance.now();
    const alternatives = generateAlternatives({ name: 'Perfil local', width: 14, depth: 18, ...input });
    const durationMs = Math.round((performance.now() - started) * 100) / 100;
    expect(alternatives.length).toBeGreaterThan(0);
    for (const alternative of alternatives) expect(geometryErrors(alternative.project)).toEqual([]);
    return { program: input.category, durationMs, alternatives: alternatives.length, units: alternatives.map(a => a.metrics.units) };
  });
  console.log('PLANNER_PROFILE', JSON.stringify(samples));
  await info.attach('planner-profile', { body: JSON.stringify(samples, null, 2), contentType: 'application/json' });
});
