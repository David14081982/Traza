import {expect,test,type Page} from '@playwright/test'
const a='11111111-1111-4111-8111-111111111111',b='22222222-2222-4222-8222-222222222222',c='33333333-3333-4333-8333-333333333333'
const account=(user_id:string)=>({user_id,plan:'plus',effectivePlan:'plus',status:'active',created_at:'2026-01-01T12:00:00Z',period_end:'2099-01-01T12:00:00Z',balances:{available:28,reserved:8}})
const detail=(userId:string,page:number)=>({testMode:true,account:account(userId),balances:{available:28,reserved:8},operations:{page,hasMore:page===0,items:[{id:`operation-${page}`,kind:page===0?'sketch':'interpret',amount:page===0?8:2,status:page===0?'held':'captured',created_at:'2026-01-02T12:00:00Z',expires_at:'2099-01-02T12:00:00Z'}]},ledger:[{id:1,amount:30,reason:'Bienvenida de prueba',created_at:'2026-01-01T12:00:00Z',operation_id:null}],orders:[{id:'test-order',product:'credits25',amount:9900,status:'paid',created_at:'2026-01-01T12:00:00Z'}],costs:{currency:'USD',estimated:true,daily:null,operations:[{id:'estimate-1',user_id:userId,day:'2026-01-02',maximum_micros:400000,estimated_micros:200000,status:'captured',estimate_basis:'Fixture conservador',created_at:'2026-01-02T12:00:00Z'}]}})
async function noOverflow(page:Page){expect(await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth),'La interfaz no debe desbordar horizontalmente').toBe(true)}

test('fixture UI: paginated accounts and consumption render with Spanish labels and responsive detail',async({page},info)=>{
 const errors:string[]=[],requests:string[]=[],external:string[]=[]
 page.on('pageerror',error=>errors.push(error.message));page.on('request',request=>{if(!request.url().startsWith('http://127.0.0.1:4177'))external.push(request.url())})
 await page.route('**/api/admin/**',async route=>{
  const request=route.request(),url=new URL(request.url());requests.push(url.pathname+url.search)
  expect(request.method()).toBe('GET');expect(request.headers().authorization).toBeUndefined()
  if(url.pathname==='/api/admin/accounts')return route.fulfill({json:{testMode:true,accounts:url.searchParams.has('after')?[account(c)]:[account(a),account(b)],nextCursor:url.searchParams.has('after')?null:b}})
  if(url.pathname==='/api/admin/account')return route.fulfill({json:detail(url.searchParams.get('userId')!,Number(url.searchParams.get('page')||0))})
  throw new Error('Unexpected test route')
 })
 await page.goto('/tests/admin-ui/')
 await expect(page.getByRole('heading',{name:'Cuentas comerciales',exact:true})).toBeVisible()
 await expect(page.getByRole('button',{name:'Ver consumo',exact:true})).toHaveCount(2)
 await expect(page.getByRole('button',{name:'Cuentas anteriores',exact:true})).toBeDisabled()
 await page.getByRole('button',{name:'Ver consumo',exact:true}).first().click()
 const panel=page.getByRole('article',{name:'Detalle comercial de cuenta'})
 await expect(panel).toBeVisible();await expect(panel.getByText('Reconocimiento de boceto · 8 créditos',{exact:true})).toBeVisible();await expect(panel.getByText('Reservado',{exact:true})).toBeVisible()
 await expect(panel.getByRole('heading',{name:'Últimos costos estimados de IA · hasta 100'})).toBeVisible()
 await panel.getByRole('button',{name:'Más consumo',exact:true}).click()
 await expect(panel.getByText('Interpretación · 2 créditos',{exact:true})).toBeVisible();await expect(panel.getByRole('button',{name:'Más consumo',exact:true})).toBeDisabled()
 await noOverflow(page);await page.screenshot({path:info.outputPath('admin-account-detail-fixture.png'),fullPage:true})
 await panel.getByRole('button',{name:'Cerrar detalle',exact:true}).click()
 await page.getByRole('button',{name:'Más cuentas',exact:true}).click()
 await expect(page.getByRole('button',{name:'Ver consumo',exact:true})).toHaveCount(1);await expect(page.getByText(c,{exact:true})).toBeVisible();await expect(page.getByRole('button',{name:'Más cuentas',exact:true})).toBeDisabled()
 await page.getByRole('button',{name:'Cuentas anteriores',exact:true}).click();await expect(page.getByRole('button',{name:'Ver consumo',exact:true})).toHaveCount(2)
 await page.getByRole('textbox',{name:'Buscar por identificador de cuenta'}).fill(b);await page.getByRole('button',{name:'Consultar cuenta',exact:true}).click();await expect(panel.getByText(b,{exact:true})).toBeVisible()
 expect(requests.some(url=>url.includes('after='+b))).toBe(true);expect(requests.some(url=>url.includes('page=1'))).toBe(true);expect(errors).toEqual([]);expect(external).toEqual([])
})

test('fixture UI: 403 responses reveal no accounts or details and retain a useful denied state',async({page},info)=>{
 const requests:string[]=[]
 await page.route('**/api/admin/**',async route=>{requests.push(route.request().method());await route.fulfill({status:403,json:{error:'Esta cuenta no tiene permisos de administración.'}})})
 await page.goto('/tests/admin-ui/')
 await expect(page.getByRole('alert')).toHaveText('Esta cuenta no tiene permisos de administración.')
 await expect(page.getByRole('button',{name:'Ver consumo',exact:true})).toHaveCount(0)
 await page.getByRole('textbox',{name:'Buscar por identificador de cuenta'}).fill(a);await page.getByRole('button',{name:'Consultar cuenta',exact:true}).click()
 await expect(page.getByRole('alert')).toHaveText('Esta cuenta no tiene permisos de administración.');await expect(page.getByRole('article',{name:'Detalle comercial de cuenta'})).toHaveCount(0)
 await noOverflow(page);await page.screenshot({path:info.outputPath('admin-forbidden-fixture.png'),fullPage:true});expect(requests.every(method=>method==='GET')).toBe(true)
})
