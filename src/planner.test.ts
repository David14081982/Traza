import { describe, expect, it } from 'vitest'
import { blankProject, createProject, defaultRoom, parseProject, plotBoundary, polygonArea, rectangleInPolygon, validateProject, type Point } from './engine'
import { generateAlternatives, improveVentilation, resolvePlanningInput } from './planner'

const apartment = { name: 'Propuestas', category: 'Departamentos', width: 14, depth: 18, description: 'La mayor cantidad posible de departamentos de 4 x 7 con baño, cocina, ventilación y acceso común' }
describe('explicit parcel dimensions in the brief', () => {
  it('resolves parcel dimensions over form defaults without confusing apartment dimensions', () => {
    const input = { ...apartment, description: 'Tengo terreno de 12x20 metros y quiero departamentos de 4x7 metros' }
    const resolved = resolvePlanningInput(input)
    expect([resolved.width, resolved.depth]).toEqual([12, 20])
    expect([input.width, input.depth]).toEqual([14, 18])
    expect(resolvePlanningInput(resolved)).toEqual(resolved)
    const alternatives = generateAlternatives(input)
    expect(alternatives.length).toBeGreaterThan(0)
    for (const a of alternatives) {
      expect([a.project.plot.width, a.project.plot.depth]).toEqual([12, 20])
      expect(a.metrics.builtArea).toBeCloseTo(a.metrics.units * 28)
      expect(a.project.notes.join(' ')).toContain('Terreno interpretado de la descripción: 12 × 20 m')
      expect(validateProject(a.project).filter(i => i.severity === 'error')).toEqual([])
    }
  })
  it('supports comma decimals and terrain synonyms while leaving unrelated dimensions alone', () => {
    for (const description of ['Solar de 12,5 × 20,5 metros y departamentos de 4 x 7', 'Lote de 12,5 metros por 20,5 metros y departamentos de 4 x 7']) {
      expect(resolvePlanningInput({ ...apartment, description })).toMatchObject({ width: 12.5, depth: 20.5 })
    }
    expect(resolvePlanningInput(apartment)).toEqual(apartment)
    expect(resolvePlanningInput({ ...apartment, description: 'En mi terreno quiero departamentos de 4 x 7' })).toMatchObject({ width: 14, depth: 18 })
  })
  it('rejects contradictory prose or attempts to resize a drawn or existing lot', () => {
    const description = 'Terreno de 12 x 20 metros con departamentos de 4 x 7'
    const boundary = plotBoundary({ width: 14, depth: 18 }), before = JSON.stringify(boundary)
    expect(() => resolvePlanningInput({ ...apartment, description, boundary })).toThrow('no se reescala')
    expect(() => generateAlternatives({ ...apartment, description, boundary })).toThrow('no se reescala')
    expect(JSON.stringify(boundary)).toBe(before)
    expect(() => resolvePlanningInput({ ...apartment, description, existing: blankProject(apartment) })).toThrow('terreno existente')
    expect(() => resolvePlanningInput({ ...apartment, description: 'Terreno de 12x20, lote de 14x18' })).toThrow('medidas distintas')
    expect(() => resolvePlanningInput({ ...apartment, description: 'Terreno de 0x20 con departamentos' })).toThrow()
    expect(resolvePlanningInput({ ...apartment, description: 'Terreno de 14x18 con departamentos 4x7', boundary }).boundary).toEqual(boundary)
  })
})
describe('bounded geometric alternatives', () => {
  it('keeps implicit rectangular plots in the legacy JSON shape and preserves explicit polygons', () => {
    const input = { ...apartment, category: 'Casas', description: 'Casa con dos recámaras y un baño' }
    const alternatives = generateAlternatives(input)
    expect(alternatives.length).toBeGreaterThan(0)
    for (const a of alternatives) {
      expect(a.project.plot).toEqual({ width: 14, depth: 18 })
      expect(parseProject(JSON.parse(JSON.stringify(a.project))).plot).toEqual({ width: 14, depth: 18 })
    }
    const boundary = plotBoundary({ width: 14, depth: 18 })
    for (const a of generateAlternatives({ ...input, boundary })) expect(a.project.plot.vertices).toEqual(boundary)
    const existing = alternatives[0].project
    const upper = generateAlternatives({ ...input, description: 'Agregar segundo piso', existing })
    expect(upper.length).toBeGreaterThan(0)
    for (const a of upper) expect(a.project.plot).toEqual(existing.plot)
    const polygonal = { ...existing, plot: { ...existing.plot, vertices: boundary } }
    for (const a of generateAlternatives({ ...input, description: 'Agregar segundo piso', existing: polygonal })) expect(a.project.plot.vertices).toEqual(boundary)
  })
  it('compares actual editable layouts on two axes and around a courtyard', () => {
    const started = performance.now(), alternatives = generateAlternatives(apartment)
    expect(alternatives).toHaveLength(3)
    expect(alternatives[0].metrics.units).toBe(6)
    expect(alternatives.some(a => a.project.siteFeatures?.some(s => s.name === 'Patio central abierto'))).toBe(true)
    expect(alternatives.some(a => a.title.includes('transversal'))).toBe(true)
    expect(new Set(alternatives.map(a => JSON.stringify(a.project.rooms.map(r => [r.x, r.y, r.width, r.depth])))).size).toBe(3)
    for (const alternative of alternatives) {
      expect(validateProject(alternative.project).filter(i => i.severity === 'error')).toEqual([])
      expect(alternative.project.rooms.filter(r => r.name.startsWith('Baño'))).toHaveLength(alternative.metrics.units)
      expect(alternative.metrics.builtArea).toBeCloseTo(alternative.metrics.units * 28)
      expect(alternative.metrics.freeArea).toBeCloseTo(252 - alternative.metrics.units * 28)
      expect(parseProject(JSON.parse(JSON.stringify(alternative.project)))).toEqual(alternative.project)
      expect(alternative.assumptions.join(' ')).toContain('máximo global')
    }
    expect(performance.now() - started).toBeLessThan(5000)
  })
  it('reserves real parking, pedestrian paths and maneuvering space without overlapping shops', () => {
    const alternatives = generateAlternatives({ ...apartment, category: 'Locales comerciales', description: 'Tres locales de 4 x 6 con tres cajones de estacionamiento' })
    expect(alternatives.length).toBeGreaterThan(0)
    for (const alternative of alternatives) {
      expect(alternative.metrics.units).toBe(3)
      expect(alternative.project.siteFeatures?.filter(s => s.kind === 'parking')).toHaveLength(3)
      expect(alternative.project.furniture.filter(f => f.kind === 'car')).toHaveLength(3)
      expect(alternative.project.rooms.filter(r => r.name.startsWith('Baño local'))).toHaveLength(3)
      expect(validateProject(alternative.project).filter(i => i.severity === 'error')).toEqual([])
      expect(alternative.assumptions.join(' ')).toContain('radio de giro')
    }
  })
  it('keeps every bedroom and bathroom in a requested three-bedroom two-bath house', () => {
    const alternatives = generateAlternatives({ ...apartment, category: 'Casas', description: 'Casa con tres recámaras, dos baños, cocina y sala' })
    expect(alternatives.length).toBeGreaterThan(1)
    for (const a of alternatives) {
      expect(a.project.rooms.filter(r => r.name.startsWith('Recámara'))).toHaveLength(3)
      expect(a.project.rooms.filter(r => r.name.startsWith('Baño'))).toHaveLength(2)
      expect(validateProject(a.project).filter(i => i.severity === 'error')).toEqual([])
    }
  })
  it('fits a real concave lot rather than accepting its rectangular bounding box', () => {
    const boundary = [{ x: 0, y: 0 }, { x: 14, y: 0 }, { x: 14, y: 9 }, { x: 9, y: 9 }, { x: 9, y: 18 }, { x: 0, y: 18 }]
    const alternatives = generateAlternatives({ ...apartment, category: 'Terrenos irregulares', boundary })
    expect(alternatives.length).toBeGreaterThan(0)
    expect(polygonArea(boundary)).toBe(207)
    for (const a of alternatives) {
      expect(a.project.plot.vertices).toEqual(boundary)
      expect(a.project.rooms.every(r => rectangleInPolygon(r, boundary, .06))).toBe(true)
      expect(a.project.siteFeatures?.every(s => rectangleInPolygon(s, boundary))).toBe(true)
      expect(a.metrics.freeArea).toBeCloseTo(207 - a.metrics.builtArea)
    }
    expect(() => generateAlternatives({ ...apartment, category: 'Terrenos irregulares' })).toThrow('vértices')
  })
  it('proposes a separate upper level without mutating the existing project or claiming solved structure', () => {
    const existing = createProject({ ...apartment, category: 'Casas', description: 'Casa con dos recámaras y un baño' }), before = JSON.stringify(existing)
    const alternatives = generateAlternatives({ ...apartment, category: 'Ampliaciones', description: 'Ampliación en planta alta con dos recámaras y un baño', existing })
    expect(alternatives.length).toBeGreaterThan(0)
    expect(JSON.stringify(existing)).toBe(before)
    for (const a of alternatives) {
      expect(a.project.levels).toHaveLength(2)
      expect(a.project.rooms.filter(r => r.level === 0)).toHaveLength(existing.rooms.length)
      expect(a.project.rooms.filter(r => r.level === 0)).toEqual(existing.rooms)
      expect(a.project.rooms.filter(r => r.level === 1)).toHaveLength(6)
      expect(a.assumptions.join(' ')).toContain('escalera y acceso vertical pendientes')
      expect(validateProject(a.project).some(i => i.severity === 'warning' && i.message.includes('capacidad estructural'))).toBe(true)
      expect(a.metrics.freeArea).toBeGreaterThan(0)
    }
    expect(() => generateAlternatives({ ...apartment, category: 'Ampliaciones', description: 'Planta alta' })).toThrow('existente')
  })
  it('does not silently reduce requested shops or invent a fit for tiny parcels', () => {
    expect(generateAlternatives({ ...apartment, width: 3, depth: 3 })).toEqual([])
    expect(generateAlternatives({ ...apartment, category: 'Locales comerciales', description: 'Diez locales con estacionamiento' })).toEqual([])
    expect(generateAlternatives({ ...apartment, description: 'Departamentos con dos recámaras independientes' })).toEqual([])
    expect(generateAlternatives({ ...apartment, category: 'Oficinas', description: 'Un espacio con baño' })).toEqual([])
  })
  it('gives an explicit residential or commercial instruction priority over a stale apartment category', () => {
    const houses = generateAlternatives({ ...apartment, description: 'Una casa con tres recámaras y dos baños' })
    expect(houses.length).toBeGreaterThan(0)
    expect(houses.every(a => a.project.rooms.filter(r => r.name.startsWith('Recámara')).length === 3)).toBe(true)
    expect(houses.every(a => a.project.category === 'Casas')).toBe(true)
    const shops = generateAlternatives({ ...apartment, description: 'Tres locales con tres cajones de estacionamiento' })
    expect(shops.length).toBeGreaterThan(0)
    expect(shops.every(a => a.project.rooms.filter(r => r.name.startsWith('Local')).length === 3)).toBe(true)
    expect(shops.every(a => a.project.category === 'Locales comerciales')).toBe(true)
  })
  it('keeps an explicitly requested central courtyard in every returned alternative', () => {
    const alternatives = generateAlternatives({ ...apartment, description: 'Departamentos de 4 x 7 alrededor de un patio central' })
    expect(alternatives.length).toBeGreaterThan(0)
    expect(alternatives.every(a => a.project.siteFeatures?.some(s => s.name === 'Patio central abierto'))).toBe(true)
  })
  it('moves blocked windows to free exterior faces without changing rooms or doors', () => {
    const p = blankProject(apartment), a = defaultRoom(1, 1), b = defaultRoom(4, 1)
    a.windows = [{ id: 'blocked', wall: 'east', offset: .5, width: 1, height: 1, sill: 1 }]
    p.rooms = [a, b]
    const before = JSON.stringify(p), improved = improveVentilation(p)
    expect(JSON.stringify(p)).toBe(before)
    expect(improved.rooms[0].doors).toEqual(a.doors)
    expect(improved.rooms[0].windows.some(w => w.wall === 'east')).toBe(false)
    expect(improved.rooms[0].windows.length).toBeGreaterThan(0)
    expect(validateProject(improved).some(i => i.message.includes('ventana está bloqueada'))).toBe(false)
    expect(improved.notes.join(' ')).toContain('no caudal')
  })
})

