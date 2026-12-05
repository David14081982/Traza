/**
 * Persisted budget data. Kept free of engine imports so `parseProject` can validate it
 * without loading the catalog or the quantity engine (those load with the budget panel).
 */
export type BudgetParam = string | number | boolean
export type BudgetOrigin = 'proyecto' | 'texto' | 'manual'

export interface BudgetLine {
  id: string
  concept: string
  quantity: number
  params: Record<string, BudgetParam>
  origin: BudgetOrigin
  /** Where the quantity comes from, e.g. "Muros de planta baja". */
  note?: string
  /** Free concept only. */
  customName?: string
  customUnit?: string
  customUnitPrice?: number
}

export interface BudgetSettings {
  includeLabor: boolean
  /** Crews working in parallel; divides the schedule, not the labor cost. */
  crews: number
  workdaysPerWeek: number
  wageOfficial: number
  wageHelper: number
  /** Indirect costs and profit over the direct cost, in percent. */
  indirectPct: number
  /** Adds 16 % VAT to the total when the captured prices do not include it. */
  addVat: boolean
  includePlan: boolean
}

export interface Budget {
  version: 1
  client: string
  notes: string
  lines: BudgetLine[]
  /** User price overrides by material id, MXN per purchase unit. */
  prices: Record<string, number>
  settings: BudgetSettings
  updatedAt: string
}

export const DEFAULT_BUDGET_SETTINGS: BudgetSettings = {
  includeLabor: false,
  crews: 1,
  workdaysPerWeek: 5.5,
  wageOfficial: 650,
  wageHelper: 420,
  indirectPct: 0,
  addVat: false,
  includePlan: true,
}

export function emptyBudget(): Budget {
  return { version: 1, client: '', notes: '', lines: [], prices: {}, settings: { ...DEFAULT_BUDGET_SETTINGS }, updatedAt: new Date().toISOString() }
}

const fail = (message: string): never => { throw new Error('Presupuesto inválido: ' + message) }
const text = (v: unknown, max: number, what: string): string => (typeof v === 'string' && v.length <= max ? v : fail(what))
const finite = (v: unknown, min: number, max: number, what: string): number => (typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max ? v : fail(what))
const record = (v: unknown, what: string): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, unknown> : fail(what))

export function parseBudget(value: unknown): Budget {
  const raw = record(value, 'estructura')
  if (raw.version !== 1) fail('versión')
  if (!Array.isArray(raw.lines) || raw.lines.length > 400) fail('lista de conceptos')
  const lines = (raw.lines as unknown[]).map((item): BudgetLine => {
    const l = record(item, 'concepto')
    const params: Record<string, BudgetParam> = {}
    const rawParams = record(l.params ?? {}, 'parámetros')
    if (Object.keys(rawParams).length > 30) fail('demasiados parámetros')
    for (const [key, v] of Object.entries(rawParams)) {
      if (key.length > 40) fail('parámetro')
      if (typeof v === 'string') params[key] = text(v, 120, 'parámetro')
      else if (typeof v === 'boolean') params[key] = v
      else params[key] = finite(v, -1e7, 1e7, 'parámetro')
    }
    const origin = l.origin === 'proyecto' || l.origin === 'texto' || l.origin === 'manual' ? l.origin : fail('origen')
    const line: BudgetLine = { id: text(l.id, 80, 'identificador'), concept: text(l.concept, 40, 'concepto'), quantity: finite(l.quantity, 0, 1e7, 'cantidad'), params, origin }
    if (!line.id.trim()) fail('identificador vacío')
    if (l.note !== undefined) line.note = text(l.note, 300, 'nota')
    if (l.customName !== undefined) line.customName = text(l.customName, 200, 'nombre')
    if (l.customUnit !== undefined) line.customUnit = text(l.customUnit, 20, 'unidad')
    if (l.customUnitPrice !== undefined) line.customUnitPrice = finite(l.customUnitPrice, 0, 1e8, 'precio')
    return line
  })
  if (new Set(lines.map(l => l.id)).size !== lines.length) fail('conceptos duplicados')
  const prices: Record<string, number> = {}
  const rawPrices = record(raw.prices ?? {}, 'precios')
  if (Object.keys(rawPrices).length > 300) fail('demasiados precios')
  for (const [key, v] of Object.entries(rawPrices)) {
    if (key.length > 40) fail('material')
    prices[key] = finite(v, 0, 1e8, 'precio')
  }
  const s = record(raw.settings ?? {}, 'ajustes'), d = DEFAULT_BUDGET_SETTINGS
  const bool = (v: unknown, fallback: boolean) => (typeof v === 'boolean' ? v : v === undefined ? fallback : fail('ajuste'))
  const num = (v: unknown, fallback: number, min: number, max: number) => (v === undefined ? fallback : finite(v, min, max, 'ajuste'))
  const settings: BudgetSettings = {
    includeLabor: bool(s.includeLabor, d.includeLabor),
    crews: num(s.crews, d.crews, 1, 50),
    workdaysPerWeek: num(s.workdaysPerWeek, d.workdaysPerWeek, 1, 7),
    wageOfficial: num(s.wageOfficial, d.wageOfficial, 0, 100000),
    wageHelper: num(s.wageHelper, d.wageHelper, 0, 100000),
    indirectPct: num(s.indirectPct, d.indirectPct, 0, 200),
    addVat: bool(s.addVat, d.addVat),
    includePlan: bool(s.includePlan, d.includePlan),
  }
  return {
    version: 1,
    client: text(raw.client ?? '', 200, 'cliente'),
    notes: text(raw.notes ?? '', 4000, 'notas'),
    lines,
    prices,
    settings,
    updatedAt: text(raw.updatedAt ?? new Date(0).toISOString(), 40, 'fecha'),
  }
}
