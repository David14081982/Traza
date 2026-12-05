import { describe, expect, it } from 'vitest'
import { BUDGET_CONCEPTS, BUDGET_INSTRUCTIONS, BUDGET_SCHEMA, SPACE_FINISHES, prepareBudget } from '../server/budget-schema.mjs'
import { CONCEPTS, CONCEPT_ORDER, evaluateBudget, parseBudgetText } from './budget'
import { emptyBudget, parseBudget } from './budgetSchema'
import { linesFromAi, type AiBudget, type AiItem, type AiSpace } from './budgetAi'

const item = (concept: string, patch: Partial<AiItem> = {}): AiItem => ({ concept, quantity: null, length: null, width: null, height: null, count: null, params: [], source: concept, assumption: '', customName: null, customUnit: null, customUnitPrice: null, ...patch })
const space = (patch: Partial<AiSpace> = {}): AiSpace => ({ name: 'Cuarto', width: 4, depth: 4, height: null, count: 1, scope: 'obra_completa', doors: null, windows: null, finishes: [], source: 'cuarto de 4x4', ...patch })
const ai = (patch: Partial<AiBudget>): AiBudget => ({ items: [], spaces: [], questions: [], notes: [], unrecognized: [], ...patch })
const total = (lines: ReturnType<typeof linesFromAi>['lines'], concept: string) => lines.filter(l => l.concept === concept).reduce((t, l) => t + l.quantity, 0)

describe('catálogo compartido con el servidor', () => {
  it('el servidor ofrece a la IA exactamente los conceptos, parámetros y opciones del motor', () => {
    const engine = CONCEPT_ORDER.map(id => ({ id, name: CONCEPTS[id].name, unit: CONCEPTS[id].unit, params: CONCEPTS[id].params.map(p => ({ key: p.key, label: p.label, ...(p.options ? { options: p.options } : typeof p.default === 'boolean' ? { boolean: true } : { min: p.min, max: p.max }) })) }))
    expect(JSON.parse(JSON.stringify(BUDGET_CONCEPTS))).toEqual(engine)
    for (const id of SPACE_FINISHES) expect(CONCEPTS[id], id).toBeDefined()
    expect(BUDGET_INSTRUCTIONS).toContain('malla6610=Malla 6x6-10/10')
    expect(JSON.stringify(BUDGET_SCHEMA)).toContain('obra_completa')
  })
})

describe('validación de la respuesta de la IA en el servidor', () => {
  it('descarta parámetros fuera del catálogo y rechaza conceptos inventados', () => {
    const out = prepareBudget(ai({ items: [item('firme', { length: 4, width: 5, params: [{ key: 'espesor', value: '10' }, { key: 'refuerzo', value: 'varilla' }, { key: 'manos', value: '3' }] })] }))
    expect(out.items[0].params).toEqual([{ key: 'espesor', value: '10' }])
    expect(out.notes.length).toBe(2)
    expect(() => prepareBudget(ai({ items: [item('demolicion')] }))).toThrow(/catálogo/)
    expect(() => prepareBudget({ items: 'x', spaces: [] })).toThrow()
  })
  it('un espacio con medidas imposibles no se presupuesta', () => {
    const out = prepareBudget(ai({ spaces: [space({ width: 400 })] }))
    expect(out.spaces).toHaveLength(0)
    expect(out.unrecognized[0]).toContain('entre 1 y 60 m')
  })
  it('los precios solo se aceptan en conceptos libres', () => {
    const out = prepareBudget(ai({ items: [item('firme', { quantity: 20, customUnitPrice: 999, customName: 'x' }), item('libre', { count: 2, customName: 'Minisplit 1 ton', customUnit: 'pza', customUnitPrice: null })] }))
    expect(out.items[0]).toMatchObject({ customName: null, customUnitPrice: null })
    expect(out.items[1]).toMatchObject({ customName: 'Minisplit 1 ton', customUnitPrice: null })
  })
})

