/** Budget documents: A4 PDF (complete or materials only), CSV for spreadsheets and a PNG summary card. */
import type { Project } from './engine'
import type { Budget } from './budgetSchema'
import { MATERIALS, PRICE_DATE, PRICE_SOURCES, STAGES, evaluateBudget, money, quantity, type BudgetResult } from './budget'

export interface BudgetImage { id: string; name: string; caption: string; dataUrl: string; width: number; height: number }
export type BudgetDocument = 'completo' | 'materiales'

const ACCENT = '#a32253', INK = '#35312e', MUTED = '#6f6862', LINE = '#e6dfdc', SOFT = '#f6f3f0'
const latin1 = (s: string) => s.replace(/[–—]/g, '-').replace(/[“”]/g, '"').replace(/[‘’]/g, "'").replace(/≈/g, '~').replace(/…/g, '...').replace(/→/g, '->').replace(/[^\x20-\x7e\xa0-\xff\n]/g, '?')
const today = () => new Date().toLocaleDateString('es-MX', { day: 'numeric', month: 'long', year: 'numeric' })

export const ASSUMPTIONS = [
  'Cantidades calculadas con rendimientos y dosificaciones de referencia para obra pequeña en México: concreto hecho en obra por volumen (f\'c 150: 7 bultos, f\'c 200: 8 bultos y f\'c 250: 9 bultos de cemento por m³), mortero cemento-arena 1:4 con 7 bultos por m³ y desperdicios de 3 a 10 % según el material.',
  'La explosión de insumos redondea a unidades de compra (bultos, piezas, medios m³, galones de 4 L); por eso su importe puede ser mayor que la suma de las partidas.',
  'Mano de obra en jornadas de cuadrilla (oficial + ayudantes) según rendimientos típicos; el plazo suma las etapas en secuencia más los tiempos de curado y secado, por lo que es conservador.',
  'No incluye: proyecto ejecutivo, cálculo estructural, estudio de suelo, licencias y permisos, fletes y acarreos, renta de equipo, limpieza final, honorarios ni imprevistos, salvo que se agreguen como concepto libre o en indirectos.',
  'Es un presupuesto de anteproyecto: confirma precios con tus proveedores y cantidades con el proyecto ejecutivo antes de contratar o comprar.',
]

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(String(reader.result)); reader.onerror = () => reject(reader.error); reader.readAsDataURL(blob) })
}
function imageSize(dataUrl: string): Promise<{ width: number; height: number }> {
  return new Promise((resolve, reject) => { const img = new Image(); img.onload = () => resolve({ width: img.naturalWidth, height: img.naturalHeight }); img.onerror = () => reject(new Error('Imagen no legible')); img.src = dataUrl })
}
async function planImage(project: Project): Promise<BudgetImage | undefined> {
  if (!project.rooms.length) return undefined
  const { projectPNG } = await import('./exports')
  const level = [...project.levels].sort((a, b) => a.elevation - b.elevation)[0]?.id ?? 0
  const dataUrl = await blobToDataUrl(await projectPNG(project, level))
  return { id: 'plan', name: 'planta', caption: `Planta ${project.levels.find(l => l.id === level)?.name.toLowerCase() ?? ''} del proyecto (cotas en metros)`, dataUrl, ...(await imageSize(dataUrl)) }
}

