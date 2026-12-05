import { useEffect, useMemo, useRef, useState } from 'react'
import { Calculator, Download, ImagePlus, Plus, Sparkles, Trash2 } from 'lucide-react'
import type { Project } from './engine'
import { emptyBudget, type Budget, type BudgetLine, type BudgetParam } from './budgetSchema'
import { CONCEPTS, CONCEPT_ORDER, MATERIALS, PRICE_DATE, evaluateBudget, money, newLine, parseBudgetText, quantity, replaceProjectLines, sortLinesByStage, suggestedCrews, takeoffFromProject, type LineResult, type ParamDef } from './budget'
import type { BudgetImage } from './budgetExport'
import { linesFromAi, type AiResult } from './budgetAi'
import QuotePanel from './QuotePanel'
import { getSetting, setSetting } from './storage'
import { downloadExport, exportFilename } from './exports'

const EXAMPLES = ['Recámara de 3.5 x 4 con baño de 1.5 x 2.5, piso porcelanato 60x60 y minisplit', 'Cuarto de 4x4', 'Firme de 10 cm con malla electrosoldada de 4x5', 'Vitropiso 33x33 20 m²', 'Pintura vinílica a 2 manos 60 m²', 'Muro de block de 15 de 6 m de largo, altura 2.5']
const MAX_IMAGES = 8
const imagesKey = (projectId: string) => `budget-images:${projectId}`

async function compressImage(file: File): Promise<BudgetImage> {
  if (!file.type.startsWith('image/')) throw new Error(`${file.name}: solo se aceptan imágenes.`)
  if (file.size > 20 * 1024 * 1024) throw new Error(`${file.name}: supera 20 MB.`)
  const url = URL.createObjectURL(file)
  try {
    const img = new Image(); img.src = url
    await img.decode()
    const scale = Math.min(1, 1600 / Math.max(img.naturalWidth, img.naturalHeight)), width = Math.round(img.naturalWidth * scale), height = Math.round(img.naturalHeight * scale)
    const canvas = document.createElement('canvas'); canvas.width = width; canvas.height = height
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('Este navegador no permite procesar la imagen.')
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, width, height); ctx.drawImage(img, 0, 0, width, height)
    const id = globalThis.crypto?.randomUUID?.() ?? `img-${Date.now()}-${Math.random().toString(36).slice(2)}`
    return { id, name: file.name, caption: file.name.replace(/\.[^.]+$/, ''), dataUrl: canvas.toDataURL('image/jpeg', 0.82), width, height }
  } finally { URL.revokeObjectURL(url) }
}

function ParamField({ def, value, onChange }: { def: ParamDef; value: BudgetParam | undefined; onChange: (v: BudgetParam) => void }) {
  if (def.options) return <label>{def.label}<select value={String(value ?? def.default)} onChange={e => onChange(e.target.value)}>{def.options.map(([v, t]) => <option key={v} value={v}>{t}</option>)}</select></label>
  if (typeof def.default === 'boolean') return <label className="budget-check"><input type="checkbox" checked={Boolean(value ?? def.default)} onChange={e => onChange(e.target.checked)} />{def.label}</label>
  return <label>{def.label}<input type="number" min={def.min} max={def.max} step={def.step ?? 'any'} value={Number(value ?? def.default)} onChange={e => { if (Number.isFinite(e.target.valueAsNumber)) onChange(e.target.valueAsNumber) }} /></label>
}