describe('partidas desde la interpretación de la IA', () => {
  it('cuarto de 4x4 en obra completa equivale al cuantificador del motor', () => {
    const fromAi = linesFromAi(ai({ spaces: [space()] })).lines
    const fromText = parseBudgetText('cuarto de 4x4').lines
    for (const concept of ['firme', 'muro', 'castillo', 'losaVigueta', 'pintura', 'aplanado', 'piso']) expect(total(fromAi, concept), concept).toBeCloseTo(total(fromText, concept), 3)
  })

  it('acabados del espacio ajustan sus partidas en lugar de duplicarlas', () => {
    const { lines, adjusted } = linesFromAi(ai({ spaces: [space({ finishes: [
      { concept: 'piso', params: [{ key: 'tipo', value: 'porcelanato' }, { key: 'formato', value: '60x60' }], includeCeiling: false, wallHeight: null },
      { concept: 'pintura', params: [{ key: 'manos', value: '3' }], includeCeiling: false, wallHeight: null },
      { concept: 'losaMaciza', params: [{ key: 'espesor', value: '12' }], includeCeiling: false, wallHeight: null },
      { concept: 'muro', params: [{ key: 'pieza', value: 'block12' }], includeCeiling: false, wallHeight: null },
    ] })] }))
    expect(lines.filter(l => l.concept === 'piso')).toHaveLength(1)
    expect(lines.find(l => l.concept === 'piso')!.params).toMatchObject({ tipo: 'porcelanato', formato: '60x60' })
    expect(lines.filter(l => l.concept === 'pintura').every(l => l.params.manos === 3)).toBe(true)
    expect(lines.some(l => l.concept === 'losaVigueta')).toBe(false)
    expect(lines.find(l => l.concept === 'losaMaciza')!.params.espesor).toBe(12)
    expect(lines.filter(l => l.concept === 'muro').every(l => l.params.pieza === 'block12')).toBe(true)
    expect(adjusted).toHaveLength(4)
  })

  it('solo acabados mide el espacio: pintura interior con plafón y azulejo a una altura', () => {
    const { lines } = linesFromAi(ai({ spaces: [space({ scope: 'solo_acabados', finishes: [
      { concept: 'pintura', params: [{ key: 'manos', value: '2' }], includeCeiling: true, wallHeight: null },
      { concept: 'azulejo', params: [], includeCeiling: false, wallHeight: 1.8 },
      { concept: 'piso', params: [], includeCeiling: false, wallHeight: null },
    ] })] }))
    expect(lines).toHaveLength(3)
    // 16 m × 2.6 m − door 0.9 × 2.1 − window 1.2 × 1.0 + ceiling 16 m².
    expect(lines[0].quantity).toBeCloseTo(16 * 2.6 - 0.9 * 2.1 - 1.2 + 16, 3)
    // Up to 1.80 m: the door cut is 0.9 × 1.8 and the window (sill 1.10 m) is cut 0.70 m.
    expect(lines[1].quantity).toBeCloseTo(16 * 1.8 - 0.9 * 1.8 - 1.2 * 0.7, 3)
    expect(lines[2].quantity).toBeCloseTo(16, 3)
  })

  it('varios espacios iguales multiplican sus cantidades', () => {
    const one = linesFromAi(ai({ spaces: [space()] })).lines, three = linesFromAi(ai({ spaces: [space({ count: 3 })] })).lines
    expect(total(three, 'firme')).toBeCloseTo(total(one, 'firme') * 3, 3)
  })

  it('partidas sueltas: el motor multiplica las medidas, no la IA', () => {
    const { lines, missing } = linesFromAi(ai({ items: [
      item('firme', { length: 4, width: 5, quantity: 99, params: [{ key: 'espesor', value: '10' }, { key: 'refuerzo', value: 'malla6610' }] }),
      item('muro', { length: 6, height: 2.5 }),
      item('ventana', { width: 1.2, height: 1, count: 2 }),
      item('castillo', { count: 4, height: 2.6 }),
      item('pintura', { quantity: 80, params: [{ key: 'manos', value: '3' }] }),
      item('mueble', { count: 2, params: [{ key: 'tipo', value: 'wc' }] }),
      item('libre', { count: 1, customName: 'Minisplit inverter 1 ton', customUnit: 'pza' }),
      item('zoclo'),
    ] }))
    const by = (c: string) => lines.find(l => l.concept === c)!
    expect(by('firme')).toMatchObject({ quantity: 20, params: { espesor: 10, refuerzo: 'malla6610' } })
    expect(by('muro').quantity).toBe(15)
    expect(by('ventana').quantity).toBeCloseTo(2.4, 6)
    expect(by('castillo').quantity).toBeCloseTo(10.4, 6)
    expect(by('pintura')).toMatchObject({ quantity: 80, params: { manos: 3 } })
    expect(by('salidaHidro')).toMatchObject({ quantity: 2, params: { tipo: 'wc' } })
    expect(by('libre')).toMatchObject({ customName: 'Minisplit inverter 1 ton', customUnit: 'pza', customUnitPrice: 0, quantity: 1 })
    expect(missing.some(m => m.includes('Minisplit') && m.includes('precio'))).toBe(true)
    expect(missing.some(m => m.includes('Zoclo'))).toBe(true)
  })

  it('el resultado se guarda y valida con el proyecto aunque el texto sea largo', () => {
    const { lines } = linesFromAi(ai({ spaces: [space({ source: 'x'.repeat(600) })], items: [item('firme', { length: 4, width: 5, source: 'y'.repeat(600), assumption: 'z'.repeat(600) })] }))
    const budget = parseBudget(JSON.parse(JSON.stringify({ ...emptyBudget(), lines })))
    expect(budget.lines).toHaveLength(lines.length)
    expect(Number.isFinite(evaluateBudget(budget).total)).toBe(true)
  })
})