export async function budgetPDF(project: Project, budget: Budget, images: BudgetImage[], kind: BudgetDocument): Promise<ArrayBuffer> {
  const { jsPDF } = await import('jspdf')
  const r = evaluateBudget(budget), s = budget.settings, withLabor = kind === 'completo'
  const pdf = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'portrait', compress: true })
  const W = pdf.internal.pageSize.getWidth(), H = pdf.internal.pageSize.getHeight(), X = 15, CW = W - 30
  pdf.setProperties({ title: `Presupuesto · ${project.name}`, subject: 'Presupuesto de obra TRAZA', creator: 'TRAZA' })
  const title = withLabor ? 'Presupuesto de obra' : 'Presupuesto de materiales'
  let y = 0
  const header = (subtitle: string) => {
    pdf.setFont('helvetica', 'bold'); pdf.setFontSize(15); pdf.setTextColor(ACCENT); pdf.text('TRAZA', X, 16)
    pdf.setFontSize(11); pdf.setTextColor(INK); pdf.text(latin1((pdf.splitTextToSize(project.name, CW - 30) as string[])[0] ?? ''), X + 26, 16)
    pdf.setFont('helvetica', 'normal'); pdf.setFontSize(8.5); pdf.setTextColor(MUTED); pdf.text(latin1(subtitle), X, 22)
    pdf.setDrawColor(LINE); pdf.line(X, 25, W - X, 25)
    y = 32
  }
  const newPage = (subtitle: string) => { pdf.addPage('a4', 'portrait'); header(subtitle) }
  const ensure = (h: number, subtitle: string) => { if (y + h > H - 16) { newPage(subtitle); return true } return false }
  const paragraph = (text: string, size = 8.5, color = INK, bold = false, width = CW) => {
    pdf.setFont('helvetica', bold ? 'bold' : 'normal'); pdf.setFontSize(size); pdf.setTextColor(color)
    for (const row of pdf.splitTextToSize(latin1(text), width) as string[]) { ensure(size * 0.45, title); pdf.text(row, X, y); y += size * 0.45 }
    y += 1.5
  }
  const sectionTitle = (text: string) => { ensure(14, title); y += 2; pdf.setFont('helvetica', 'bold'); pdf.setFontSize(12); pdf.setTextColor(ACCENT); pdf.text(latin1(text), X, y); y += 6 }

  type Col = { title: string; width: number; align?: 'left' | 'right' }
  type Cell = string | { text: string; sub?: string }
  type Row = { cells: Cell[]; bold?: boolean; fill?: string }
  const table = (cols: Col[], rows: Row[], subtitle: string) => {
    const drawHead = () => {
      pdf.setFillColor(SOFT); pdf.rect(X, y - 4, CW, 7, 'F'); pdf.setFont('helvetica', 'bold'); pdf.setFontSize(7.5); pdf.setTextColor(MUTED)
      let cx = X; for (const c of cols) { pdf.text(latin1(c.title), c.align === 'right' ? cx + c.width - 1.5 : cx + 1.5, y, { align: c.align === 'right' ? 'right' : 'left' }); cx += c.width }
      y += 7.5
    }
    drawHead()
    for (const row of rows) {
      const parts = row.cells.map((cell, i) => {
        const main = typeof cell === 'string' ? cell : cell.text, sub = typeof cell === 'string' ? '' : cell.sub ?? ''
        pdf.setFontSize(8); const a = pdf.splitTextToSize(latin1(main), cols[i].width - 3) as string[]
        pdf.setFontSize(6.8); const b = sub ? pdf.splitTextToSize(latin1(sub), cols[i].width - 3) as string[] : []
        return { a, b }
      })
      const h = Math.max(...parts.map(p => p.a.length * 3.6 + p.b.length * 3)) + 2.4
      // A stage heading keeps room for its first concept so it is never left alone at the page end.
      if (ensure(h + 2 + (row.fill ? 12 : 0), subtitle)) drawHead()
      if (row.fill) { pdf.setFillColor(row.fill); pdf.rect(X, y - 3.4, CW, h, 'F') }
      let cx = X
      parts.forEach((p, i) => {
        const c = cols[i], right = c.align === 'right', tx = right ? cx + c.width - 1.5 : cx + 1.5
        let ty = y
        pdf.setFont('helvetica', row.bold || (i === 1 && p.b.length) ? 'bold' : 'normal'); pdf.setFontSize(8); pdf.setTextColor(INK)
        for (const line of p.a) { pdf.text(line, tx, ty, { align: right ? 'right' : 'left' }); ty += 3.6 }
        pdf.setFont('helvetica', 'normal'); pdf.setFontSize(6.8); pdf.setTextColor(MUTED)
        for (const line of p.b) { pdf.text(line, tx, ty, { align: right ? 'right' : 'left' }); ty += 3 }
        cx += c.width
      })
      y += h; pdf.setDrawColor(LINE); pdf.line(X, y - 3.4, W - X, y - 3.4)
    }
    y += 3
  }

  // ---- summary page
  header(`${title} · ${today()}`)
  pdf.setFont('helvetica', 'bold'); pdf.setFontSize(20); pdf.setTextColor(INK); pdf.text(latin1(title), X, y + 4); y += 11
  paragraph([budget.client && `Cliente: ${budget.client}`, `Proyecto: ${project.name}`, `Precios de referencia en MXN, ${PRICE_DATE}${s.addVat ? ', más IVA' : ''}`].filter(Boolean).join('   ·   '), 8.5, MUTED)
  const hero = images[0]
  if (hero) {
    const maxW = CW, maxH = 78, ratio = Math.min(maxW / hero.width, maxH / hero.height), w = hero.width * ratio, h = hero.height * ratio
    try { pdf.addImage(hero.dataUrl, hero.dataUrl.startsWith('data:image/png') ? 'PNG' : 'JPEG', X + (CW - w) / 2, y, w, h, undefined, 'FAST'); y += h + 2; paragraph(hero.caption || hero.name, 7, MUTED) } catch { /* unreadable image: keep the document */ }
  }
  const box = (x: number, label: string, value: string, wide: number, strong = false) => {
    pdf.setFillColor(strong ? '#fbeaf0' : SOFT); pdf.roundedRect(x, y, wide, 19, 2, 2, 'F')
    pdf.setFont('helvetica', 'normal'); pdf.setFontSize(7.5); pdf.setTextColor(MUTED); pdf.text(latin1(label), x + 3, y + 6)
    pdf.setFont('helvetica', 'bold'); pdf.setFontSize(strong ? 13 : 11.5); pdf.setTextColor(strong ? ACCENT : INK); pdf.text(latin1(value), x + 3, y + 14)
  }
  ensure(46, title)
  const third = (CW - 6) / 3
  box(X, 'Materiales (lista de compra)', money(r.materialsPurchase + r.freeCost), third)
  box(X + third + 3, withLabor ? (s.includeLabor ? 'Mano de obra' : 'Mano de obra (no incluida en total)') : 'Jornales estimados', withLabor ? money(r.laborCost) : `${quantity(r.officialDays, 1)} of. + ${quantity(r.helperDays, 1)} ay.`, third)
  box(X + 2 * (third + 3), 'Plazo estimado', `${quantity(r.totalDays, 1)} días ≈ ${quantity(r.weeks, 1)} sem.`, third)
  y += 22
  const materialsOnlyTotal = (r.materialsPurchase + r.freeCost) * (1 + s.indirectPct / 100) * (s.addVat ? 1.16 : 1)
  box(X, withLabor ? `Total${s.includeLabor ? '' : ' sin mano de obra'}${s.indirectPct ? ` con ${quantity(s.indirectPct, 1)} % de indirectos` : ''}${s.addVat ? ' + IVA' : ''}` : `Total de materiales${s.indirectPct ? ` con ${quantity(s.indirectPct, 1)} % de indirectos` : ''}${s.addVat ? ' + IVA' : ''}`, money(withLabor ? r.total : materialsOnlyTotal), CW, true)
  y += 25
  paragraph(`Plazo: ${quantity(r.workDays, 1)} días de trabajo con ${s.crews} ${s.crews === 1 ? 'cuadrilla' : 'cuadrillas'} en paralelo + ${quantity(r.waitDays, 0)} días de curado y secado, a ${quantity(s.workdaysPerWeek, 1)} días por semana. Jornales: ${quantity(r.officialDays, 1)} de oficial y ${quantity(r.helperDays, 1)} de ayudante${withLabor ? ` (oficial ${money(s.wageOfficial)}, ayudante ${money(s.wageHelper)} por jornada)` : ''}.`, 8.2, INK)
  if (r.rounding > 0.5) paragraph(`Redondeo a unidades de compra incluido en materiales: ${money(r.rounding)}.`, 7.5, MUTED)
  if (budget.notes.trim()) { paragraph('Notas', 9, ACCENT, true); paragraph(budget.notes, 8.2) }

  // ---- concepts by stage
  newPage(`${title} · Presupuesto por partidas`)
  sectionTitle('Presupuesto por partidas')
  const cols: Col[] = withLabor
    ? [{ title: '#', width: 8 }, { title: 'Concepto', width: 82 }, { title: 'Cantidad', width: 22, align: 'right' }, { title: 'Materiales', width: 22, align: 'right' }, { title: 'Mano de obra', width: 22, align: 'right' }, { title: 'Importe', width: CW - 156, align: 'right' }]
    : [{ title: '#', width: 8 }, { title: 'Concepto', width: 112 }, { title: 'Cantidad', width: 26, align: 'right' }, { title: 'Materiales', width: CW - 146, align: 'right' }]
  const rows: Row[] = []
  let index = 0
  for (const stage of r.stages) {
    rows.push({ cells: [{ text: '' }, { text: stage.name.toUpperCase() }, '', ...(withLabor ? ['', '', ''] : [''])], bold: true, fill: SOFT })
    for (const l of stage.lines) {
      index++
      const sub = [l.spec, l.line.note, l.detail].filter(Boolean).join(' · ')
      const material = l.materialCost + l.directCost
      rows.push({ cells: [String(index), { text: l.name, sub }, `${quantity(l.line.quantity)} ${l.unit}`, money(material), ...(withLabor ? [money(l.laborCost), money(material + (s.includeLabor ? l.laborCost : 0))] : [])] })
    }
    rows.push({ cells: ['', { text: `Subtotal ${stage.name.toLowerCase()}` }, '', money(stage.materialCost), ...(withLabor ? [money(stage.laborCost), money(stage.materialCost + (s.includeLabor ? stage.laborCost : 0))] : [])], bold: true })
  }
  if (r.rounding > 0.5) rows.push({ cells: ['', { text: 'Redondeo a unidades de compra' }, '', money(r.rounding), ...(withLabor ? ['', money(r.rounding)] : [])] })
  table(cols, rows, `${title} · Presupuesto por partidas`)

  // ---- shopping list
  sectionTitle('Explosión de insumos · lista de compra')
  table([{ title: '#', width: 8 }, { title: 'Material', width: 72 }, { title: 'Requerido', width: 22, align: 'right' }, { title: 'A comprar', width: 26, align: 'right' }, { title: 'P. unitario', width: 22, align: 'right' }, { title: 'Importe', width: CW - 150, align: 'right' }],
    [...r.explosion.map((e, i) => ({ cells: [String(i + 1), { text: e.material.name, sub: e.overridden ? 'Precio capturado por el usuario' : e.material.basis === 'referencia' ? 'Precio de referencia publicado' : 'Precio estimado: confirmar con proveedor' }, quantity(e.exact), `${quantity(e.purchase)} ${e.material.unit}`, money(e.price), money(e.cost)] as Cell[] })),
      { cells: ['', { text: 'Total de materiales' }, '', '', '', money(r.materialsPurchase)], bold: true, fill: SOFT }],
    `${title} · Explosión de insumos`)
  const free = r.lines.filter(l => l.directCost > 0)
  if (free.length) table([{ title: 'Concepto libre', width: 120 }, { title: 'Cantidad', width: 30, align: 'right' }, { title: 'Importe', width: CW - 150, align: 'right' }], free.map(l => ({ cells: [l.name, `${quantity(l.line.quantity)} ${l.unit}`, money(l.directCost)] })), `${title} · Explosión de insumos`)

  // ---- labor and schedule
  sectionTitle('Mano de obra y programa de obra')
  table([{ title: 'Etapa', width: 70 }, { title: 'Jornadas de cuadrilla', width: 32, align: 'right' }, { title: 'Días de trabajo', width: 26, align: 'right' }, { title: 'Espera', width: 22, align: 'right' }, ...(withLabor ? [{ title: 'Mano de obra', width: CW - 150, align: 'right' as const }] : [])],
    [...r.stages.map(st => ({ cells: [{ text: st.name, sub: st.waitDays ? `Espera: ${st.waitReason}` : '' }, quantity(st.crewDays, 1), quantity(st.workDays, 1), st.waitDays ? `${st.waitDays} d` : '-', ...(withLabor ? [money(st.laborCost)] : [])] as Cell[] })),
      { cells: ['Total', quantity(r.crewDays, 1), quantity(r.workDays, 1), `${r.waitDays} d`, ...(withLabor ? [money(r.laborCost)] : [])], bold: true, fill: SOFT }],
    `${title} · Mano de obra`)

  // ---- images
  const gallery = images.slice(hero ? 1 : 0)
  if (gallery.length) {
    newPage(`${title} · Imágenes del proyecto`)
    sectionTitle('Imágenes y renders del proyecto')
    for (const img of gallery) {
      const ratio = Math.min(CW / img.width, 105 / img.height), w = img.width * ratio, h = img.height * ratio
      ensure(h + 12, `${title} · Imágenes del proyecto`)
      try { pdf.addImage(img.dataUrl, img.dataUrl.startsWith('data:image/png') ? 'PNG' : 'JPEG', X + (CW - w) / 2, y, w, h, undefined, 'FAST'); y += h + 3 } catch { continue }
      paragraph(img.caption || img.name, 7.5, MUTED)
      y += 3
    }
  }

  // ---- assumptions
  sectionTitle('Supuestos, alcances y fuentes de precios')
  for (const a of ASSUMPTIONS) paragraph('· ' + a, 7.8)
  paragraph(`Precios de referencia (${PRICE_DATE}), rangos publicados en México en 2026; Hermosillo puede variar. "Estimado" indica que no se encontró precio publicado y debe confirmarse:`, 7.8)
  for (const src of PRICE_SOURCES) paragraph(`${src.title} · ${src.url}`, 7, MUTED)

  const pages = pdf.getNumberOfPages()
  for (let i = 1; i <= pages; i++) { pdf.setPage(i); pdf.setFont('helvetica', 'normal'); pdf.setFontSize(7); pdf.setTextColor(MUTED); pdf.text(latin1(`TRAZA · ${title} de anteproyecto · ${i} / ${pages}`), X, H - 8) }
  return pdf.output('arraybuffer')
}

