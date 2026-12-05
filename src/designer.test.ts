import { describe, expect, it } from 'vitest'
import { briefFromProgram, briefFromText, designLayouts, designProject, typicalSize, type DesignBrief } from './designer'
import { plotBoundary, rectangleInPolygon, validateProject, type Point, type Project } from './engine'

const OUTDOOR = new Set(['cochera', 'patioServicio', 'alberca', 'asador', 'juegos', 'terraza', 'jardin', 'patio'])

/** Every requested space is drawn (or reported when an outdoor one does not fit), inside the lot, and the project validates. */
function expectComplete(p: Project, brief: DesignBrief, boundary: Point[]) {
  expect(validateProject(p).filter(i => i.severity === 'error').map(i => i.message)).toEqual([])
  for (const r of p.rooms) expect(rectangleInPolygon(r, boundary, .06), r.name).toBe(true)
  const names = p.rooms.map(r => r.name.toLowerCase())
  for (const s of brief.spaces) {
    if (OUTDOOR.has(s.type)) {
      const drawn = (p.siteFeatures ?? []).filter(f => f.name.toLowerCase().startsWith(s.name.toLowerCase())).length
      if (drawn < s.count) expect(p.notes.join(' '), s.name).toContain(s.name)
      continue
    }
    const drawn = s.type === 'departamento' ? new Set(names.filter(n => n.startsWith('depto.')).map(n => n.split(' · ')[0])).size : names.filter(n => n.startsWith(s.name.toLowerCase())).length
    expect(drawn, s.name).toBeGreaterThanOrEqual(s.count)
  }
  expect(p.furniture.filter(f => f.kind === 'car')).toHaveLength(brief.cars)
  for (const r of p.rooms) expect(r.doors.length, `${r.name} sin puerta`).toBeGreaterThan(0)
}

function design(description: string, category: string, width: number, depth: number, boundary?: Point[]) {
  const brief = briefFromText(description, category), input = { name: 'Prueba', category, description, width, depth, boundary }
  const alternatives = designLayouts(input, brief)
  for (const a of alternatives) expectComplete(a.project, brief, boundary ?? plotBoundary({ width, depth }))
  return { brief, alternatives, best: alternatives[0].project }
}

describe('lectura de la descripción', () => {
  it('entiende espacios, cantidades, autos y patio de servicio', () => {
    const b = briefFromText('Quiero una casa de 3 recámaras con cochera para 2 autos, sala, comedor, cocina, 2 baños y patio de servicio', 'Casas económicas')
    const count = (type: string) => b.spaces.filter(s => s.type === type).reduce((t, s) => t + s.count, 0)
    expect([count('recamara'), count('bano'), count('sala'), count('comedor'), count('cocina'), count('patioServicio')]).toEqual([3, 2, 1, 1, 1, 1])
    expect(b.cars).toBe(2)
    expect(b.spaces.some(s => s.type === 'cochera')).toBe(false)
  })
  it('respeta medidas escritas y niveles pedidos', () => {
    const b = briefFromText('un cuarto de 4x4 con baño', 'Casas económicas')
    expect(b.spaces.find(s => s.type === 'cuarto')).toMatchObject({ width: 4, depth: 4 })
    expect(briefFromText('casa de dos plantas con 3 recámaras', 'Casas modernas').levels).toBe(2)
  })
  it('departamentos sin número: propone 4 y lo dice', () => {
    const b = briefFromText('departamentos de 2 recámaras', 'Departamentos para rentar')
    expect(b.spaces.find(s => s.type === 'departamento')!.count).toBe(4)
    expect(b.unit).toEqual({ bedrooms: 2, baths: 1 })
    expect(b.notes.join(' ')).toMatch(/se proponen 4/)
  })
  it('una vivienda descrita a medias recibe lo básico, informado en las notas', () => {
    const outdoor = briefFromText('casa con alberca y jardín', 'Casas modernas')
    expect(outdoor.spaces.map(s => s.type)).toEqual(expect.arrayContaining(['salaComedor', 'cocina', 'recamara', 'bano', 'alberca', 'jardin']))
    expect(outdoor.notes.join(' ')).toMatch(/Programa base de vivienda/)
    const partial = briefFromText('casa de 3 recámaras con alberca', 'Casas modernas')
    expect(partial.spaces.find(s => s.type === 'recamara')!.count).toBe(3)
    expect(partial.notes.join(' ')).toMatch(/Se agregaron sala-comedor, cocina, baño/)
  })
  it('un programa con medidas se toma tal cual: sin espacios ni autos añadidos', () => {
    const b = briefFromProgram({ lot: { width: 10, depth: 15 }, rooms: [{ name: 'Taller', width: 4, depth: 5, count: 1, dimensionsConfirmed: true }, { name: 'Oficina', width: 3, depth: 3, count: 2, dimensionsConfirmed: true }], notes: [], missingMeasurements: [] }, 'casa con cochera para 2 autos', 'Casas económicas', 'programa')
    expect(b.spaces).toEqual([{ type: 'taller', name: 'Taller', count: 1, width: 4, depth: 5 }, { type: 'oficina', name: 'Oficina', count: 2, width: 3, depth: 3 }])
    expect(b.cars).toBe(0)
  })
  it('medidas típicas para completar un programa', () => {
    expect(typicalSize('Recámara principal')).toEqual([4, 4.2])
    expect(typicalSize('Jardín')[0]).toBeGreaterThan(0)
  })
})

