import { describe, expect, it } from 'vitest'
import { createProject, parseProject } from './engine'
import { emptyBudget, parseBudget } from './budgetSchema'
import { CONCEPTS, MATERIALS, evaluateBudget, evaluateLine, measureWalls, newLine, parseBudgetText, replaceProjectLines, suggestedCrews, takeoffFromProject } from './budget'

const budgetWith = (...lines: ReturnType<typeof newLine>[]) => ({ ...emptyBudget(), lines })
const need = (budget: ReturnType<typeof budgetWith>, material: string) => evaluateBudget(budget).explosion.find(r => r.material.id === material)

describe('conceptos de obra', () => {
  it('firme de 10 cm con malla: concreto, malla y jornadas', () => {
    const budget = budgetWith(newLine('firme', 20, { espesor: 10, refuerzo: 'malla6610' }))
    const line = evaluateLine(budget, budget.lines[0])
    expect(line.materials.find(m => m.material === 'cemento')!.qty).toBeCloseTo(20 * 0.1 * 1.05 * 7, 6)
    expect(line.materials.find(m => m.material === 'malla6610')!.qty).toBeCloseTo(22, 6)
    expect(line.crewDays).toBeCloseTo(20 / 18, 6)
    expect(need(budget, 'cemento')!.purchase).toBe(15)
    expect(need(budget, 'arena')!.purchase).toBe(1.5)
    expect(line.spec).toContain('malla electrosoldada 6x6-10/10')
  })

  it('pintura por número de manos y sellador', () => {
    const two = budgetWith(newLine('pintura', 80, { manos: 2 })), three = budgetWith(newLine('pintura', 80, { manos: 3 }))
    const a = evaluateLine(two, two.lines[0]), b = evaluateLine(three, three.lines[0])
    expect(a.materials.find(m => m.material === 'pinturaStd')!.qty).toBeCloseTo(80 * 2 / 9, 6)
    expect(b.materials.find(m => m.material === 'pinturaStd')!.qty).toBeCloseTo(80 * 3 / 9, 6)
    expect(a.crewDays).toBeCloseTo(80 * 2 / 50 + 0.8, 6)
    expect(a.spec).toContain('2 manos')
    // 17.8 L are bought in 4 L gallons.
    expect(need(two, 'pinturaStd')!.purchase).toBe(20)
    const noPrimer = budgetWith(newLine('pintura', 80, { sellador: false }))
    expect(evaluateLine(noPrimer, noPrimer.lines[0]).materials.some(m => m.material === 'sellador')).toBe(false)
  })

  it('piezas de muro por m² y mortero', () => {
    const budget = budgetWith(newLine('muro', 10, { pieza: 'block15', mortero: '1:4' }))
    const line = evaluateLine(budget, budget.lines[0])
    expect(line.materials.find(m => m.material === 'block15')!.qty).toBeCloseTo(10 * 12.5 * 1.03, 6)
    expect(line.materials.find(m => m.material === 'cemento')!.qty).toBeCloseTo(10 * 0.012 * 7, 6)
  })

  it('todos los conceptos producen cantidades finitas con sus valores por defecto', () => {
    for (const concept of Object.keys(CONCEPTS)) {
      const budget = budgetWith(newLine(concept, 10))
      const line = evaluateLine(budget, budget.lines[0])
      expect(Number.isFinite(line.materialCost + line.laborCost + line.crewDays), concept).toBe(true)
      for (const m of line.materials) expect(MATERIALS[m.material], `${concept}:${m.material}`).toBeDefined()
    }
  })

  it('el total incluye mano de obra solo cuando se pide, y aplica indirectos e IVA', () => {
    const base = budgetWith(newLine('muro', 30), newLine('pintura', 60))
    const materialsOnly = evaluateBudget(base)
    expect(materialsOnly.total).toBeCloseTo(materialsOnly.materialsPurchase, 6)
    expect(materialsOnly.laborCost).toBeGreaterThan(0)
    const full = evaluateBudget({ ...base, settings: { ...base.settings, includeLabor: true, indirectPct: 10, addVat: true } })
    expect(full.total).toBeCloseTo((full.materialsPurchase + full.laborCost) * 1.1 * 1.16, 6)
    expect(full.rounding).toBeGreaterThanOrEqual(0)
  })

  it('el plazo se reduce con más cuadrillas y suma tiempos de curado', () => {
    const base = budgetWith(newLine('losaMaciza', 40), newLine('muro', 60))
    const one = evaluateBudget(base), two = evaluateBudget({ ...base, settings: { ...base.settings, crews: 2 } })
    expect(two.workDays).toBeLessThan(one.workDays)
    expect(one.waitDays).toBe(7)
  })

  it('sugiere cuadrillas según el volumen de obra', () => {
    expect(suggestedCrews(39)).toBe(1)
    expect(suggestedCrews(420)).toBe(5)
    expect(suggestedCrews(5000)).toBe(8)
  })

  it('los precios editados por el usuario sustituyen la referencia', () => {
    const budget = { ...budgetWith(newLine('firme', 20)), prices: { cemento: 300 } }
    expect(need(budget, 'cemento')!.price).toBe(300)
    expect(need(budget, 'cemento')!.overridden).toBe(true)
  })

  it('concepto libre con precio unitario propio', () => {
    const line = { ...newLine('libre', 3), customName: 'Flete', customUnit: 'viaje', customUnitPrice: 850 }
    const result = evaluateBudget(budgetWith(line))
    expect(result.freeCost).toBe(2550)
    expect(result.total).toBe(2550)
  })
})

