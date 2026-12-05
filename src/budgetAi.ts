// Turns the AI interpretation of a budget request (server/budget-schema.mjs) into budget lines.
// The model only decides concepts, measurements and specifications; every quantity is computed here
// and every material, labor day and price by the deterministic engine in budget.ts.
import { CONCEPTS, SPACE_DOOR, newLine, quantity as fmt, spaceProject, spaceWindowWidth, takeoffFromProject } from './budget'
import type { BudgetLine, BudgetParam } from './budgetSchema'

export interface AiParam { key: string; value: string }
export interface AiItem {
  concept: string; quantity: number | null; length: number | null; width: number | null; height: number | null; count: number | null
  params: AiParam[]; source: string; assumption: string; customName: string | null; customUnit: string | null; customUnitPrice: number | null
}
export interface AiFinish { concept: string; params: AiParam[]; includeCeiling: boolean; wallHeight: number | null }
export interface AiSpace {
  name: string; width: number; depth: number; height: number | null; count: number; scope: 'obra_completa' | 'solo_acabados'
  doors: number | null; windows: number | null; finishes: AiFinish[]; source: string
}
export interface AiBudget { items: AiItem[]; spaces: AiSpace[]; questions: string[]; notes: string[]; unrecognized: string[] }
export interface AiResult { lines: BudgetLine[]; adjusted: string[]; missing: string[]; questions: string[]; notes: string[]; unrecognized: string[]; spaces: number; items: number }

const DEFAULT_HEIGHT = 2.6
const WALL_FINISHES = new Set(['pintura', 'aplanado', 'tablaroca', 'azulejo', 'muro'])
const CEILING_FINISHES = new Set(['pintura', 'aplanado', 'tablaroca'])
const FLOOR_FINISHES = new Set(['piso', 'firme', 'losaMaciza', 'losaVigueta', 'impermeabilizacion'])
const SLABS = ['losaMaciza', 'losaVigueta']

/** Converts and re-validates AI parameters against the engine's definitions; unknown values are dropped. */
export function paramsFromAi(concept: string, list: AiParam[], notes: string[] = []): Record<string, BudgetParam> {
  const def = CONCEPTS[concept], out: Record<string, BudgetParam> = {}
  if (!def) return out
  for (const { key, value } of list) {
    const p = def.params.find(x => x.key === key), v = value.trim().toLowerCase()
    if (!p) { notes.push(`Se ignoró «${key}» en ${def.name}.`); continue }
    if (p.options) { if (p.options.some(([o]) => o === v)) out[key] = v; else notes.push(`Se ignoró «${key} = ${value}» en ${def.name}.`); continue }
    if (typeof p.default === 'boolean') { if (v === 'true' || v === 'false') out[key] = v === 'true'; continue }
    const n = Number(v)
    if (Number.isFinite(n) && n >= (p.min ?? -Infinity) && n <= (p.max ?? Infinity)) out[key] = n
    else notes.push(`Se ignoró «${key} = ${value}» en ${def.name}: fuera de rango.`)
  }
  return out
}

const positive = (v: number | null) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : null)

/** Quantity of a loose item in its concept unit, computed from the measurements when they are given. */
export function itemQuantity(item: AiItem): { quantity: number; how: string } {
  const def = CONCEPTS[item.concept], unit = def?.unit
  const L = positive(item.length), W = positive(item.width), H = positive(item.height), count = positive(item.count)
  const n = count ?? 1, times = count && count !== 1 ? `${fmt(count)} × ` : ''
  const dims = [L, W, H].filter((v): v is number => v !== null)
  let computed: { quantity: number; how: string } | null = null
  if (unit === 'm²' && dims.length >= 2) computed = { quantity: dims[0] * dims[1] * n, how: `${times}${fmt(dims[0])} × ${fmt(dims[1])} m` }
  else if (unit === 'm³' && dims.length === 3) computed = { quantity: dims[0] * dims[1] * dims[2] * n, how: `${times}${fmt(dims[0])} × ${fmt(dims[1])} × ${fmt(dims[2])} m` }
  else if (unit === 'ml' && L) computed = { quantity: L * n, how: `${times}${fmt(L)} m` }
  else if (unit === 'ml' && item.concept === 'castillo' && H && count) computed = { quantity: H * count, how: `${fmt(count)} castillos de ${fmt(H)} m` }
  else if (unit && !['m²', 'm³', 'ml'].includes(unit) && count) computed = { quantity: count, how: '' }
  if (computed) return computed
  const q = positive(item.quantity)
  return q ? { quantity: q, how: '' } : { quantity: 0, how: '' }
}

