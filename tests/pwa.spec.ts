import { expect, test, type Page } from '@playwright/test';
import {readFile,writeFile} from 'node:fs/promises';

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

test('saved categories, comparison, free access and JSON restore work through the UI', async ({ page }) => {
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
  await page.getByRole('textbox', { name: 'Nombre del proyecto', exact: true }).fill('Segundo proyecto gratis');
  await page.getByRole('button', { name: 'Continuar', exact: true }).tap();
  await page.getByRole('button', { name: 'Generar distribución editable' }).tap();
  await expect(page.getByTestId('room')).toHaveCount(19);
  await page.getByRole('button', { name: 'Volver a proyectos' }).tap();
  await expect(page.locator('.project-card')).toHaveCount(2);
  page.once('dialog', dialog => dialog.accept());
  await page.getByRole('button', { name: 'Eliminar Proyecto sin conexión', exact: true }).tap();
  await expect(page.locator('.project-card')).toHaveCount(1);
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

test('a real waiting service worker saves the editor before activation and survives a failed save', async ({page},testInfo) => {
  // Change the actual generated worker, preserving every original byte even on failure.
  // This suite has one worker: no other test can read the temporary SW concurrently.
  const workerFile=new URL('../dist/sw.js',import.meta.url);
  const original=await readFile(workerFile);
  try{
    await page.goto('/');
    await page.evaluate(async()=>{await navigator.serviceWorker.ready;});
    await page.reload();
    await expect.poll(()=>page.evaluate(()=>Boolean(navigator.serviceWorker.controller))).toBe(true);
    await createProject(page);
    await expect(page.getByText('Guardado en este dispositivo',{exact:true})).toBeVisible();
    await writeFile(workerFile,Buffer.concat([original,Buffer.from(`\n// TRAZA update QA ${Date.now()}\n`)]));
    await page.evaluate(async()=>{const registration=await navigator.serviceWorker.ready;await registration.update();});
    const notice=page.getByRole('complementary',{name:'Actualización de TRAZA'});
    await expect(notice).toBeVisible();
    await page.evaluate(()=>{
      const transaction=IDBDatabase.prototype.transaction;
      const postMessage=ServiceWorker.prototype.postMessage;
      const probe={blocked:true,completedWrites:0,skipMessages:0,restore:()=>{IDBDatabase.prototype.transaction=transaction;ServiceWorker.prototype.postMessage=postMessage;}};
      (window as unknown as {updateProbe:typeof probe}).updateProbe=probe;
      IDBDatabase.prototype.transaction=function(...args:Parameters<typeof transaction>){
        if(args[1]==='readwrite'&&probe.blocked)throw new DOMException('Almacenamiento no disponible para esta prueba','QuotaExceededError');
        const tx=Reflect.apply(transaction,this,args) as IDBTransaction;
        if(args[1]==='readwrite')tx.addEventListener('complete',()=>{probe.completedWrites++;});
        return tx;
      };
      ServiceWorker.prototype.postMessage=function(...args:Parameters<typeof postMessage>){
        if(args[0]?.type==='SKIP_WAITING'){
          probe.skipMessages++;
          sessionStorage.setItem('update-save-proof',JSON.stringify({completedWrites:probe.completedWrites,skipMessages:probe.skipMessages}));
        }
        Reflect.apply(postMessage,this,args);
      };
    });
    await page.getByRole('textbox',{name:'Nombre del proyecto',exact:true}).fill('Cambios antes de actualizar');
    await notice.getByRole('button',{name:'Actualizar TRAZA',exact:true}).tap();
    await expect(notice.getByRole('alert')).toContainText('No se actualizó TRAZA');
    expect(await page.evaluate(()=>{
      const probe=(window as unknown as {updateProbe:{skipMessages:number}}).updateProbe;
      return {messages:probe.skipMessages,proof:sessionStorage.getItem('update-save-proof')};
    })).toEqual({messages:0,proof:null});
    await expect(page.getByRole('textbox',{name:'Nombre del proyecto',exact:true})).toHaveValue('Cambios antes de actualizar');
    await page.evaluate(()=>{(window as unknown as {updateProbe:{blocked:boolean}}).updateProbe.blocked=false;});
    await page.getByRole('textbox',{name:'Nombre del proyecto',exact:true}).fill('Proyecto conservado tras actualizar');
    await page.screenshot({path:testInfo.outputPath('update-before-activation-mobile.png')});
    await Promise.all([
      page.waitForEvent('framenavigated',frame=>frame===page.mainFrame()),
      notice.getByRole('button',{name:'Actualizar TRAZA',exact:true}).tap(),
    ]);
    await expect(page.getByRole('heading',{name:'¿Qué quieres construir?'})).toBeVisible();
    const proof=await page.evaluate(()=>JSON.parse(sessionStorage.getItem('update-save-proof')!));
    expect(proof.completedWrites).toBeGreaterThan(0);
    expect(proof.skipMessages).toBe(1);
    await expect(notice).toHaveCount(0);
    await page.getByRole('button',{name:'Proyectos',exact:true}).tap();
    await page.getByRole('button',{name:'Abrir proyecto'}).tap();
    await expect(page.getByRole('textbox',{name:'Nombre del proyecto',exact:true})).toHaveValue('Proyecto conservado tras actualizar');
    const restored=JSON.parse((await projectDownload(page)).toString('utf8'));
    expect(restored.name).toBe('Proyecto conservado tras actualizar');
    expect(restored.rooms).toHaveLength(19);
  }finally{
    await writeFile(workerFile,original);
  }
});
