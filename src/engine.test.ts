import { describe, expect, it } from 'vitest'
import { blankProject, createProject, defaultRoom, getWallSegments, parseProject, rotateRoom, validateProject, type Project } from './engine'

const input = { name: 'Departamentos', category: 'Departamentos', width: 14, depth: 18, description: 'Departamentos de 4 × 7 metros con baño y cocina' }
describe('architectural model', () => {
  it.each(['Locales comerciales', 'Oficinas y consultorios', 'Bodegas y espacios industriales', 'Diseño de interiores', 'Fraccionamientos y conjuntos', 'Dúplex y edificios', 'Casas de dos plantas', 'Terrenos irregulares'])('does not replace an unsupported category with a house: %s', category => {
    const p = createProject({ ...input, category, description: 'Espacio con baño y cocina' })
    expect(p.rooms).toHaveLength(0)
    expect(p.notes[0]).toContain('No se generó')
    expect(p.notes[0]).toContain('tipología')
  })
  it.each(['Locales comerciales', 'Oficinas y consultorios'])('preserves an explicitly unsupported selected category even when prose mentions a house: %s', category => {
    const p = createProject({ ...input, category, description: 'Una casa con dos recámaras' })
    expect(p.rooms).toHaveLength(0)
  })
  it.each(['Proyecto personalizado', 'Personalizado', 'Terrenos', 'Terrenos pequeños'])('allows generic categories only with an explicit supported residential program: %s', category => {
    const house = createProject({ ...input, category, description: 'Una vivienda con dos recámaras y un baño' })
    expect(house.rooms.filter(r => r.name.startsWith('Recámara'))).toHaveLength(2)
    const apartment = createProject({ ...input, category, description: 'Departamentos de 4 x 7 metros con baño y cocina' })
    expect(apartment.rooms).toHaveLength(19)
    expect(createProject({ ...input, category, description: 'Un espacio con baño y cocina' }).rooms).toHaveLength(0)
  })
  it.each(['Quiero una casa con un local comercial', 'Quiero dos oficinas con baño', 'Departamentos de dos plantas', 'Departamentos de 4 x 7 con dos recámaras'])('rejects incompatible explicit programs despite a residential category: %s', description => {
    const p = createProject({ ...input, category: 'Casas económicas', description })
    expect(p.rooms).toHaveLength(0)
    expect(p.notes[0]).toMatch(/No se gener/)
  })
  it('generates the requested Spanish housing program with shared doors, external windows and physical wall margins', () => {
    const p = createProject({ ...input, category: 'Casas', description: 'Quiero una casa con dos recámaras, un baño, cocina y sala' })
    expect(p.rooms).toHaveLength(6)
    expect(p.rooms.filter(r => r.name.startsWith('Recámara'))).toHaveLength(2)
    expect(p.rooms.filter(r => r.name.startsWith('Baño'))).toHaveLength(1)
    expect(p.rooms.map(r => r.name)).toEqual(expect.arrayContaining(['Cocina', 'Estancia-comedor', 'Circulación']))
    expect(validateProject(p).filter(issue => issue.severity !== 'info')).toEqual([])
    expect(p.rooms.every(r => r.x >= .06 - 1e-6 && r.y >= .06 - 1e-6 && r.x + r.width + .06 <= p.plot.width + 1e-6 && r.y + r.depth + .06 <= p.plot.depth + 1e-6)).toBe(true)
    expect(parseProject(JSON.parse(JSON.stringify(p)))).toEqual(p)
  })
  it('honors numeric bedroom/bath counts and per-type dimensions instead of reading terrain sizes as rooms', () => {
    const p = createProject({ ...input, category: 'Vivienda', description: 'Terreno de 14 x 18 metros: 3 recámaras de 3 x 4 m, 2 baños de 2 x 2 m, cocina de 3 x 3 y sala de 4 x 4.' })
    expect(p.rooms.filter(r => r.name.startsWith('Recámara'))).toHaveLength(3)
    expect(p.rooms.filter(r => r.name.startsWith('Baño'))).toHaveLength(2)
    expect(p.rooms.filter(r => r.name.startsWith('Recámara')).every(r => r.width * r.depth === 12)).toBe(true)
    expect(p.rooms.filter(r => r.name.startsWith('Baño')).every(r => r.width * r.depth === 4)).toBe(true)
    expect(validateProject(p).filter(issue => issue.severity !== 'info')).toEqual([])
  })
  it('tries a rotated house corridor layout when the unrotated footprint is too wide', () => {
    const p = createProject({ ...input, category: 'Casas', width: 12, depth: 5, description: 'Una recámara de 3 x 3, un baño, cocina y sala' })
    expect(p.rooms.filter(r => r.name.startsWith('Recámara'))).toHaveLength(1)
    expect(validateProject(p).filter(issue => issue.severity !== 'info')).toEqual([])
  })
  it.each(['Quiero 6 recámaras y cuatro baños', 'Quiero siete recámaras', 'Una casa con cochera y dos recámaras', 'Una casa de dos plantas', 'Quiero -1 recámaras', 'Quiero 1.5 baños'])('does not silently omit an infeasible or unsupported house program: %s', description => {
    const p = createProject({ ...input, category: 'Casas', width: 5, depth: 5, description })
    expect(p.rooms).toHaveLength(0)
    expect(p.furniture).toHaveLength(0)
    expect(p.notes[0]).toContain('No se generó')
  })
  it('supports one, two and three spelled-out rooms, and identifies default template dimensions', () => {
    for (const [word, count] of [['una', 1], ['dos', 2], ['tres', 3]] as const) {
      const p = createProject({ ...input, category: 'Casas', description: `${word} recámaras y un baño` })
      expect(p.rooms.filter(r => r.name.startsWith('Recámara'))).toHaveLength(count)
      expect(p.notes.join(' ')).toContain('supuestos editables')
    }
  })
  it('fits six 4 × 7 apartments with real bathrooms, kitchens and connected common access', () => {
    const p = createProject(input)
    expect(p.rooms.filter(r => r.name.startsWith('Depto.'))).toHaveLength(6)
    expect(p.rooms.filter(r => r.name.startsWith('Baño'))).toHaveLength(6)
    expect(p.rooms.filter(r => r.name.startsWith('Cocina'))).toHaveLength(6)
    expect(p.rooms.every(r => r.x >= 0 && r.y >= 0 && r.x + r.width <= 14 && r.y + r.depth <= 18)).toBe(true)
    expect(validateProject(p).filter(i => i.severity === 'error' || i.message.includes('sin conexión'))).toEqual([])
    expect(parseProject(JSON.parse(JSON.stringify(p)))).toEqual(p)
  })
  it('does not pretend an impossible request fits', () => {
    const p = createProject({ ...input, width: 3, depth: 6 })
    expect(p.rooms).toHaveLength(0)
    expect(p.notes.join(' ')).toContain('No cabe')
  })
  it('tries the second apartment orientation before declaring its template cannot fit', () => {
    const p = createProject({ ...input, width: 12, depth: 5 })
    expect(p.rooms.filter(r => r.name.startsWith('Depto.'))).toHaveLength(1)
    expect(p.notes[0]).toContain('90°')
    expect(validateProject(p).filter(i => i.severity === 'error' || i.message.includes('sin conexión'))).toEqual([])
    expect(p.rooms.every(r => r.x >= 0 && r.y >= 0 && r.x + r.width <= 12 && r.y + r.depth <= 5)).toBe(true)
  })
  it('extracts unit dimensions after the terrain dimensions in the full language request', () => {
    const p = createProject({ ...input, description: 'Tengo un terreno de 14 × 18 metros. Quiero construir la mayor cantidad posible de departamentos de 4 × 7 metros, con baño, cocina, ventilación y acceso común.' })
    expect(p.rooms.filter(r => r.name.startsWith('Depto.'))).toHaveLength(6)
    expect(validateProject(p).filter(i => i.severity === 'error')).toEqual([])
  })
  it('preserves non-square room center and openings through four clockwise rotations', () => {
    const r = { ...defaultRoom(2, 4), width: 4, depth: 7 }
    r.doors = [{ id: 'east', wall: 'east', offset: 2, width: .9, height: 2.1, sill: 0 }]
    const turned = rotateRoom(r)
    expect(turned.width).toBe(7)
    expect(turned.depth).toBe(4)
    expect(turned.doors[0].wall).toBe('south')
    expect(turned.doors[0].offset).toBeCloseTo(4.1)
    const original = rotateRoom(rotateRoom(rotateRoom(turned)))
    expect(original.x).toBe(r.x)
    expect(original.y).toBe(r.y)
    expect(original.doors[0].offset).toBeCloseTo(2)
    expect(original.windows[0].offset).toBeCloseTo(r.windows[0].offset)
  })
  it('does not treat a fully enclosed courtyard as an exterior exit', () => {
    const p = blankProject({ ...input, width: 10, depth: 10 })
    const top = { ...defaultRoom(0, 0), width: 10, depth: 3 }, bottom = { ...defaultRoom(0, 7), width: 10, depth: 3 }, left = { ...defaultRoom(0, 3), width: 3, depth: 4 }, right = { ...defaultRoom(7, 3), width: 3, depth: 4 }
    bottom.doors = []; left.doors = []; right.doors = []
    top.doors = [{ id: 'courtyard', wall: 'south', offset: 4, width: 1, height: 2, sill: 0 }]
    p.rooms = [top, bottom, left, right]
    expect(validateProject(p).some(i => i.roomId === top.id && i.message.includes('sin conexión'))).toBe(true)
  })
  it('creates real door and window holes without duplicate shared solids', () => {
    const p = blankProject(input)
    const a = defaultRoom(0, 0), b = defaultRoom(3, 0)
    a.doors = [{ id: 'a', wall: 'east', offset: 1, width: 1, height: 2, sill: 0 }]
    b.doors = [{ id: 'b', wall: 'west', offset: 1, width: 1, height: 2, sill: 0 }]
    a.windows = [{ id: 'window', wall: 'north', offset: 1, width: 1, height: 1, sill: 1 }]
    b.windows = []
    p.rooms = [a, b]
    const segments = getWallSegments(p)
    expect(segments.some(w => w.x1 === 3 && w.x2 === 3 && w.y1 < 1.5 && w.y2 > 1.5 && w.bottom < 1 && w.bottom + w.height > 1)).toBe(false)
    expect(segments.some(w => w.y1 === 0 && w.y2 === 0 && w.x1 < 1.5 && w.x2 > 1.5 && w.bottom < 1.5 && w.bottom + w.height > 1.5)).toBe(false)
    expect(segments.some(w => w.x1 === 3 && w.x2 === 3 && w.bottom >= 2)).toBe(true)
    const keys = segments.map(w => [w.x1, w.y1, w.x2, w.y2, w.bottom, w.height].join(','))
    expect(new Set(keys).size).toBe(keys.length)
  })
  it('detects bounds, overlapping spaces, blocked doors and unreachable rooms', () => {
    const p = blankProject(input)
    const a = defaultRoom(0, 0), b = defaultRoom(3, 0), c = defaultRoom(13, 17)
    a.doors = [{ id: 'a', wall: 'east', offset: 1, width: 1, height: 2, sill: 0 }]
    b.doors = []
    p.rooms = [a, b, c, { ...defaultRoom(1, 1), name: 'Colisión' }]
    const messages = validateProject(p).map(i => i.message).join('\n')
    expect(messages).toContain('fuera del terreno')
    expect(messages).toContain('superponen')
    expect(messages).toContain('alinea ambas aperturas')
    expect(messages).toContain('sin conexión')
    expect(messages).toContain('no tiene puertas')
  })
  it('rejects untrusted malformed imports and preserves only schema fields', () => {
    const p = blankProject(input)
    expect(() => parseProject({ ...p, plot: { width: NaN, depth: 18 } })).toThrow()
    expect(() => parseProject({ ...p, rooms: [{ ...defaultRoom(), doors: [{}] }] })).toThrow()
    expect(() => parseProject({ ...p, levels: [] })).toThrow()
    expect(() => parseProject({ ...p, furniture: [{ ...defaultRoom(), rotation: 0, color: 'url(bad)' }] })).toThrow()
    const r = defaultRoom()
    expect(() => parseProject({ ...p, rooms: [r, r] })).toThrow()
    expect((parseProject({ ...p, arbitrary: 'discarded' }) as Project & { arbitrary?: string }).arbitrary).toBeUndefined()
  })
  it('validates openings against both horizontal and vertical wall dimensions', () => {
    const p = blankProject(input), r = defaultRoom()
    r.doors[0].offset = 2.9
    r.windows[0].sill = 2.5
    p.rooms = [r]
    expect(validateProject(p).filter(i => i.message.includes('apertura fuera'))).toHaveLength(2)
  })
  it('detects rotated furniture collisions and distinguishes separated objects', () => {
    const p = blankProject(input)
    const f = { id: 'table', name: 'Mesa', x: 2, y: 2, width: 2, depth: 1, height: 1, rotation: 45, level: 0, color: '#888888' }
    p.furniture = [f, { ...f, id: 'chair', name: 'Silla', x: 2.5, y: 2.5, rotation: -45 }]
    expect(validateProject(p).some(i => i.message.includes('colisión entre mobiliario'))).toBe(true)
    p.furniture[1].x = 8
    expect(validateProject(p).some(i => i.message.includes('colisión entre mobiliario'))).toBe(false)
  })
  it('distinguishes room axis bounds from physical wall bounds without moving the reference layout', () => {
    const p = createProject(input)
    expect(p.rooms).toHaveLength(19)
    expect(p.rooms[0].x).toBe(0)
    const issues = validateProject(p)
    expect(issues.some(i => i.severity === 'warning' && i.message.includes('espesor físico'))).toBe(true)
    expect(issues.some(i => i.severity === 'info' && i.message.includes('medidas interiores libres'))).toBe(true)
    const inset = blankProject(input)
    inset.rooms = [defaultRoom(.06, .06)]
    expect(validateProject(inset).some(i => i.message.includes('espesor físico'))).toBe(false)
  })
  it.each([{ offset: -1 }, { offset: 3 }, { width: 0 }, { height: 4 }, { sill: 1 }, { width: Number.NaN }])('never treats an invalid exterior door as an accessible exit: %j', invalid => {
    const p = blankProject(input), r = defaultRoom(1, 1)
    r.doors[0] = { ...r.doors[0], ...invalid }
    p.rooms = [r]
    const issues = validateProject(p)
    expect(issues.some(i => i.message.includes('apertura fuera'))).toBe(true)
    expect(issues.some(i => i.roomId === r.id && i.message.includes('sin conexión'))).toBe(true)
  })
  it('does not connect a valid door to an invalid neighboring opening', () => {
    const p = blankProject(input), a = defaultRoom(1, 1), b = defaultRoom(4, 1)
    a.doors = [{ id: 'inner-a', wall: 'east', offset: 1, width: 1, height: 2, sill: 0 }]
    b.doors.push({ id: 'inner-b', wall: 'west', offset: 1, width: 1, height: 4, sill: 0 })
    p.rooms = [a, b]
    expect(validateProject(p).some(i => i.roomId === a.id && i.message.includes('sin conexión'))).toBe(true)
    expect(validateProject(p).some(i => i.roomId === b.id && i.message.includes('sin conexión'))).toBe(false)
  })
  it('warns when a neighboring solid blocks a window and clears when the full opening aligns', () => {
    const p = blankProject(input), a = defaultRoom(1, 1), b = defaultRoom(4, 1)
    a.windows = [{ id: 'window-a', wall: 'east', offset: 1, width: 1, height: 1, sill: 1 }]
    b.windows = []
    p.rooms = [a, b]
    expect(validateProject(p).some(i => i.roomId === a.id && i.message.includes('ventana está bloqueada'))).toBe(true)
    b.windows = [{ ...a.windows[0], id: 'window-b', wall: 'west', height: .5 }]
    expect(validateProject(p).some(i => i.roomId === a.id && i.message.includes('ventana está bloqueada'))).toBe(true)
    b.windows[0].height = 1
    expect(validateProject(p).some(i => i.roomId === a.id && i.message.includes('ventana está bloqueada'))).toBe(false)
  })
  it('keeps reference geometry and validation bounded during repeated edits', () => {
    const p = createProject(input)
    const started = performance.now()
    for (let i = 0; i < 20; i++) {
      const segments = getWallSegments(p)
      expect(segments.length).toBeGreaterThan(50)
      expect(segments.length).toBeLessThan(1000)
      expect(validateProject(p).filter(issue => issue.severity === 'error')).toEqual([])
    }
    expect(performance.now() - started).toBeLessThan(5000)
  })
  it('round-trips a calibrated raster reference without affecting legacy projects', () => {
    const p = blankProject(input)
    expect(parseProject(p).referenceImage).toBeUndefined()
    const referenceImage = { dataUrl: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jX1sAAAAASUVORK5CYII=', widthPx: 1, heightPx: 1, metersPerPixel: .5, originX: 0, originY: 0 }
    expect(parseProject({ ...p, referenceImage }).referenceImage).toEqual(referenceImage)
  })
  it('rejects executable, foreign, oversized and uncalibrated sketch references', () => {
    const p = blankProject(input)
    const referenceImage = { dataUrl: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jX1sAAAAASUVORK5CYII=', widthPx: 1, heightPx: 1, metersPerPixel: .5, originX: 0, originY: 0 }
    for (const invalid of [{ dataUrl: 'data:image/svg+xml;base64,PHN2Zz4=' }, { dataUrl: 'https://example.com/image.png' }, { dataUrl: 'data:image/png;base64,AAAA' }, { dataUrl: 'data:image/png;base64,' + 'A'.repeat(4 * 1024 * 1024) }, { metersPerPixel: 0 }, { metersPerPixel: Infinity }, { originX: -1 }, { originY: 2 }, { widthPx: 20000 }, { widthPx: 10000, heightPx: 10000 }, { widthPx: 1.5 }]) expect(() => parseProject({ ...p, referenceImage: { ...referenceImage, ...invalid } })).toThrow()
  })
})