describe('diseño de cualquier programa', () => {
  it('casa de 3 recámaras con cochera para 2 autos en 7 × 15: cochera techada, social abajo, recámaras arriba', () => {
    const { best } = design('Quiero una casa de 3 recámaras con cochera para 2 autos, sala, comedor, cocina, 2 baños y patio de servicio', 'Casas económicas', 7, 15)
    expect(best.levels).toHaveLength(2)
    expect(best.stairs).toHaveLength(1)
    const level = (name: string) => best.rooms.find(r => r.name.startsWith(name))!.level
    expect([level('Sala'), level('Comedor'), level('Cocina'), level('Cochera techada')]).toEqual([0, 0, 0, 0])
    expect(best.rooms.filter(r => r.name.startsWith('Recámara')).every(r => r.level === 1)).toBe(true)
    expect(best.siteFeatures?.map(f => f.name)).toContain('Patio de servicio')
  })

  it('casa de dos plantas con recámara principal, vestidor, sala de TV, estudio y jardín', () => {
    const { best } = design('Casa de dos plantas con 4 recámaras, la recámara principal con vestidor y baño, sala de tv, estudio, cocina, comedor, sala, medio baño y jardín', 'Casas modernas', 10, 20)
    expect(best.levels).toHaveLength(2)
    expect(best.rooms.find(r => r.name === 'Cocina')!.level).toBe(0)
  })

  it.each([
    ['un cuarto de 4x4 con baño', 'Casas económicas', 8, 10, 1],
    ['local comercial con baño y bodega', 'Locales comerciales', 6, 12, 1],
    ['consultorio médico con sala de espera, baño y 2 consultorios', 'Oficinas y consultorios', 10, 15, 1],
    ['oficina con recepción, 3 privados, sala de juntas y 2 baños', 'Oficinas y consultorios', 12, 20, 1],
    ['bodega de 10x20 con oficina y baño', 'Bodegas y espacios industriales', 15, 30, 1],
    ['cabaña con 2 recámaras y terraza', 'Cabañas y casas de campo', 12, 15, 1],
    ['departamentos de 2 recámaras', 'Departamentos para rentar', 12, 25, 1],
    ['casa con alberca y jardín', 'Casas modernas', 15, 30, 1],
    ['quiero algo moderno', 'Proyecto personalizado', 10, 20, 1],
    ['casa con planta alta, 3 recámaras y cochera', 'Casas de dos plantas', 8, 16, 2],
    ['6 departamentos de 1 recámara con estacionamiento', 'Departamentos para rentar', 15, 30, 3],
  ])('%s (%s, %i × %i m)', (description, category, width, depth, levels) => {
    const { alternatives, best } = design(description, category, width, depth)
    expect(alternatives.length).toBeGreaterThan(0)
    expect(best.levels).toHaveLength(levels)
    expect(best.notes.join(' ')).toMatch(/Anteproyecto geométrico/)
  })

  it('el cuarto de 4 × 4 conserva sus medidas exactas', () => {
    const { best } = design('un cuarto de 4x4 con baño', 'Casas económicas', 8, 10)
    const room = best.rooms.find(r => r.name === 'Cuarto')!
    expect([room.width, room.depth]).toEqual([4, 4])
  })

  it('solo áreas exteriores: alberca, terraza y asador sin construir interiores', () => {
    const { best } = design('alberca con terraza y asador', 'Albercas y áreas recreativas', 10, 15)
    expect(best.rooms).toHaveLength(0)
    expect(best.siteFeatures?.map(f => f.name).sort()).toEqual(['Alberca', 'Terraza', 'Área de asador'].sort())
  })

  it('respeta un terreno irregular', () => {
    const boundary = [{ x: 0, y: 0 }, { x: 12, y: 0 }, { x: 12, y: 20 }, { x: 0, y: 17 }]
    const { best } = design('casa de 3 recámaras con estudio y cochera', 'Casas económicas', 12, 20, boundary)
    expect(best.plot.vertices).toEqual(boundary)
  })

  it('cuando de verdad no cabe, lo explica con sugerencias concretas', () => {
    const brief = briefFromText('casa de 5 recámaras, 4 baños, sala, comedor, cocina, estudio, lavandería, cuarto de servicio y cochera doble', 'Casas económicas')
    expect(() => designLayouts({ name: 'x', category: 'Casas económicas', description: '', width: 8, depth: 12 }, brief)).toThrow(/no alcanza.*terreno mayor.*cuarto de servicio/)
  })
})

describe('plantillas primero, diseñador después', () => {
  it('lo que las plantillas no representan lo diseña el diseñador general', async () => {
    const result = await designProject({ name: 'x', category: 'Casas económicas', description: 'casa de 2 recámaras con cochera y patio de servicio', width: 10, depth: 20 })
    expect(result.source).toBe('texto')
    expect(result.alternatives.length).toBeGreaterThan(0)
    expect(result.alternatives[0].project.furniture.some(f => f.kind === 'car')).toBe(true)
  })
})