function LineCard({ result, onChange, onRemove, includeLabor }: { result: LineResult; onChange: (patch: Partial<BudgetLine>) => void; onRemove: () => void; includeLabor: boolean }) {
  const { line } = result, def = CONCEPTS[line.concept]
  return <article className="budget-line">
    <div className="budget-line-head"><strong>{result.name}</strong><button className="icon-button danger" aria-label={`Eliminar ${result.name}`} onClick={onRemove}><Trash2 size={16} /></button></div>
    {result.spec && <p className="muted">{result.spec}</p>}
    {line.note && <p className="budget-note">{line.note}</p>}
    {line.concept === 'libre' && <div className="field-grid">
      <label>Descripción<input value={line.customName ?? ''} maxLength={200} onChange={e => onChange({ customName: e.target.value })} /></label>
      <label>Unidad<input value={line.customUnit ?? ''} maxLength={20} onChange={e => onChange({ customUnit: e.target.value })} /></label>
      <label>Precio unitario (MXN)<input type="number" min={0} step="0.01" value={line.customUnitPrice ?? 0} className={(line.customUnitPrice ?? 0) > 0 ? '' : 'needs-value'} onChange={e => { if (Number.isFinite(e.target.valueAsNumber)) onChange({ customUnitPrice: Math.max(0, e.target.valueAsNumber) }) }} /></label>
    </div>}
    <div className="field-grid">
      <label>Cantidad ({result.unit})<input aria-label={`Cantidad de ${result.name}`} type="number" min={0} step="0.01" value={line.quantity} className={line.quantity > 0 ? '' : 'needs-value'} onChange={e => { if (Number.isFinite(e.target.valueAsNumber)) onChange({ quantity: Math.max(0, e.target.valueAsNumber) }) }} /></label>
      <div className="budget-line-cost"><span>{includeLabor ? 'Materiales + M.O.' : 'Materiales'}</span><b>{money(result.materialCost + result.directCost + (includeLabor ? result.laborCost : 0))}</b><small>{quantity(result.crewDays, 2)} jornadas · M.O. {money(result.laborCost)}</small></div>
    </div>
    {def && def.params.length > 0 && <details><summary>Especificación</summary><div className="field-grid budget-params">{def.params.map(p => <ParamField key={p.key} def={p} value={line.params[p.key]} onChange={v => onChange({ params: { ...line.params, [p.key]: v } })} />)}</div></details>}
    {result.materials.length > 0 && <details><summary>Materiales del concepto</summary><ul className="budget-materials">{result.materials.map(m => <li key={m.material}><span>{m.name}</span><span>{quantity(m.qty)} {m.unit}</span></li>)}</ul>{result.detail && <p className="muted">{result.detail}</p>}</details>}
  </article>
}