describe('interpretación de texto', () => {
  it('firme de 10 cms con malla electrosoldada de 4x5', () => {
    const { lines, unrecognized } = parseBudgetText('Firme de 10cms con malla electrosoldada de 4x5')
    expect(unrecognized).toEqual([])
    expect(lines).toHaveLength(1)
    expect(lines[0]).toMatchObject({ concept: 'firme', quantity: 20, params: { espesor: 10, refuerzo: 'malla6610' } })
  })

  it('cuarto de 4x4: obra completa desde un modelo temporal', () => {
    const { lines } = parseBudgetText('un cuarto de 4x4')
    const concepts = new Set(lines.map(l => l.concept))
    for (const c of ['trazo', 'excavacion', 'zapata', 'cadena', 'castillo', 'muro', 'losaVigueta', 'firme', 'aplanado', 'pintura', 'piso', 'impermeabilizacion', 'puerta', 'ventana']) expect(concepts.has(c), c).toBe(true)
    expect(lines.find(l => l.concept === 'firme')!.quantity).toBeCloseTo(16, 3)
    expect(lines.find(l => l.concept === 'piso')!.quantity).toBeCloseTo(16, 3)
    const walls = lines.filter(l => l.concept === 'muro').reduce((t, l) => t + l.quantity, 0)
    expect(walls).toBeCloseTo(16 * 2.6 - 0.9 * 2.1 - 1.2 * 1 + 16 * 0.4, 1)
    expect(lines.every(l => l.origin === 'texto')).toBe(true)
  })

  it('cuarto con acabados indicados ajusta las partidas en lugar de duplicarlas', () => {
    const { lines, adjusted } = parseBudgetText('cuarto de 4x4 con piso de porcelanato y pintura a 3 manos')
    expect(lines.filter(l => l.concept === 'piso')).toHaveLength(1)
    expect(lines.find(l => l.concept === 'piso')!.params).toMatchObject({ tipo: 'porcelanato', formato: '60x60' })
    expect(lines.filter(l => l.concept === 'pintura').every(l => l.params.manos === 3)).toBe(true)
    expect(adjusted).toHaveLength(2)
  })

  it('pintura, vitropiso, muros, ventanas, castillos y muebles', () => {
    const { lines, unrecognized, missing } = parseBudgetText([
      'pintura vinílica premium a 2 manos 80 m2',
      'vitropiso 33x33 20 m²',
      'muro de block de 15 de 6 m de largo, altura 2.5',
      '2 ventanas de 1.2x1',
      'castillos 15x15 de 10 ml',
      'wc, lavabo y regadera',
    ].join('\n'))
    expect(unrecognized).toEqual([])
    expect(missing).toEqual([])
    expect(lines.find(l => l.concept === 'pintura')).toMatchObject({ quantity: 80, params: { manos: 2, calidad: 'pre' } })
    expect(lines.find(l => l.concept === 'piso')).toMatchObject({ quantity: 20, params: { tipo: 'vitropiso', formato: '33x33' } })
    expect(lines.find(l => l.concept === 'muro')).toMatchObject({ quantity: 15, params: { pieza: 'block15' } })
    expect(lines.find(l => l.concept === 'ventana')!.quantity).toBeCloseTo(2.4, 6)
    expect(lines.find(l => l.concept === 'castillo')).toMatchObject({ quantity: 10, params: { ancho: 0.15, peralte: 0.15 } })
    expect(lines.filter(l => l.concept === 'mueble').map(l => l.params.tipo)).toEqual(['wc', 'lavabo', 'regadera'])
    expect(lines.filter(l => l.concept === 'salidaHidro')).toHaveLength(3)
  })

  it('una superficie grande no se confunde con una sección', () => {
    expect(parseBudgetText('firme de 10x15 m')).toMatchObject({ lines: [{ concept: 'firme', quantity: 150 }] })
    expect(parseBudgetText('losa de 12 cm de 4x5')).toMatchObject({ lines: [{ concept: 'losaMaciza', quantity: 20, params: { espesor: 12 } }] })
  })

  it('pintura del cuarto mide muros, no piso', () => {
    const { lines } = parseBudgetText('pintar cuarto de 4x4 a 2 manos con techo')
    expect(lines).toHaveLength(1)
    expect(lines[0].quantity).toBeCloseTo(16 * 2.6 - 0.9 * 2.1 - 1.2 + 16, 3)
  })

  it('reporta lo que no entiende y las cantidades faltantes', () => {
    const result = parseBudgetText('algo sin relación\npintura a 2 manos')
    expect(result.unrecognized).toEqual(['algo sin relacion'])
    expect(result.missing[0]).toContain('Pintura')
    expect(result.lines[0].quantity).toBe(0)
  })
})

