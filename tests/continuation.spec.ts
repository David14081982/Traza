import { expect, test, type Page } from '@playwright/test';

async function exportProject(page: Page) {
  await page.getByRole('button', { name: 'Exportar', exact: true }).click();
  const pending = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Descargar proyecto JSON' }).click();
  const download = await pending;
  const stream = await download.createReadStream();
  const chunks: Buffer[] = [];
  for await (const chunk of stream!) chunks.push(Buffer.from(chunk));
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

async function sketchFixture(page: Page) {
  const base64 = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 400;
    canvas.height = 400;
    const context = canvas.getContext('2d')!;
    context.fillStyle = '#fff';
    context.fillRect(0, 0, 400, 400);
    context.lineWidth = 3;
    context.strokeStyle = '#333';
    context.strokeRect(40, 40, 320, 320);
    context.beginPath();
    context.moveTo(200, 40);
    context.lineTo(200, 360);
    context.stroke();
    context.font = '18px sans-serif';
    context.fillStyle = '#333';
    context.fillText('8 m', 183, 30);
    context.fillText('Sala', 90, 200);
    context.fillText('Estudio', 245, 200);
    return canvas.toDataURL('image/png').split(',')[1];
  });
  return { name: 'boceto-escala-confirmada.png', mimeType: 'image/png', buffer: Buffer.from(base64, 'base64') };
}

async function markSketchPoint(page: Page, x: number, y: number, touch: boolean) {
  const canvas = page.getByTestId('sketch-canvas');
  await canvas.evaluate(element => element.scrollIntoView({ block: 'center', inline: 'center' }));
  const point = await canvas.evaluate((element, point) => {
    const matrix = (element as SVGSVGElement).getScreenCTM()!;
    const position = new DOMPoint(point.x, point.y).matrixTransform(matrix);
    return { x: position.x, y: position.y };
  }, { x, y });
  if (touch) await page.touchscreen.tap(point.x, point.y);
  else await page.mouse.click(point.x, point.y);
}

