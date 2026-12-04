import { expect, test, type Page } from '@playwright/test';
import { parseProject, validateProject } from '../src/engine';
import { freeWallOpeningSegment, openingSegment, roomArea } from '../src/architecture';

// Explicit intercepted provider fixture, not a live AI recognition claim.
// The written 5 m segment is 200 pixels long: scale = .025 m/pixel.
const recognition = {
  coordinateSystem: 'normalized-image',
  rooms: [{
    id: 'triangle', name: 'Espacio triangular',
    bounds: { x: .1, y: .1, width: .5, depth: .5 },
    vertices: [{ x: .1, y: .1 }, { x: .6, y: .1 }, { x: .1, y: .6 }], confidence: .97,
  }],
  walls: [
    { id: 'diagonal', roomId: 'triangle', start: { x: .6, y: .1 }, end: { x: .1, y: .6 }, confidence: .96 },
    // This one ambiguous detection must be explicitly reviewed before saving.
    { id: 'isolated', roomId: null, start: { x: .7, y: .2 }, end: { x: .9, y: .5 }, confidence: .6 },
  ],
  openings: [
    { id: 'triangle-door', roomId: 'triangle', wallId: 'diagonal', edge: null, kind: 'door', wall: 'east', offsetRatio: .3, widthRatio: .15, confidence: .94 },
    { id: 'isolated-window', roomId: null, wallId: 'isolated', edge: null, kind: 'window', wall: 'east', offsetRatio: .2, widthRatio: .3, confidence: .95 },
  ],
  dimensions: [{ id: 'dim-top', roomId: 'triangle', axis: 'width', start: { x: .1, y: .1 }, end: { x: .6, y: .1 }, valueM: 5, source: 'written', label: '5 m', confidence: .96 }],
  annotations: [], warnings: [],
};

async function exportedProject(page: Page) {
  await page.getByRole('button', { name: 'Exportar', exact: true }).click();
  const pending = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Descargar proyecto JSON', exact: true }).click();
  const stream = await (await pending).createReadStream();
  expect(stream).not.toBeNull();
  const chunks: Buffer[] = [];
  for await (const chunk of stream!) chunks.push(Buffer.from(chunk));
  return parseProject(JSON.parse(Buffer.concat(chunks).toString('utf8')));
}