export async function budgetImages(project: Project, budget: Budget, attachments: BudgetImage[]): Promise<BudgetImage[]> {
  if (!budget.settings.includePlan) return attachments
  const plan = await planImage(project).catch(() => undefined)
  return plan ? [...attachments, plan] : attachments
}

export function budgetCSV(project: Project, budget: Budget): string {
  const r = evaluateBudget(budget), q = (v: string | number) => `"${String(v).replace(/"/g, '""')}"`, n = (v: number) => v.toFixed(2)
  const out: string[] = [[q('Presupuesto TRAZA'), q(project.name), q(budget.client), q(`Precios ${PRICE_DATE}`)].join(',')]
  out.push('', ['Etapa', '#', 'Concepto', 'Especificación', 'Nota', 'Cantidad', 'Unidad', 'Materiales MXN', 'Jornadas de cuadrilla', 'Mano de obra MXN'].map(q).join(','))
  let i = 0
  for (const st of r.stages) for (const l of st.lines) out.push([q(st.name), ++i, q(l.name), q(l.spec), q(l.line.note ?? ''), n(l.line.quantity), q(l.unit), n(l.materialCost + l.directCost), n(l.crewDays), n(l.laborCost)].join(','))
  out.push('', ['Insumo', 'Unidad', 'Requerido', 'A comprar', 'Precio unitario MXN', 'Importe MXN', 'Precio'].map(q).join(','))
  for (const e of r.explosion) out.push([q(e.material.name), q(e.material.unit), n(e.exact), n(e.purchase), n(e.price), n(e.cost), q(e.overridden ? 'usuario' : e.material.basis)].join(','))
  out.push('', [q('Materiales'), n(r.materialsPurchase + r.freeCost)].join(','), [q('Mano de obra'), n(r.laborCost), q(budget.settings.includeLabor ? 'incluida' : 'no incluida en total')].join(','),
    [q('Indirectos'), n(r.indirect)].join(','), [q('IVA'), n(r.vat)].join(','), [q('Total'), n(r.total)].join(','), [q('Plazo (días)'), n(r.totalDays)].join(','))
  return '﻿' + out.join('\r\n')
}