test('a calibrated sketch becomes confirmed real geometry with a persistent reference image', async ({ page }, testInfo) => {
  const errors: string[] = [];
  const apiRequests: string[] = [];
  const touch = testInfo.project.name === 'mobile';
  page.on('pageerror', error => errors.push(error.message));
  page.on('request', request => { if (/\/api\//.test(request.url())) apiRequests.push(request.url()); });
  await page.goto('/');
  const image = await sketchFixture(page);
  await page.getByRole('button', { name: 'Fotografiar un boceto', exact: true }).click();
  await page.getByLabel('Subir imagen de boceto', { exact: true }).setInputFiles(image);
  await page.getByRole('button', { name: 'Calibrar y trazar mi boceto' }).click();
  await expect(page.getByTestId('sketch-canvas')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Confirmar escala' })).toBeDisabled();
  await markSketchPoint(page, 40, 40, touch);
  await markSketchPoint(page, 360, 40, touch);
  await page.getByRole('spinbutton', { name: 'Longitud real del segmento (m)', exact: true }).fill('8');
  await page.getByRole('button', { name: 'Confirmar escala' }).click();
  await expect(page.getByRole('button', { name: 'Empezar a trazar' })).toBeDisabled();
  await markSketchPoint(page, 40, 40, touch);
  await page.getByRole('spinbutton', { name: 'Frente del terreno (m)', exact: true }).fill('8');
  await page.getByRole('spinbutton', { name: 'Fondo del terreno (m)', exact: true }).fill('8');
  await page.getByRole('button', { name: 'Empezar a trazar' }).click();
  await markSketchPoint(page, 40, 40, touch);
  await markSketchPoint(page, 200, 360, touch);
  await page.getByRole('button', { name: 'Confirmar medidas', exact: true }).click();
  await page.getByRole('textbox', { name: 'Nombre del proyecto trazado' }).fill('Boceto calibrado real');
  await page.getByRole('textbox', { name: 'Nombre del espacio 1', exact: true }).fill('Sala trazada');
  expect(Number(await page.getByRole('spinbutton', { name: 'Ancho espacio 1' }).inputValue())).toBeCloseTo(4, 1);
  expect(Number(await page.getByRole('spinbutton', { name: 'Fondo espacio 1' }).inputValue())).toBeCloseTo(8, 1);
  await expect(page.getByRole('button', { name: 'Confirma 1 espacio' })).toBeDisabled();
  await page.getByRole('checkbox', { name: 'Confirmar medidas del espacio 1' }).check();
  await expect(page.getByRole('button', { name: 'Crear proyecto desde el boceto' })).toBeDisabled();
  await page.getByRole('checkbox', { name: 'Confirmo la altura indicada' }).check();
  await page.getByRole('spinbutton', { name: 'Ancho espacio 1' }).fill('4.1');
  await expect(page.getByRole('checkbox', { name: 'Confirmar medidas del espacio 1' })).not.toBeChecked();
  await page.getByRole('spinbutton', { name: 'Ancho espacio 1' }).fill('4');
  await page.getByRole('spinbutton', { name: 'Fondo espacio 1' }).fill('8');
  await page.getByRole('spinbutton', { name: 'X espacio 1' }).fill('0');
  await page.getByRole('spinbutton', { name: 'Y espacio 1' }).fill('0');
  await page.getByRole('checkbox', { name: 'Confirmar medidas del espacio 1' }).check();
  await expect(page.getByRole('button', { name: 'Crear proyecto desde el boceto' })).toBeEnabled();
  await expect(page.getByRole('alert')).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: testInfo.outputPath('sketch-confirmation.png'), fullPage: true });
  await page.getByRole('button', { name: 'Crear proyecto desde el boceto' }).click();
  await expect(page.getByTestId('room')).toHaveCount(1);
  await expect(page.getByTestId('reference-image')).toHaveCount(1);
  await page.getByRole('button', { name: 'Boceto visible' }).click();
  await expect(page.getByTestId('reference-image')).toHaveCount(0);
  await page.getByRole('button', { name: 'Boceto oculto' }).click();
  await page.getByRole('button', { name: /^Revisión/ }).click();
  await expect(page.getByText('Sala trazada: no tiene puertas.', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: '3D', exact: true }).click();
  await expect(page.locator('canvas[aria-label^="Modelo arquitectónico 3D"]')).toBeVisible();
  const project = await exportProject(page);
  expect(project.rooms[0]).toMatchObject({ name: 'Sala trazada', width: 4, height: 2.8, doors: [], windows: [] });
  expect(project.rooms[0].depth).toBeCloseTo(8, 1);
  expect(project.referenceImage).toMatchObject({ widthPx: 400, heightPx: 400 });
  expect(project.referenceImage.metersPerPixel).toBeCloseTo(.025, 3);
  expect(project.referenceImage.dataUrl).toMatch(/^data:image\/jpeg;base64,/);
  await page.getByRole('button', { name: 'Guardar proyecto' }).click();
  await expect(page.getByText('Guardado en este dispositivo', { exact: true })).toBeVisible();
  await page.reload();
  await page.getByRole('button', { name: /^(Mis proyectos|Proyectos)$/ }).filter({ visible: true }).first().click();
  await page.getByRole('button', { name: 'Abrir proyecto' }).click();
  await expect(page.getByTestId('reference-image')).toHaveAttribute('href', project.referenceImage.dataUrl);
  const reopened = await exportProject(page);
  expect(reopened.rooms).toEqual(project.rooms);
  expect(reopened.referenceImage).toEqual(project.referenceImage);
  await page.getByRole('button', { name: 'Volver a proyectos' }).click();
  page.once('dialog', dialog => dialog.accept());
  await page.getByRole('button', { name: 'Eliminar Boceto calibrado real', exact: true }).click();
  await expect(page.locator('.project-card')).toHaveCount(0);
  await page.locator('input[type="file"][accept=".json,application/json"]').setInputFiles({
    name: 'boceto-calibrado.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(project)),
  });
  await expect(page.getByTestId('reference-image')).toHaveAttribute('href', project.referenceImage.dataUrl);
  await expect(page.getByTestId('room')).toHaveCount(1);
  expect(errors).toEqual([]);
  expect(apiRequests, 'Manual sketch tracing must not call paid or external APIs').toEqual([]);
});

test('a Spanish house brief produces the requested bedrooms and bathroom as editable rooms', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto('/');
  await page.locator('.category-open').filter({ has: page.getByRole('heading', { name: 'Casas económicas', exact: true }) }).click();
  await page.getByRole('button', { name: 'Adaptar a mi terreno' }).click();
  await page.getByRole('textbox', { name: 'Nombre del proyecto', exact: true }).fill('Casa con programa confirmado');
  await page.getByRole('button', { name: 'Continuar', exact: true }).click();
  await page.getByRole('textbox', { name: 'Describe tu proyecto' }).fill('Quiero una casa con dos recámaras, un baño, cocina y sala');
  await page.getByRole('button', { name: 'Generar distribución editable' }).click();
  await expect(page.getByTestId('room')).toHaveCount(6);
  await expect(page.getByRole('button', { name: 'Seleccionar Recámara 1', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Seleccionar Recámara 2', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Seleccionar Baño 1', exact: true })).toBeVisible();
  await page.getByRole('button', { name: /^Revisión/ }).click();
  await expect(page.locator('.issue.error')).toHaveCount(0);
  const project = await exportProject(page);
  expect(project.rooms.map((room: { name: string }) => room.name).sort()).toEqual(['Baño 1', 'Circulación', 'Cocina', 'Estancia-comedor', 'Recámara 1', 'Recámara 2'].sort());
  expect(project.plot).toEqual({ width: 14, depth: 18 });
  expect(errors).toEqual([]);
});