test('explicit polygon recognition fixture survives review, 2D, 3D and JSON without rectangular substitution', async ({ page }, info) => {
  const errors: string[] = [];
  let interceptedRequests = 0;
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/api/status', route => route.fulfill({ json: { sketch: true } }));
  await page.route('**/api/sketch', route => {
    interceptedRequests++;
    return route.fulfill({ json: { recognition, source: 'openai', geometryValidated: false } });
  });
  await page.goto('/');
  const png = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 400;
    const context = canvas.getContext('2d')!;
    context.fillStyle = 'white'; context.fillRect(0, 0, 400, 400);
    context.strokeStyle = 'black'; context.lineWidth = 2;
    context.beginPath(); context.moveTo(40, 40); context.lineTo(240, 40); context.lineTo(40, 240); context.closePath(); context.stroke();
    context.beginPath(); context.moveTo(280, 80); context.lineTo(360, 200); context.stroke();
    context.fillStyle = 'black'; context.font = '16px sans-serif'; context.fillText('5 m', 125, 30);
    return canvas.toDataURL('image/png').split(',')[1];
  });
  await page.getByRole('button', { name: 'Fotografiar un boceto', exact: true }).click();
  await page.getByLabel('Subir imagen de boceto', { exact: true }).setInputFiles({ name: 'explicit-polygon-fixture.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') });
  await page.getByRole('button', { name: 'Analizar boceto con IA', exact: true }).click();

  const review = page.getByRole('region', { name: 'Revisar reconocimiento del boceto' });
  await expect(review).toBeVisible();
  await expect(page.getByTestId('recognized-contour')).toHaveAttribute('points', '40,40 240,40 40,240');
  await expect(page.getByRole('combobox', { name: 'Medida para calcular la escala', exact: true })).toHaveValue('dim-top');
  await expect(page.getByLabel('Longitud del segmento (píxeles)', { exact: true })).toHaveValue('200');
  await expect(page.getByLabel('Medida real del segmento (m)', { exact: true })).toHaveValue('5');
  await page.getByRole('img', { name: 'Boceto con detecciones y segmento de escala', exact: true }).screenshot({ path: info.outputPath('explicit-fixture-polygon-overlay.png') });
  await page.getByRole('button', { name: 'Aplicar escala', exact: true }).click();
  await expect(page.getByLabel('Frente del terreno (m)', { exact: true })).toHaveValue('10');
  await expect(page.getByLabel('Fondo del terreno (m)', { exact: true })).toHaveValue('10');

  const create = page.getByRole('button', { name: 'Crear proyecto editable', exact: true });
  await expect(create).toBeDisabled();
  const measurements = page.getByRole('checkbox', { name: /Revisé las medidas del terreno/ });
  await measurements.check();
  await page.getByLabel('Medida real del segmento (m)', { exact: true }).fill('6');
  await expect(measurements).not.toBeChecked();
  await expect(page.getByRole('status').filter({ hasText: 'La referencia cambió.' })).toBeVisible();
  await measurements.check();
  await expect(create).toBeDisabled();
  await page.getByLabel('Medida real del segmento (m)', { exact: true }).fill('5');
  await page.getByRole('button', { name: 'Reaplicar escala y reiniciar ajustes', exact: true }).click();
  await expect(page.getByRole('status').filter({ hasText: 'La referencia cambió.' })).toHaveCount(0);
  await expect(measurements).not.toBeChecked();
  const ambiguous = page.getByRole('checkbox', { name: /Revisado o descartado:/ });
  await expect(ambiguous).toHaveCount(1);
  await page.getByRole('checkbox', { name: /Revisé las medidas del terreno/ }).check();
  await create.click();
  await expect(review.getByRole('alert')).toBeVisible();
  await expect(review).toBeVisible();
  await ambiguous.check();
  await page.screenshot({ path: info.outputPath('explicit-fixture-reviewed.png'), fullPage: true });
  await create.click();
  await expect(review).toHaveCount(0);

  await expect(page.getByTestId('room')).toHaveCount(1);
  await expect(page.getByTestId('room').locator('polygon')).toHaveAttribute('points', '1,1 6,1 1,6');
  await expect(page.getByTestId('room')).toContainText('12.50 m²');
  await expect(page.getByTestId('free-wall')).toHaveCount(1);
  await expect(page.getByTestId('free-wall')).toHaveAttribute('x1', '7');
  await expect(page.getByTestId('free-wall')).toHaveAttribute('y2', '5');
  await page.screenshot({ path: info.outputPath('explicit-fixture-editable-2d.png'), fullPage: true });
  await page.getByRole('button', { name: '3D', exact: true }).click();
  await expect(page.locator('canvas[aria-label^="Modelo arquitectónico 3D"]')).toBeVisible();
  await page.getByTestId('scene-3d').scrollIntoViewIfNeeded();
  await page.screenshot({ path: info.outputPath('explicit-fixture-editable-3d.png'), fullPage: true });

  const project = await exportedProject(page);
  expect(project.plot).toEqual({ width: 10, depth: 10 });
  expect(project.rooms).toHaveLength(1);
  const room = project.rooms[0];
  expect(room.vertices).toEqual([{ x: 1, y: 1 }, { x: 6, y: 1 }, { x: 1, y: 6 }]);
  expect(roomArea(room)).toBeCloseTo(12.5);
  expect(room.doors).toHaveLength(1);
  expect(room.doors[0].edge).toBe(1);
  const door = openingSegment(room, room.doors[0])!;
  expect(door.start.x).toBeCloseTo(4.5); expect(door.start.y).toBeCloseTo(2.5);
  expect(door.end.x).toBeCloseTo(3.75); expect(door.end.y).toBeCloseTo(3.25);
  expect(project.freeWalls).toHaveLength(1);
  const wall = project.freeWalls![0];
  expect(wall.start).toEqual({ x: 7, y: 2 }); expect(wall.end).toEqual({ x: 9, y: 5 });
  expect(wall.windows).toHaveLength(1);
  const window = freeWallOpeningSegment(wall, wall.windows[0])!;
  expect(window.start.x).toBeCloseTo(7.4); expect(window.start.y).toBeCloseTo(2.6);
  expect(window.end.x).toBeCloseTo(8); expect(window.end.y).toBeCloseTo(3.5);
  expect(project.referenceImage?.metersPerPixel).toBeCloseTo(.025);
  expect(validateProject(project).filter(issue => issue.severity === 'error')).toEqual([]);
  expect(interceptedRequests).toBe(1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  expect(errors).toEqual([]);
});