describe('cuantificación desde el proyecto', () => {
  const project = createProject({ name: 'Deptos', category: 'Departamentos para rentar', width: 14, depth: 18, description: 'Quiero departamentos de 4 × 7 metros, con baño, cocina, ventilación y acceso común.' })

  it('mide muros, castillos y obra completa del proyecto generado', () => {
    const [ground] = measureWalls(project)
    expect(ground.netArea).toBeGreaterThan(100)
    expect(ground.length).toBeGreaterThan(50)
    expect(ground.castillos).toBeGreaterThan(10)
    const takeoff = takeoffFromProject(project)
    expect(takeoff.facts.bathrooms).toBe(6)
    expect(takeoff.facts.kitchens).toBe(6)
    expect(takeoff.lines.find(l => l.concept === 'centroCarga')!.quantity).toBe(6)
    expect(takeoff.lines.filter(l => l.concept === 'mueble' && l.params.tipo === 'wc')[0].quantity).toBe(6)
    const result = evaluateBudget(replaceProjectLines(emptyBudget(), takeoff.lines))
    expect(result.total).toBeGreaterThan(100000)
    expect(Number.isFinite(result.totalDays)).toBe(true)
    expect(result.stages.map(s => s.id)).toContain('cimentacion')
  })

  it('volver a cuantificar reemplaza solo las partidas del proyecto', () => {
    const manual = newLine('libre', 1)
    const first = replaceProjectLines({ ...emptyBudget(), lines: [manual] }, takeoffFromProject(project).lines)
    const second = replaceProjectLines(first, takeoffFromProject(project).lines)
    expect(second.lines.length).toBe(first.lines.length)
    expect(second.lines.filter(l => l.id === manual.id)).toHaveLength(1)
  })

  it('el presupuesto se guarda y valida con el proyecto', () => {
    const budget = replaceProjectLines(emptyBudget(), takeoffFromProject(project).lines)
    const restored = parseProject(JSON.parse(JSON.stringify({ ...project, budget })))
    expect(restored.budget!.lines).toHaveLength(budget.lines.length)
    expect(() => parseBudget({ ...budget, lines: [{ ...budget.lines[0], quantity: -1 }] })).toThrow()
    expect(() => parseProject({ ...project, budget: { version: 2 } })).toThrow()
  })
})