interface Geometry { w: number; d: number; height: number; doors: number; windows: number; windowWidths: number[]; sill: number }
function geometry(space: AiSpace): Geometry {
  const height = space.height ?? DEFAULT_HEIGHT, doors = Math.min(2, space.doors ?? 1), windows = Math.min(2, space.windows ?? 1)
  return { w: space.width, d: space.depth, height, doors, windows, windowWidths: [space.width, space.depth].slice(0, windows).map(spaceWindowWidth), sill: Math.min(1.1, height - 1.2) }
}
/** Interior face of the walls up to `h`, without door and window openings. */
function wallFace(g: Geometry, h: number) {
  const doors = g.doors * SPACE_DOOR.width * Math.min(SPACE_DOOR.height, h)
  const windows = g.windowWidths.reduce((t, ww) => t + ww * Math.max(0, Math.min(1, h - g.sill)), 0)
  return Math.max(0, 2 * (g.w + g.d) * h - doors - windows)
}
/** Quantity of a finish requested on a measured space, measured from its geometry. */
export function finishQuantity(f: AiFinish, g: Geometry): { quantity: number; how: string } {
  if (WALL_FINISHES.has(f.concept)) {
    const h = Math.min(g.height, f.wallHeight ?? g.height), ceiling = f.includeCeiling && CEILING_FINISHES.has(f.concept)
    return { quantity: wallFace(g, h) + (ceiling ? g.w * g.d : 0), how: `cara interior de muros${h < g.height ? ` hasta ${fmt(h)} m` : ''} sin puertas ni ventanas${ceiling ? ' + plafón' : ''}` }
  }
  if (FLOOR_FINISHES.has(f.concept)) return { quantity: g.w * g.d, how: 'superficie del espacio' }
  if (f.concept === 'zoclo') return { quantity: Math.max(0, 2 * (g.w + g.d) - g.doors * SPACE_DOOR.width), how: 'perímetro sin puertas' }
  if (f.concept === 'puerta') return { quantity: g.doors, how: '' }
  if (f.concept === 'ventana') return { quantity: g.windowWidths.reduce((t, ww) => t + ww, 0), how: `${g.windows} ${g.windows === 1 ? 'ventana' : 'ventanas'} de 1.00 m de alto` }
  return { quantity: 0, how: '' }
}

/** Builds budget lines from the AI interpretation; nothing here calls the network. */
export function linesFromAi(ai: AiBudget): AiResult {
  const lines: BudgetLine[] = [], adjusted: string[] = [], missing: string[] = [], notes = [...ai.notes]
  const tagged = (source: string, ...parts: string[]) => ['IA', source, ...parts].filter(Boolean).join(' · ')

  for (const space of ai.spaces) {
    const g = geometry(space), count = Math.max(1, Math.round(space.count))
    const label = `${count > 1 ? `${count} × ` : ''}${space.name} de ${fmt(g.w)} × ${fmt(g.d)} m, altura ${fmt(g.height)} m`
    if ((space.doors ?? 0) > 2 || (space.windows ?? 0) > 2) notes.push(`${space.name}: se consideran como máximo 2 puertas y 2 ventanas; ajusta las partidas si hay más.`)
    let own: BudgetLine[]
    if (space.scope === 'obra_completa') {
      own = takeoffFromProject(spaceProject({ name: space.name, width: g.w, depth: g.d, height: g.height, doors: g.doors, windows: g.windows, description: space.source }), label).lines
        .map(l => ({ ...l, origin: 'texto' as const, note: tagged('', l.note ?? '') }))
      for (const f of space.finishes) {
        const params = paramsFromAi(f.concept, f.params, notes), name = CONCEPTS[f.concept].name
        // "losa maciza" on a space whose takeoff proposes vigueta y bovedilla (or the reverse) swaps the system.
        if (SLABS.includes(f.concept)) for (const l of own) if (SLABS.includes(l.concept) && l.concept !== f.concept) { l.concept = f.concept; l.params = {} }
        const same = own.filter(l => l.concept === f.concept && !(f.concept === 'aplanado' && 'material' in params && /plafon/.test(l.note ?? '')))
        if (same.length && f.wallHeight === null) {
          for (const l of same) l.params = { ...l.params, ...params }
          adjusted.push(`${name} de ${space.name.toLowerCase()}`)
        } else {
          const { quantity, how } = finishQuantity(f, g)
          own = own.filter(l => !same.includes(l))
          if (quantity > 0) own.push(newLine(f.concept, quantity, params, 'texto', tagged(space.source, label, how)))
        }
      }
    } else {
      own = space.finishes.map(f => {
        const { quantity, how } = finishQuantity(f, g)
        if (quantity <= 0) missing.push(`${CONCEPTS[f.concept].name} en ${space.name.toLowerCase()}: indica la cantidad`)
        return newLine(f.concept, quantity, paramsFromAi(f.concept, f.params, notes), 'texto', tagged(space.source, label, how))
      })
    }
    if (count > 1) for (const l of own) l.quantity = Number(Math.min(1e7, l.quantity * count).toFixed(3))
    lines.push(...own)
  }

  for (const item of ai.items) {
    const def = CONCEPTS[item.concept]
    if (!def) continue
    const { quantity, how } = itemQuantity(item)
    const params = paramsFromAi(item.concept, item.params, notes)
    const line = newLine(item.concept, quantity, params, 'texto', tagged(item.source, how, item.assumption))
    if (item.concept === 'libre') {
      line.customName = (item.customName || item.source || 'Concepto libre').slice(0, 200)
      line.customUnit = (item.customUnit || 'pza').slice(0, 20)
      line.customUnitPrice = positive(item.customUnitPrice) ?? 0
      if (!line.customUnitPrice) missing.push(`${line.customName}: indica el precio unitario`)
    }
    if (quantity <= 0) missing.push(`${item.concept === 'libre' ? line.customName : def.name}: indica la cantidad en ${item.concept === 'libre' ? line.customUnit : def.unit}`)
    lines.push(line)
    // Every sanitary fixture needs its supply and drain outlet.
    if (item.concept === 'mueble' && quantity > 0) lines.push(newLine('salidaHidro', quantity, { tipo: params.tipo === 'wc' ? 'wc' : 'otro' }, 'texto', tagged(item.source, 'salida para el mueble')))
  }
  return { lines, adjusted, missing, questions: ai.questions, notes, unrecognized: ai.unrecognized, spaces: ai.spaces.length, items: ai.items.length }
}