/** 1080 × 1350 summary card for messaging apps. */
export async function budgetPNG(project: Project, budget: Budget, images: BudgetImage[]): Promise<Blob> {
  const r: BudgetResult = evaluateBudget(budget), s = budget.settings
  const canvas = document.createElement('canvas'); canvas.width = 1080; canvas.height = 1350
  const c = canvas.getContext('2d')
  if (!c) throw new Error('Este navegador no permite generar la imagen.')
  const font = (size: number, weight = 600) => `${weight} ${size}px Manrope, "Helvetica Neue", Arial, sans-serif`
  c.fillStyle = '#ffffff'; c.fillRect(0, 0, 1080, 1350)
  c.fillStyle = ACCENT; c.font = font(34, 800); c.fillText('TRAZA', 60, 86)
  c.fillStyle = MUTED; c.font = font(26, 600); c.fillText(budget.settings.includeLabor ? 'Presupuesto de obra' : 'Presupuesto de materiales', 200, 86)
  c.fillStyle = INK; c.font = font(46, 800)
  const name = project.name.length > 34 ? project.name.slice(0, 33) + '…' : project.name
  c.fillText(name, 60, 150)
  let y = 180
  const hero = images[0]
  if (hero) {
    const img = new Image(); img.src = hero.dataUrl
    await img.decode().catch(() => undefined)
    if (img.naturalWidth) {
      const ratio = Math.min(960 / img.naturalWidth, 470 / img.naturalHeight), w = img.naturalWidth * ratio, h = img.naturalHeight * ratio
      c.fillStyle = SOFT; c.fillRect(60, y, 960, 470); c.drawImage(img, 60 + (960 - w) / 2, y + (470 - h) / 2, w, h)
      y += 490
    }
  }
  c.fillStyle = '#fbeaf0'
  if (typeof c.roundRect === 'function') { c.beginPath(); c.roundRect(60, y, 960, 140, 22); c.fill() } else c.fillRect(60, y, 960, 140)
  c.fillStyle = MUTED; c.font = font(26, 700); c.fillText(s.includeLabor ? 'Total estimado' : 'Total de materiales', 90, y + 48)
  c.fillStyle = ACCENT; c.font = font(64, 800); c.fillText(money(s.includeLabor ? r.total : (r.materialsPurchase + r.freeCost) * (1 + s.indirectPct / 100) * (s.addVat ? 1.16 : 1)), 90, y + 118)
  y += 175
  const stats: Array<[string, string]> = [
    ['Materiales', money(r.materialsPurchase + r.freeCost)],
    ['Mano de obra', s.includeLabor ? money(r.laborCost) : `${money(r.laborCost)} (aparte)`],
    ['Plazo', `${quantity(r.totalDays, 0)} días ≈ ${quantity(r.weeks, 1)} semanas`],
    ['Jornales', `${quantity(r.officialDays, 0)} oficial · ${quantity(r.helperDays, 0)} ayudante`],
  ]
  for (const [label, value] of stats) { c.fillStyle = MUTED; c.font = font(26, 600); c.fillText(label, 60, y); c.fillStyle = INK; c.font = font(28, 800); c.textAlign = 'right'; c.fillText(value, 1020, y); c.textAlign = 'left'; y += 46 }
  y += 10; c.fillStyle = INK; c.font = font(28, 800); c.fillText('Principales materiales', 60, y); y += 42
  for (const e of r.explosion.slice(0, Math.max(3, Math.floor((1260 - y) / 38)))) {
    c.fillStyle = INK; c.font = font(23, 600); const label = e.material.name.replace(/\s*\(.*\)$/, '')
    c.fillText(`${quantity(e.purchase)} ${e.material.unit} · ${label.length > 42 ? label.slice(0, 41) + '…' : label}`, 60, y)
    c.textAlign = 'right'; c.fillText(money(e.cost), 1020, y); c.textAlign = 'left'; y += 38
  }
  c.fillStyle = MUTED; c.font = font(20, 600); c.fillText(`Precios de referencia ${PRICE_DATE} · confirma con tu proveedor · anteproyecto`, 60, 1310)
  return new Promise((resolve, reject) => canvas.toBlob(b => (b ? resolve(b) : reject(new Error('No se pudo generar la imagen.'))), 'image/png'))
}

