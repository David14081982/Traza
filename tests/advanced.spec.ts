import {test,expect,type Page} from '@playwright/test';
async function brief(page:Page,category:string,description:string){await page.goto('/');await page.locator('.category-open').filter({has:page.getByRole('heading',{name:category,exact:true})}).click();await page.getByRole('button',{name:'Adaptar a mi terreno'}).click();await page.getByRole('button',{name:'Continuar',exact:true}).click();await page.getByLabel('Describe tu proyecto',{exact:true}).fill(description);}
async function download(page:Page,name:string){const event=page.waitForEvent('download');await page.getByRole('button',{name,exact:true}).click();const stream=await(await event).createReadStream();const chunks:Buffer[]=[];for await(const chunk of stream!)chunks.push(Buffer.from(chunk));return Buffer.concat(chunks);}

test('commercial alternatives have editable parking, geometry, materials and exportable GLB',async({page},info)=>{
 const errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));
 await brief(page,'Locales comerciales','Quiero construir tres locales comerciales de 4 x 6 metros con tres cajones de estacionamiento');
 await page.getByRole('button',{name:'Comparar alternativas de distribución'}).click();
 await expect(page.locator('.alternative-card').first()).toBeVisible();await page.screenshot({path:info.outputPath('commercial-alternatives.png'),fullPage:true});
 await page.getByRole('button',{name:'Editar esta alternativa'}).first().click();await expect(page.getByTestId('room').first()).toBeVisible();await expect(page.getByTestId('site-feature').first()).toBeVisible();
 await page.getByRole('button',{name:'Revisión',exact:true}).click();await expect(page.locator('.issue.error')).toHaveCount(0);await expect(page.getByRole('region',{name:'Normativa de Hermosillo'})).toBeVisible();
 await page.getByRole('button',{name:'3D',exact:true}).click();await expect(page.locator('canvas[aria-label^="Modelo arquitectónico 3D"]')).toBeVisible();
 await page.getByLabel('Calidad 3D').selectOption('detail');await page.getByLabel('Vista de cámara').selectOption('aerial');await page.getByRole('button',{name:'Mostrar cubiertas'}).click();await page.getByRole('button',{name:'Corte a 1.20 m'}).click();
 await page.screenshot({path:info.outputPath('commercial-3d.png'),fullPage:true});
 await page.getByLabel('Vista de cámara').selectOption('walk');await page.getByRole('button',{name:'Avanzar',exact:true}).click();await page.getByRole('button',{name:'Girar derecha'}).click();
 await page.getByRole('button',{name:'Exportar',exact:true}).click();const data=await download(page,'Descargar modelo GLB');expect(data.subarray(0,4).toString()).toBe('glTF');expect(data.readUInt32LE(8)).toBe(data.length);
 const project=JSON.parse((await download(page,'Descargar proyecto JSON')).toString());expect(project.siteFeatures.filter((f:{kind:string})=>f.kind==='parking')).toHaveLength(3);
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth)).toBe(true);expect(errors).toEqual([]);
});

test('irregular lot keeps its polygon in alternative, saved project and 2D',async({page})=>{
 await page.goto('/');await page.locator('.category-open').filter({has:page.getByRole('heading',{name:'Casas económicas',exact:true})}).click();await page.getByRole('button',{name:'Adaptar a mi terreno'}).click();
 await page.getByRole('checkbox',{name:'Definir un terreno irregular'}).check();await page.getByLabel('X vértice 3',{exact:true}).fill('11');
 await page.getByRole('button',{name:'Continuar',exact:true}).click();await page.getByLabel('Describe tu proyecto',{exact:true}).fill('Casa con tres recámaras y dos baños');await page.getByRole('button',{name:'Comparar alternativas de distribución'}).click();await page.getByRole('button',{name:'Editar esta alternativa'}).first().click();
 await expect(page.getByTestId('plot-boundary')).toHaveAttribute('points',/11,18/);await expect(page.getByTestId('room')).toHaveCount(8);
 await page.getByRole('button',{name:'Exportar',exact:true}).click();const project=JSON.parse((await download(page,'Descargar proyecto JSON')).toString());expect(project.plot.vertices[2]).toEqual({x:11,y:18});const svg=(await download(page,'Descargar plano SVG')).toString();const contour=await page.evaluate(source=>{const document=new DOMParser().parseFromString(source,'image/svg+xml');return document.querySelector('path[data-layer="TERRENO"]')?.getAttribute('d')?.match(/-?\d+(?:\.\d+)?/g)?.map(Number);},svg);expect(contour).toEqual([0,0,14,0,11,18,0,18]);
});

test('multimodal API fixture is converted into reviewed editable geometry without pretending a live provider',async({page},info)=>{
 const errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));
 // Explicit test fixture only: the real endpoint stays disabled without credentials and budget.
 const recognition={coordinateSystem:'normalized-image',rooms:[{id:'r1',name:'Estancia detectada',bounds:{x:.1,y:.1,width:.4,depth:.5},confidence:.96}],walls:[{id:'w1',roomId:'r1',start:{x:.1,y:.1},end:{x:.5,y:.1},confidence:.95}],openings:[{id:'d1',roomId:'r1',kind:'door',wall:'south',offsetRatio:.25,widthRatio:.25,confidence:.95},{id:'v1',roomId:'r1',kind:'window',wall:'north',offsetRatio:.25,widthRatio:.3,confidence:.94}],dimensions:[{id:'dim1',roomId:'r1',axis:'width',start:{x:.1,y:.1},end:{x:.5,y:.1},valueM:4,source:'written',label:'4m',confidence:.96}],annotations:[{text:'Sala',confidence:.95}],warnings:[]};
 await page.route('**/api/status',route=>route.fulfill({json:{sketch:true}}));
 await page.route('**/api/sketch',route=>route.fulfill({json:{recognition,source:'openai',geometryValidated:false}}));await page.goto('/');
 const png=await page.evaluate(()=>{const c=document.createElement('canvas');c.width=c.height=400;const ctx=c.getContext('2d')!;ctx.fillStyle='white';ctx.fillRect(0,0,400,400);ctx.strokeRect(40,40,160,200);ctx.fillStyle='black';ctx.fillText('4 m',100,32);return c.toDataURL('image/png').split(',')[1];});
 await page.getByRole('button',{name:'Fotografiar un boceto',exact:true}).click();await page.getByLabel('Subir imagen de boceto',{exact:true}).setInputFiles({name:'fixture.png',mimeType:'image/png',buffer:Buffer.from(png,'base64')});await page.getByRole('button',{name:'Analizar boceto con IA',exact:true}).click();
 await page.getByRole('button',{name:'Aplicar escala',exact:true}).click();await expect(page.getByRole('button',{name:'Crear proyecto editable',exact:true})).toBeDisabled();await page.getByRole('checkbox',{name:/Revisé las medidas del terreno/}).check();await page.screenshot({path:info.outputPath('recognition-review.png'),fullPage:true});await page.getByRole('button',{name:'Crear proyecto editable',exact:true}).click();
 await expect(page.getByTestId('room')).toHaveCount(1);await page.getByRole('button',{name:'Exportar',exact:true}).click();const project=JSON.parse((await download(page,'Descargar proyecto JSON')).toString());expect(project.rooms[0].width).toBe(4);expect(project.rooms[0].doors).toHaveLength(1);expect(project.rooms[0].windows).toHaveLength(1);expect(project.referenceImage).toBeTruthy();expect(errors).toEqual([]);
});