export default function BudgetPanel({ project, onChange }: { project: Project; onChange: (project: Project) => void }) {
  const budget = project.budget ?? emptyBudget()
  const result = useMemo(() => evaluateBudget(budget), [budget])
  const [text, setText] = useState(''), [notice, setNotice] = useState(''), [error, setError] = useState(''), [concept, setConcept] = useState('firme')
  const [images, setImages] = useState<BudgetImage[]>([]), [busy, setBusy] = useState('')
  const [insight, setInsight] = useState<{ questions: string[]; notes: string[] } | null>(null)
  // The AI answer arrives seconds later: append to the latest project so edits made meanwhile are kept.
  const latest = useRef(project)
  useEffect(() => { latest.current = project }, [project])
  const s = budget.settings
  useEffect(() => {
    let active = true
    void getSetting<BudgetImage[]>(imagesKey(project.id), []).then(v => { if (active) setImages(Array.isArray(v) ? v : []) }).catch(() => undefined)
    return () => { active = false }
  }, [project.id])

  const save = (next: Budget) => onChange({ ...project, budget: { ...next, updatedAt: new Date().toISOString() } })
  const setLines = (lines: BudgetLine[]) => save({ ...budget, lines })
  const updateLine = (id: string, patch: Partial<BudgetLine>) => setLines(budget.lines.map(l => (l.id === id ? { ...l, ...patch } : l)))
  const setSettings = (patch: Partial<Budget['settings']>) => save({ ...budget, settings: { ...s, ...patch } })
  const setPrice = (id: string, value: number) => save({ ...budget, prices: { ...budget.prices, [id]: value } })
  const saveImages = async (next: BudgetImage[]) => { setImages(next); await setSetting(imagesKey(project.id), next) }

  function quantify() {
    setError('')
    const existing = budget.lines.filter(l => l.origin === 'proyecto').length
    if (existing && !window.confirm(`Se reemplazarán ${existing} conceptos calculados antes desde el proyecto. Los conceptos agregados por texto o a mano se conservan.`)) return
    const takeoff = takeoffFromProject(project)
    if (!takeoff.lines.length) { setError(takeoff.notes.at(-1) ?? 'No hay elementos que cuantificar.'); return }
    const next = replaceProjectLines(budget, takeoff.lines)
    // First quantification with the default single crew: staff the job like a contractor would,
    // so the schedule is realistic. Later quantifications keep whatever the user chose.
    const crews = !existing && next.settings.crews === 1 ? suggestedCrews(evaluateBudget(next).crewDays) : next.settings.crews
    save({ ...next, settings: { ...next.settings, crews }, lines: sortLinesByStage(next.lines) })
    setNotice(`${takeoff.lines.length} conceptos calculados del modelo: ${quantity(takeoff.facts.groundArea, 1)} m² en planta baja, ${quantity(takeoff.facts.wallArea, 1)} m² de muros, ${takeoff.facts.castillos} castillos y ${takeoff.facts.interiorDoors + takeoff.facts.exteriorDoors} puertas.${crews !== next.settings.crews ? ` Plazo calculado con ${crews} cuadrillas en paralelo según el volumen de obra; ajústalo en «Mano de obra y plazo».` : ''} ${takeoff.notes.slice(1).join(' ')}`)
  }
  function appendLines(added: BudgetLine[]) {
    const current = latest.current, b = current.budget ?? emptyBudget()
    onChange({ ...current, budget: { ...b, lines: sortLinesByStage([...b.lines, ...added]), updatedAt: new Date().toISOString() } })
  }
  async function interpret() {
    const request = text.trim()
    if (!request || busy) return
    setError(''); setNotice(''); setInsight(null); setBusy('ai')
    try {
      const service = await import('./services')
      let ai: AiResult | null = null, fallback = ''
      try {
        const context = `\n\n(Contexto del proyecto abierto en TRAZA, solo como referencia: terreno de ${quantity(project.plot.width)} × ${quantity(project.plot.depth)} m.)`
        ai = linesFromAi((await service.interpretBudget(request + context)).budget)
      } catch (e) {
        const signedIn = await service.getSession().catch(() => null)
        fallback = signedIn ? `La IA no respondió (${e instanceof Error ? e.message : String(e)}).` : 'Inicia sesión en Tu cuenta (ícono de perfil) para que la IA interprete cualquier redacción.'
      }
      if (ai) {
        if (ai.questions.length || ai.notes.length) setInsight({ questions: ai.questions, notes: ai.notes })
        if (!ai.lines.length) { setError(`La IA no encontró trabajos de obra que presupuestar${ai.unrecognized.length ? `: ${ai.unrecognized.join('; ')}` : ''}. Responde sus preguntas en el texto y vuelve a intentarlo.`); return }
        appendLines(ai.lines)
        const parts = [`Interpretado con IA: ${ai.lines.length} ${ai.lines.length === 1 ? 'concepto' : 'conceptos'}${ai.spaces ? ` de ${ai.spaces} ${ai.spaces === 1 ? 'espacio' : 'espacios'}` : ''}${ai.items ? ` y ${ai.items} ${ai.items === 1 ? 'partida' : 'partidas'}` : ''}. Cantidades, materiales y jornadas calculados por el motor de TRAZA.`]
        if (ai.adjusted.length) parts.push(`Especificado: ${ai.adjusted.join('; ')}.`)
        if (ai.missing.length) parts.push(`Completa: ${ai.missing.join('; ')}.`)
        if (ai.unrecognized.length) parts.push(`Sin presupuestar: ${ai.unrecognized.join('; ')}.`)
        setNotice(parts.join(' '))
        setText('')
        return
      }
      // Without a session or connection the basic offline interpreter still answers.
      const parsed = parseBudgetText(request)
      if (!parsed.lines.length && !parsed.adjusted.length) { setError(`${fallback} El intérprete básico sin conexión no reconoció${parsed.unrecognized.length ? `: ${parsed.unrecognized.join('; ')}` : ' el texto'}. Escribe el concepto con su medida, o agrega un concepto del catálogo.`); return }
      appendLines(parsed.lines)
      const parts = [`${fallback} Se usó el intérprete básico sin conexión: ${parsed.lines.length} ${parsed.lines.length === 1 ? 'concepto agregado' : 'conceptos agregados'}.`]
      if (parsed.adjusted.length) parts.push(`Ajustados: ${parsed.adjusted.join('; ')}.`)
      if (parsed.missing.length) parts.push(`Revisa: ${parsed.missing.join('; ')}.`)
      if (parsed.unrecognized.length) parts.push(`No reconocido: ${parsed.unrecognized.join('; ')}.`)
      setNotice(parts.join(' '))
      setText('')
    } finally { setBusy('') }
  }
  async function addImages(files: FileList | null) {
    if (!files?.length) return
    setError(''); setBusy('images')
    try {
      const room = MAX_IMAGES - images.length
      if (room <= 0) throw new Error(`Máximo ${MAX_IMAGES} imágenes por presupuesto.`)
      const added: BudgetImage[] = []
      for (const file of [...files].slice(0, room)) added.push(await compressImage(file))
      await saveImages([...images, ...added])
      if (files.length > room) setNotice(`Se adjuntaron ${room}; el máximo es ${MAX_IMAGES} imágenes.`)
    } catch (e) { setError(e instanceof Error ? e.message : String(e)) } finally { setBusy('') }
  }
  async function exportAs(kind: 'pdf' | 'pdf-materiales' | 'csv' | 'png') {
    if (busy) return
    setError(''); setNotice(''); setBusy(kind)
    try {
      if (!budget.lines.length) throw new Error('Agrega conceptos antes de exportar el presupuesto.')
      const ex = await import('./budgetExport'), base = exportFilename(project) + '-presupuesto'
      if (kind === 'csv') downloadExport(ex.budgetCSV(project, budget), 'text/csv;charset=utf-8', base + '.csv')
      else {
        const all = await ex.budgetImages(project, budget, images)
        if (kind === 'png') downloadExport(await ex.budgetPNG(project, budget, all), 'image/png', base + '.png')
        else downloadExport(await ex.budgetPDF(project, budget, all, kind === 'pdf' ? 'completo' : 'materiales'), 'application/pdf', base + (kind === 'pdf' ? '' : '-materiales') + '.pdf')
      }
      setNotice('Archivo preparado con el presupuesto actual.')
    } catch (e) { setError(e instanceof Error ? e.message : String(e)) } finally { setBusy('') }
  }
  const overridden = Object.keys(budget.prices).length
  const exportButton = (kind: 'pdf' | 'pdf-materiales' | 'csv' | 'png', label: string, primary = false) => <button className={(primary ? 'button' : 'secondary') + ' full'} disabled={Boolean(busy)} onClick={() => void exportAs(kind)}>{primary && <Download size={18} />}{busy === kind ? 'Preparando archivo…' : label}</button>

  return <div className="inspector-body budget-panel">
    <h2>Presupuesto de obra</h2>
    <p className="muted">Cuantifica materiales, mano de obra y plazo desde tu proyecto o describiendo lo que necesitas. Precios de referencia en MXN ({PRICE_DATE}), editables con los de tu proveedor.</p>
    <div className="metric-grid budget-metrics">
      <div><strong>{money(result.materialsPurchase + result.freeCost)}</strong><span>materiales (lista de compra)</span></div>
      <div><strong>{money(result.laborCost)}</strong><span>mano de obra {s.includeLabor ? 'incluida' : 'aparte'} · {quantity(result.officialDays + result.helperDays, 0)} jornales</span></div>
      <div className="budget-total"><strong>{money(result.total)}</strong><span>total{s.includeLabor ? '' : ' sin mano de obra'}{s.indirectPct ? ` + ${quantity(s.indirectPct, 1)} % indirectos` : ''}{s.addVat ? ' + IVA' : ''}</span></div>
      <div><strong>{quantity(result.totalDays, 0)} días</strong><span>≈ {quantity(result.weeks, 1)} semanas con {s.crews} {s.crews === 1 ? 'cuadrilla' : 'cuadrillas'}</span></div>
    </div>
    <label className="budget-check"><input type="checkbox" checked={s.includeLabor} onChange={e => setSettings({ includeLabor: e.target.checked })} />Incluir el costo de mano de obra en el total</label>

    <button className="button full" onClick={quantify}><Calculator size={18} />Cuantificar mi proyecto</button>
    <p className="muted">Calcula cimentación, muros, castillos, losas, instalaciones, firmes, acabados, puertas y ventanas con la geometría actual.</p>

    <label>Describe lo que quieres presupuestar<textarea aria-label="Describe lo que quieres presupuestar" rows={4} value={text} placeholder={'Ej.: Quiero construir un cuarto de 4x4 con piso de porcelanato, pintado a 3 manos, y un firme de 10 cm con malla para el patio de 5x6'} onChange={e => setText(e.target.value)} /></label>
    <div className="budget-examples">{EXAMPLES.map(x => <button key={x} className="chip" onClick={() => setText(t => (t.trim() ? t.trim() + '\n' : '') + x)}>{x}</button>)}</div>
    <button className="secondary full" disabled={!text.trim() || Boolean(busy)} onClick={() => void interpret()}>{busy === 'ai' ? <Sparkles size={18} /> : <Plus size={18} />}{busy === 'ai' ? 'Interpretando con IA…' : 'Agregar al presupuesto'}</button>
    <p className="muted">La IA interpreta lo que escribas, como se lo dirías a un residente de obra; las cantidades, materiales, jornadas y plazos los calcula el motor de TRAZA con rendimientos verificables.</p>
    <div className="budget-add"><label>Agregar concepto del catálogo<select aria-label="Concepto del catálogo" value={concept} onChange={e => setConcept(e.target.value)}>{CONCEPT_ORDER.map(id => <option key={id} value={id}>{CONCEPTS[id].name} ({CONCEPTS[id].unit})</option>)}</select></label><button className="secondary small" onClick={() => { setLines(sortLinesByStage([...budget.lines, { ...newLine(concept, 0), ...(concept === 'libre' ? { customName: '', customUnit: 'pza', customUnitPrice: 0 } : {}) }])); setNotice(`${CONCEPTS[concept].name} agregado: indica la cantidad.`) }}><Plus size={16} />Agregar</button></div>

    {notice && <p role="status" className="notice">{notice}<button className="text-button" style={{ marginInlineStart: 8 }} onClick={() => setNotice('')}>Cerrar</button></p>}
    {insight && <div className="notice budget-insight">
      {insight.questions.length > 0 && <><strong>La IA pide confirmar</strong><ul>{insight.questions.map(q => <li key={q}>{q}</li>)}</ul></>}
      {insight.notes.length > 0 && <><strong>Supuestos de la IA</strong><ul>{insight.notes.map(n => <li key={n}>{n}</li>)}</ul></>}
    </div>}
    {error && <p role="alert" className="notice error-text">{error}</p>}

    {!budget.lines.length && <div className="notice"><strong>Sin conceptos todavía</strong><p>Cuantifica el proyecto o escribe, por ejemplo, «cuarto de 4x4 con piso de porcelanato y pintura a 3 manos».</p></div>}
    {result.stages.map(stage => <section key={stage.id} className="budget-stage">
      <div className="budget-stage-head"><h3>{stage.name}</h3><span>{money(stage.materialCost + (s.includeLabor ? stage.laborCost : 0))}</span></div>
      {stage.lines.map(l => <LineCard key={l.line.id} result={l} includeLabor={s.includeLabor} onChange={patch => updateLine(l.line.id, patch)} onRemove={() => setLines(budget.lines.filter(x => x.id !== l.line.id))} />)}
    </section>)}

    {result.explosion.length > 0 && <details className="budget-section"><summary>Lista de compra · {result.explosion.length} materiales · {money(result.materialsPurchase)}</summary>
      <p className="muted">Cantidades redondeadas a unidades de compra{result.rounding > 0.5 ? ` (redondeo: ${money(result.rounding)})` : ''}. Edita el precio con el de tu proveedor; «estimado» indica que no hay precio publicado.</p>
      {result.explosion.map(e => <div className="budget-material" key={e.material.id}>
        <div><strong>{e.material.name}</strong><span>{quantity(e.purchase)} {e.material.unit} · requerido {quantity(e.exact)} · {e.overridden ? 'tu precio' : e.material.basis}</span></div>
        <label>Precio por {e.material.unit}<input aria-label={`Precio de ${e.material.name}`} type="number" min={0} step="0.01" value={e.price} onChange={ev => { if (Number.isFinite(ev.target.valueAsNumber)) setPrice(e.material.id, Math.max(0, ev.target.valueAsNumber)) }} /></label>
        <b>{money(e.cost)}</b>
      </div>)}
      <div className="inline-actions">
        <button className="secondary small" onClick={() => void setSetting('budget-prices', budget.prices).then(() => setNotice('Precios guardados como tus precios en este dispositivo.')).catch(e => setError(String(e)))} disabled={!overridden}>Guardar como mis precios</button>
        <button className="secondary small" onClick={() => void getSetting<Record<string, number>>('budget-prices', {}).then(p => { const valid = Object.fromEntries(Object.entries(p ?? {}).filter(([k, v]) => MATERIALS[k] && Number.isFinite(v))); save({ ...budget, prices: { ...budget.prices, ...valid } }); setNotice(`${Object.keys(valid).length} precios propios aplicados.`) }).catch(e => setError(String(e)))}>Usar mis precios</button>
        <button className="text-button" disabled={!overridden} onClick={() => save({ ...budget, prices: {} })}>Restablecer referencia</button>
      </div>
    </details>}

    {result.explosion.length > 0 && <details className="budget-section"><summary>Pedir cotización a proveedores</summary><QuotePanel project={project} budget={budget} /></details>}

    <details className="budget-section"><summary>Mano de obra y plazo · {quantity(result.crewDays, 1)} jornadas de cuadrilla</summary>
      <div className="field-grid">
        <label>Oficial por jornada (MXN)<input type="number" min={0} step="10" value={s.wageOfficial} onChange={e => { if (Number.isFinite(e.target.valueAsNumber)) setSettings({ wageOfficial: Math.max(0, e.target.valueAsNumber) }) }} /></label>
        <label>Ayudante por jornada (MXN)<input type="number" min={0} step="10" value={s.wageHelper} onChange={e => { if (Number.isFinite(e.target.valueAsNumber)) setSettings({ wageHelper: Math.max(0, e.target.valueAsNumber) }) }} /></label>
        <label>Cuadrillas en paralelo<input type="number" min={1} max={50} step="1" value={s.crews} onChange={e => { if (Number.isFinite(e.target.valueAsNumber)) setSettings({ crews: Math.min(50, Math.max(1, Math.round(e.target.valueAsNumber))) }) }} /></label>
        <label>Días de trabajo por semana<input type="number" min={1} max={7} step="0.5" value={s.workdaysPerWeek} onChange={e => { if (Number.isFinite(e.target.valueAsNumber)) setSettings({ workdaysPerWeek: Math.min(7, Math.max(1, e.target.valueAsNumber)) }) }} /></label>
      </div>
      <p className="muted">Jornales: {quantity(result.officialDays, 1)} de oficial y {quantity(result.helperDays, 1)} de ayudante. Cada cuadrilla es un oficial con su ayudante; para este volumen se sugieren {suggestedCrews(result.crewDays)} {suggestedCrews(result.crewDays) === 1 ? 'cuadrilla' : 'cuadrillas'}. Salarios de referencia para Hermosillo; ajústalos a tu contrato.</p>
      {result.stages.map(st => <div className="room-row" key={st.id}>{st.name}<span>{quantity(st.workDays, 1)} días{st.waitDays ? ` + ${st.waitDays} de ${st.waitReason}` : ''}</span></div>)}
    </details>

    <details className="budget-section"><summary>Datos del documento</summary>
      <label>Cliente<input value={budget.client} maxLength={200} onChange={e => save({ ...budget, client: e.target.value })} /></label>
      <div className="field-grid">
        <label>Indirectos y utilidad (%)<input type="number" min={0} max={200} step="0.5" value={s.indirectPct} onChange={e => { if (Number.isFinite(e.target.valueAsNumber)) setSettings({ indirectPct: Math.min(200, Math.max(0, e.target.valueAsNumber)) }) }} /></label>
        <label className="budget-check"><input type="checkbox" checked={s.addVat} onChange={e => setSettings({ addVat: e.target.checked })} />Agregar IVA 16 %</label>
      </div>
      <p className="muted">Los precios de referencia son precios al público; normalmente ya incluyen IVA.</p>
      <label>Notas para el cliente<textarea rows={3} maxLength={4000} value={budget.notes} onChange={e => save({ ...budget, notes: e.target.value })} /></label>
    </details>

    <section className="budget-stage">
      <h3>Imágenes y renders</h3>
      <p className="muted">Se incluyen en el PDF y en la imagen. Usa capturas o renders de la vista 3D, o fotos del sitio. Se guardan solo en este dispositivo. Los videos del recorrido se descargan desde la vista 3D y no se insertan en el PDF.</p>
      <label className="budget-check"><input type="checkbox" checked={s.includePlan} onChange={e => setSettings({ includePlan: e.target.checked })} />Incluir la planta 2D del proyecto</label>
      {images.length > 0 && <div className="budget-images">{images.map(img => <figure key={img.id}><img src={img.dataUrl} alt={img.caption} /><input aria-label="Pie de imagen" value={img.caption} maxLength={160} onChange={e => void saveImages(images.map(x => (x.id === img.id ? { ...x, caption: e.target.value } : x)))} /><button className="icon-button danger" aria-label={`Quitar ${img.caption}`} onClick={() => void saveImages(images.filter(x => x.id !== img.id))}><Trash2 size={15} /></button></figure>)}</div>}
      <label className="secondary import-label"><ImagePlus size={18} />{busy === 'images' ? 'Procesando imágenes…' : 'Adjuntar imágenes o renders'}<input type="file" accept="image/jpeg,image/png,image/webp" multiple disabled={busy === 'images' || images.length >= MAX_IMAGES} onChange={e => { void addImages(e.target.files); e.target.value = '' }} /></label>
    </section>

    <section className="budget-stage">
      <h3>Exportar</h3>
      {exportButton('pdf', 'Descargar presupuesto PDF', true)}
      {exportButton('pdf-materiales', 'PDF solo de materiales')}
      {exportButton('png', 'Imagen para compartir (PNG)')}
      {exportButton('csv', 'Tabla para Excel (CSV)')}
    </section>
    <p className="muted">Presupuesto de anteproyecto con rendimientos y precios de referencia. No sustituye el cálculo estructural ni una cotización formal.</p>
  </div>
}