export const stageName = (id: string) => STAGES.find(s => s[0] === id)?.[1] ?? id
export const materialName = (id: string) => MATERIALS[id]?.name ?? id

/** Quote request for one supplier trade: quantities without prices and blanks the supplier fills in. */
export async function quoteRequestPDF(project: Project, group: import('./quotes').QuoteGroup, profile: import('./quotes').QuoteProfile): Promise<ArrayBuffer> {
  const { jsPDF } = await import('jspdf')
  const pdf = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'portrait', compress: true })
  const W = pdf.internal.pageSize.getWidth(), H = pdf.internal.pageSize.getHeight(), X = 15, CW = W - 30
  pdf.setProperties({ title: `Solicitud de cotización · ${group.trade.name} · ${project.name}`, creator: 'TRAZA' })
  const cols: Array<[string, number, 'left' | 'right']> = [['#', 8, 'left'], ['Material o concepto', 86, 'left'], ['Cantidad', 22, 'right'], ['Unidad', 24, 'left'], ['P. unitario', 20, 'right'], ['Importe', CW - 160, 'right']]
  let y = 0
  const header = () => {
    pdf.setFont('helvetica', 'bold'); pdf.setFontSize(15); pdf.setTextColor(ACCENT); pdf.text('TRAZA', X, 16)
    pdf.setFontSize(11); pdf.setTextColor(INK); pdf.text(latin1((pdf.splitTextToSize(project.name, CW - 30) as string[])[0] ?? ''), X + 26, 16)
    pdf.setFont('helvetica', 'normal'); pdf.setFontSize(8.5); pdf.setTextColor(MUTED); pdf.text(latin1(`Solicitud de cotización · ${group.trade.name} · ${today()}`), X, 22)
    pdf.setDrawColor(LINE); pdf.line(X, 25, W - X, 25); y = 33
  }
  const tableHead = () => {
    pdf.setFillColor(SOFT); pdf.rect(X, y - 4, CW, 7, 'F'); pdf.setFont('helvetica', 'bold'); pdf.setFontSize(7.5); pdf.setTextColor(MUTED)
    let cx = X; for (const [title, width, align] of cols) { pdf.text(latin1(title), align === 'right' ? cx + width - 1.5 : cx + 1.5, y, { align }); cx += width }
    y += 7.5
  }
  header()
  pdf.setFont('helvetica', 'bold'); pdf.setFontSize(18); pdf.setTextColor(INK); pdf.text('Solicitud de cotización', X, y + 3); y += 10
  pdf.setFont('helvetica', 'normal'); pdf.setFontSize(9); pdf.setTextColor(INK)
  for (const line of [`Obra: ${project.name}`, profile.location.trim() && `Entrega en: ${profile.location.trim()}`, profile.signature.trim() && `Solicita: ${profile.signature.trim()}`, `Giro: ${group.trade.name}`].filter(Boolean) as string[]) { pdf.text(latin1(line), X, y); y += 5 }
  y += 4
  tableHead()
  group.items.forEach((item, i) => {
    pdf.setFont('helvetica', 'normal'); pdf.setFontSize(8.5)
    const name = pdf.splitTextToSize(latin1(item.name), cols[1][1] - 3) as string[], h = Math.max(1, name.length) * 3.8 + 3.2
    if (y + h > H - 60) { pdf.addPage('a4', 'portrait'); header(); tableHead() }
    pdf.setTextColor(INK)
    let cx = X
    const cells = [String(i + 1), '', quantity(item.quantity), item.unit, '', '']
    cols.forEach(([, width, align], c) => {
      if (c === 1) name.forEach((row, k) => pdf.text(row, cx + 1.5, y + k * 3.8))
      else if (cells[c]) pdf.text(latin1(cells[c]), align === 'right' ? cx + width - 1.5 : cx + 1.5, y, { align })
      cx += width
    })
    y += h; pdf.setDrawColor(LINE); pdf.line(X, y - 3.4, W - X, y - 3.4)
  })
  y += 6
  if (y > H - 58) { pdf.addPage('a4', 'portrait'); header() }
  pdf.setFont('helvetica', 'bold'); pdf.setFontSize(9); pdf.setTextColor(INK); pdf.text('Para el proveedor', X, y); y += 7
  pdf.setFont('helvetica', 'normal'); pdf.setFontSize(8.5)
  for (const label of ['Subtotal', 'IVA', 'Total', 'Vigencia de la cotización', 'Tiempo de entrega', 'Costo de entrega', 'Proveedor y contacto']) {
    pdf.setTextColor(MUTED); pdf.text(latin1(label), X, y); pdf.setDrawColor(LINE); pdf.line(X + 48, y + 0.8, W - X, y + 0.8); y += 6.5
  }
  const pages = pdf.getNumberOfPages()
  for (let i = 1; i <= pages; i++) { pdf.setPage(i); pdf.setFont('helvetica', 'normal'); pdf.setFontSize(7); pdf.setTextColor(MUTED); pdf.text(latin1(`Solicitud generada con TRAZA · cantidades de compra estimadas para anteproyecto · ${i} / ${pages}`), X, H - 8) }
  return pdf.output('arraybuffer')
}