describe('polygon and optional site model', () => {
  it('detects a concave notch even when all four room corners are inside', () => {
    const u: Point[] = [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 7, y: 10 }, { x: 7, y: 3 }, { x: 3, y: 3 }, { x: 3, y: 10 }, { x: 0, y: 10 }]
    expect(rectangleInPolygon({ x: 2, y: 2, width: 6, depth: 6 }, u)).toBe(false)
    const p = blankProject({ ...apartment, width: 10, depth: 10 }); p.plot.vertices = u; p.rooms = [{ ...defaultRoom(2, 2), width: 6, depth: 6 }]
    expect(validateProject(p).some(i => i.severity === 'error' && i.message.includes('polígono real'))).toBe(true)
  })
  it('round-trips optional material, furniture kind and site features while rejecting unknown values', () => {
    const p = blankProject(apartment); p.plot.vertices = plotBoundary(p.plot); p.rooms = [{ ...defaultRoom(1, 1), material: 'brick' }]
    p.siteFeatures = [{ id: 'park', kind: 'parking', name: 'Cajón', x: 8, y: 1, width: 2.5, depth: 5, level: 0 }]
    p.furniture = [{ id: 'car', kind: 'car', name: 'Auto', x: 8.35, y: 1.4, width: 1.8, depth: 4.2, height: 1.5, rotation: 0, level: 0, color: '#777777' }]
    expect(parseProject(JSON.parse(JSON.stringify(p)))).toEqual(p)
    expect(validateProject(p).filter(i => i.severity === 'error' || i.message.includes('fuera de una habitación'))).toEqual([])
    expect(() => parseProject({ ...p, rooms: [{ ...p.rooms[0], material: 'unsupported' }] })).toThrow()
    expect(() => parseProject({ ...p, siteFeatures: [{ ...p.siteFeatures![0], kind: 'unknown' }] })).toThrow()
    expect(() => parseProject({ ...p, furniture: [{ ...p.furniture[0], kind: 'unknown' }] })).toThrow()
  })
  it('rejects self-crossing parcels and detects occupied supposedly free spaces', () => {
    const p = blankProject(apartment)
    expect(() => parseProject({ ...p, plot: { ...p.plot, vertices: [{ x: 0, y: 0 }, { x: 10, y: 10 }, { x: 10, y: 0 }, { x: 0, y: 10 }] } })).toThrow()
    p.rooms = [defaultRoom(1, 1)]
    p.siteFeatures = [{ id: 'court', kind: 'courtyard', name: 'Patio', x: 2, y: 2, width: 3, depth: 3, level: 0 }]
    expect(validateProject(p).some(i => i.severity === 'error' && i.message.includes('espacio libre'))).toBe(true)
  })
})
