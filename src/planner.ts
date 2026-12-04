import { blankProject, createProject, defaultRoom, housingVariants, parseProject, plotBoundary, polygonArea, rectangleInPolygon, rotateRoom, uid, validPolygon, validateProject, type Furniture, type Opening, type Point, type Project, type ProjectInput, type Room, type SiteFeature, type Wall } from './engine'

export interface PlanningInput extends ProjectInput { boundary?: Point[]; existing?: Project }
export interface ResolvedPlanningInput extends PlanningInput { dimensionNote?: string }
export interface Alternative { id: string; title: string; project: Project; score: number; metrics: { units: number; builtArea: number; freeArea: number }; assumptions: string[] }
type Rect = { x: number; y: number; width: number; depth: number }
type Candidate = { project: Project; title: string; family: string; assumptions: string[]; units: number }
const normalize = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
const overlaps = (a: Rect, b: Rect) => Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x) > 1e-6 && Math.min(a.y + a.depth, b.y + b.depth) - Math.max(a.y, b.y) > 1e-6
const op = (wall: Wall, offset: number, width = .9, window = false): Opening => ({ id: uid(), wall, offset, width, height: window ? 1 : 2.1, sill: window ? 1.1 : 0 })
const feature = (kind: SiteFeature['kind'], name: string, r: Rect): SiteFeature => ({ id: uid(), kind, name, ...r, level: 0 })
const round = (n: number) => Math.round(n * 100) / 100
const clone = (p: Project) => structuredClone(p)
const DIMENSION = '(\\d+(?:[.,]\\d+)?)\\s*(?:m(?:etros)?\\s*)?[x×]\\s*(\\d+(?:[.,]\\d+)?)'
/** Explicit parcel dimensions override form defaults; a drawn/existing parcel is never resized by prose. */
export function resolvePlanningInput(input: PlanningInput): ResolvedPlanningInput {
  const pattern = /\b(?:terreno|solar|lote)\s*(?:(?:es\s+de|de\s+medidas|con\s+medidas(?:\s+de)?|de|mide)\s*)?(\d+(?:[.,]\d+)?)\s*(?:m(?:etros)?\s*)?(?:x|×|por)\s*(\d+(?:[.,]\d+)?)(?:\s*m(?:etros)?)?\b/g
  const matches = [...normalize(input.description).matchAll(pattern)]
  if (!matches.length) return { ...input }
  const sizes = matches.map(match => [Number(match[1].replace(',', '.')), Number(match[2].replace(',', '.'))])
  const [width, depth] = sizes[0]
  if (sizes.some(size => Math.abs(size[0] - width) > 1e-6 || Math.abs(size[1] - depth) > 1e-6)) throw new Error('La descripción contiene medidas distintas para el terreno. Indica un solo frente y fondo antes de generar.')
  const fixed = [input.existing?.plot, input.boundary ? { width: input.width, depth: input.depth } : undefined]
  if (fixed.some(plot => plot && (Math.abs(width - plot.width) > 1e-6 || Math.abs(depth - plot.depth) > 1e-6))) throw new Error('Las medidas del terreno en la descripción contradicen el polígono o terreno existente. Corrige la descripción o edita el terreno explícitamente; el polígono no se reescala automáticamente.')
  const resolved = { ...input, width, depth }
  blankProject(resolved) // Apply the same finite dimension limits as every other entry point.
  return { ...resolved, dimensionNote: `Terreno interpretado de la descripción: ${width} × ${depth} m (frente × fondo). Estas dimensiones prevalecen sobre las medidas del formulario; las dimensiones de las unidades se interpretan por separado.` }
}
function sizeFor(description: string, noun: string, fallback: [number, number]): [number, number] {
  const match = normalize(description).match(new RegExp(`${noun}\\s*(?:de\\s*)?${DIMENSION}`))
  return match ? [Number(match[1].replace(',', '.')), Number(match[2].replace(',', '.'))] : fallback
}
function requestedCount(description: string, noun: string): number | undefined {
  const words: Record<string, number> = { un: 1, una: 1, uno: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7, ocho: 8, nueve: 9, diez: 10, doce: 12 }
  const match = normalize(description).match(new RegExp(`(?:^|\\s)(\\d+|${Object.keys(words).join('|')})\\s+${noun}\\b`))
  return match ? words[match[1]] ?? Number(match[1]) : undefined
}
function translate(p: Project, dx: number, dy: number): void {
  for (const object of [...p.rooms, ...p.furniture, ...(p.siteFeatures ?? [])]) { object.x += dx; object.y += dy }
}
function rotateLayout(p: Project, oldDepth: number): void {
  p.rooms = p.rooms.map(r => ({ ...rotateRoom(r), x: oldDepth - r.y - r.depth, y: r.x }))
  p.furniture = p.furniture.map(f => {
    const cx = oldDepth - f.y - f.depth / 2, cy = f.x + f.width / 2
    return { ...f, x: cx - f.width / 2, y: cy - f.depth / 2, rotation: (f.rotation + 90) % 360 }
  })
  p.siteFeatures = p.siteFeatures?.map(s => ({ ...s, x: oldDepth - s.y - s.depth, y: s.x, width: s.depth, depth: s.width }))
}
function inside(p: Project): boolean {
  const boundary = plotBoundary(p.plot)
  return p.rooms.every(r => rectangleInPolygon(r, boundary, .06)) && (p.siteFeatures ?? []).every(s => rectangleInPolygon(s, boundary))
}
function freshRoom(room: Room): Room { return { ...room, id: uid(), doors: room.doors.map(o => ({ ...o, id: uid() })), windows: room.windows.map(o => ({ ...o, id: uid() })) } }
function footprintArea(rooms: Room[]): number {
  const xs = [...new Set(rooms.flatMap(r => [r.x, r.x + r.width]))].sort((a, b) => a - b)
  let area = 0
  for (let i = 0; i + 1 < xs.length; i++) {
    const x = (xs[i] + xs[i + 1]) / 2
    const intervals = rooms.filter(r => r.x < x && r.x + r.width > x).map(r => [r.y, r.y + r.depth]).sort((a, b) => a[0] - b[0])
    let start = 0, end = 0, total = 0
    for (const [a, b] of intervals) { if (a > end) { total += end - start; start = a; end = b } else end = Math.max(end, b) }
    total += end - start; area += (xs[i + 1] - xs[i]) * total
  }
  return area
}

/** Place/reposition windows only on a free exterior face within the actual parcel. This is not a ventilation-code calculation. */
export function improveVentilation(project: Project): Project {
  const p = clone(project), boundary = plotBoundary(p.plot)
  if (!validPolygon(boundary, p.plot.width, p.plot.depth)) throw new Error('Corrige el polígono del terreno antes de mejorar las ventanas.')
  let unresolved = 0, changed = 0
  for (const room of p.rooms) {
    if (/circulaci|acceso|pasillo/i.test(room.name)) continue
    const free = (o: Opening): boolean => {
      const length = o.wall === 'north' || o.wall === 'south' ? room.width : room.depth
      if (![o.offset, o.width, o.sill, o.height].every(Number.isFinite) || o.offset < .1 || o.width <= 0 || o.offset + o.width > length - .1 + 1e-6 || o.sill < 0 || o.sill + o.height > room.height) return false
      if (room.doors.some(d => d.wall === o.wall && Math.min(d.offset + d.width, o.offset + o.width) > Math.max(d.offset, o.offset) && Math.min(d.sill + d.height, o.sill + o.height) > Math.max(d.sill, o.sill))) return false
      const strip: Rect = o.wall === 'north' ? { x: room.x + o.offset, y: room.y - .18, width: o.width, depth: .12 } : o.wall === 'south' ? { x: room.x + o.offset, y: room.y + room.depth + .06, width: o.width, depth: .12 } : o.wall === 'west' ? { x: room.x - .18, y: room.y + o.offset, width: .12, depth: o.width } : { x: room.x + room.width + .06, y: room.y + o.offset, width: .12, depth: o.width }
      return rectangleInPolygon(strip, boundary) && !p.rooms.some(other => other.id !== room.id && other.level === room.level && overlaps(strip, { x: other.x - .06, y: other.y - .06, width: other.width + .12, depth: other.depth + .12 }))
    }
    const original = JSON.stringify(room.windows)
    room.windows = room.windows.filter(free).filter((w, i, all) => !all.slice(0, i).some(other => other.wall === w.wall && Math.min(w.offset + w.width, other.offset + other.width) > Math.max(w.offset, other.offset))).slice(0, 2)
    for (const wall of ['north', 'south', 'west', 'east'] as Wall[]) {
      if (room.windows.length >= 2 || room.windows.some(o => o.wall === wall)) continue
      const length = wall === 'north' || wall === 'south' ? room.width : room.depth
      const width = Math.min(1.2, length - .4)
      if (width < .4 || room.height < 2.2) continue
      for (const offset of [(length - width) / 2, .2, length - width - .2]) {
        const window = op(wall, offset, width, true)
        if (free(window)) { room.windows.push(window); break }
      }
    }
    if (!room.windows.length) unresolved++
    if (original !== JSON.stringify(room.windows)) changed++
  }
  p.updatedAt = new Date().toISOString()
  p.notes = [...p.notes.filter(n => !n.startsWith('Revisión de ventanas:')), `Revisión de ventanas: ${changed} espacios actualizados; ${unresolved} sin una cara exterior libre comprobable. Solo se comprueba geometría local, no caudal, ventilación cruzada, iluminación normativa ni autorización de abrir sobre colindancias.`]
  return p
}

function apartmentCandidates(input: PlanningInput, boundary: Point[]): Candidate[] {
  const [uw, ud] = sizeFor(input.description, '(?:departamentos?|apartamentos?)', [4, 7])
  if (uw < 3 || ud < 4 || uw > 100 || ud > 100) return []
  const required = requestedCount(input.description, '(?:departamentos?|apartamentos?)')
  if (required !== undefined && (required < 1 || required > 64)) return []
  const unitSource = createProject({ name: 'Módulo', category: 'Departamentos', description: `Departamentos de ${uw} x ${ud}`, width: uw, depth: ud + 1.2 })
  const sourceRooms = unitSource.rooms.filter(r => !r.name.includes('Acceso'))
  if (sourceRooms.length !== 3) return []
  const candidates: Candidate[] = []
  for (const rotated of [false, true]) {
    const W = rotated ? input.depth : input.width, D = rotated ? input.width : input.depth
    const maxColumns = Math.min(8, Math.floor((W - .4 - 1.2) / uw))
    const patterns: Array<'gallery' | 'courtyard'> = /patio/.test(normalize(input.description)) ? ['courtyard'] : ['gallery', 'courtyard']
    for (const pattern of patterns) for (const gap of pattern === 'gallery' ? [1.2] : [2.4, 3.2]) {
      const rows = pattern === 'gallery' ? Math.min(4, Math.floor((D - .4) / (ud + gap))) : 2
      if (rows < 1 || (pattern === 'courtyard' && 2 * ud + gap + .4 > D)) continue
      const depth = pattern === 'gallery' ? rows * (ud + gap) : 2 * ud + gap
      for (let columns = maxColumns; columns >= Math.max(1, maxColumns - 3); columns--) {
        const width = 1.2 + columns * uw, count = columns * rows
        if (required && count < required) continue
        for (const xFactor of [0, .5, 1]) for (const yFactor of [0, .5, 1]) {
          const p = blankProject(input); p.siteFeatures = []; p.plot.vertices = boundary.map(v => ({ ...v }))
          const dx = .2 + Math.max(0, W - .4 - width) * xFactor, dy = .2 + Math.max(0, D - .4 - depth) * yFactor
          p.siteFeatures.push(feature('courtyard', 'Acceso peatonal común', { x: 0, y: 0, width: 1.2, depth }))
          if (pattern === 'courtyard') p.siteFeatures.push(feature('courtyard', 'Patio central abierto', { x: 1.2, y: ud, width: columns * uw, depth: gap }))
          else for (let row = 0; row < rows; row++) p.siteFeatures.push(feature('courtyard', `Paso abierto ${row + 1}`, { x: 1.2, y: row * (ud + gap) + ud, width: columns * uw, depth: gap }))
          let n = 0
          for (let row = 0; row < rows; row++) for (let col = 0; col < columns; col++) {
            if (required && n >= required) continue
            n++
            const ux = 1.2 + col * uw, uy = pattern === 'gallery' ? row * (ud + gap) : row === 0 ? 0 : ud + gap
            const turn = pattern === 'courtyard' && row === 1
            for (const room of sourceRooms) {
              const r = freshRoom(room)
              const placed = turn ? { ...rotateRoom(rotateRoom(r)), x: uw - r.x - r.width, y: ud - r.y - r.depth } : r
              p.rooms.push({ ...placed, x: placed.x + ux, y: placed.y + uy, name: `${room.name.replace(/\s\d+$/, '')} ${n}`, material: 'plaster' })
            }
            for (const f of unitSource.furniture) p.furniture.push({ ...f, id: uid(), x: ux + (turn ? uw - f.x - f.width : f.x), y: uy + (turn ? ud - f.y - f.depth : f.y), rotation: turn ? 180 : 0, kind: 'block' })
          }
          translate(p, dx, dy)
          if (rotated) rotateLayout(p, D)
          if (!inside(p)) continue
          candidates.push({ project: p, units: n, family: rotated ? 'rotated' : pattern, title: pattern === 'courtyard' ? `Patio central · ${n} departamentos` : `${rotated ? 'Eje transversal' : 'Acceso lateral'} · ${n} departamentos`, assumptions: [`Unidades de ${uw} × ${ud} m entre ejes; ${n} unidades completas con baño y cocina.`, `Búsqueda acotada de columnas, filas, dos ejes y traslaciones. Paso común de 1.2 m entre ejes${pattern === 'courtyard' ? ` y patio abierto de ${gap} m` : ''}; no son mínimos normativos.`, 'No se demuestra un máximo global. El acceso a vía pública y la ventilación reglamentaria requieren verificación.'] })
        }
      }
    }
  }
  return candidates
}

function commercialCandidates(input: PlanningInput, boundary: Point[]): Candidate[] {
  const explicitSize = sizeFor(input.description, 'local(?:es)?(?: comerciales?)?', [4, 6])
  const required = requestedCount(input.description, 'local(?:es)?'), requestedParking = requestedCount(input.description, '(?:cajones?|estacionamientos?|autos?)')
  if ((required !== undefined && (required < 1 || required > 20)) || (requestedParking !== undefined && (requestedParking < 1 || requestedParking > 40))) return []
  const [unitWidth, unitDepth] = explicitSize
  if (unitWidth < 3 || unitDepth < 4 || unitWidth > 100 || unitDepth > 100) return []
  const result: Candidate[] = []
  for (const rotated of [false, true]) {
    const W = rotated ? input.depth : input.width, D = rotated ? input.width : input.depth
    const max = Math.min(10, Math.floor((W - 1.6) / unitWidth)), depth = unitDepth + 1.2 + 5 + 5
    if (depth + .4 > D) continue
    for (let units = max; units >= Math.max(1, required ?? max - 2); units--) {
      if (required && units !== required) continue
      const parkCount = requestedParking ?? units, frontage = Math.max(units * unitWidth, parkCount * 2.5), width = frontage + 1.2
      if (width + .4 > W) continue
      for (const center of [0, .5, 1]) {
        const p = blankProject(input); p.plot.vertices = boundary.map(v => ({ ...v })); p.siteFeatures = []
        for (let i = 0; i < units; i++) {
          const x = 1.2 + i * unitWidth, serviceDepth = 1.8, mainDepth = unitDepth - serviceDepth
          const main: Room = { ...defaultRoom(x, serviceDepth), name: `Local ${i + 1}`, width: unitWidth, depth: mainDepth, color: '#d7c7af', material: 'brick', doors: [op('south', (unitWidth - 1.2) / 2, 1.2), op('north', .3, .8), op('north', 1.95, .8)], windows: [] }
          const bath: Room = { ...defaultRoom(x, 0), name: `Baño local ${i + 1}`, width: 1.6, depth: serviceDepth, doors: [op('south', .3, .8)], windows: [] }
          const storage: Room = { ...defaultRoom(x + 1.6, 0), name: `Almacén local ${i + 1}`, width: unitWidth - 1.6, depth: serviceDepth, doors: [op('south', .35, .8)], windows: [] }
          p.rooms.push(main, bath, storage)
        }
        p.siteFeatures.push(feature('courtyard', 'Paso peatonal lateral', { x: 0, y: 0, width: 1.2, depth: unitDepth + 6.2 }), feature('courtyard', 'Andador frente a locales', { x: 1.2, y: unitDepth, width: frontage, depth: 1.2 }), feature('courtyard', 'Área de maniobras conceptual', { x: 0, y: unitDepth + 6.2, width, depth: 5 }))
        for (let i = 0; i < parkCount; i++) {
          const parking = feature('parking', `Cajón ${i + 1}`, { x: 1.2 + i * 2.5, y: unitDepth + 1.2, width: 2.5, depth: 5 })
          p.siteFeatures.push(parking)
          p.furniture.push({ id: uid(), name: `Auto ${i + 1}`, kind: 'car', x: parking.x + .35, y: parking.y + .4, width: 1.8, depth: 4.2, height: 1.5, rotation: 0, level: 0, color: '#738795' })
        }
        translate(p, .2 + (W - width - .4) * center, .2)
        if (rotated) rotateLayout(p, D)
        if (inside(p)) result.push({ project: p, units, title: `${units} locales · ${parkCount} cajones${rotated ? ' · eje transversal' : ''}`, family: rotated ? 'rotated' : 'commercial', assumptions: [`Cada local ocupa ${unitWidth} × ${unitDepth} m entre ejes e incluye baño y almacén.`, `Cajones de 2.5 × 5 m y franja de maniobras de 5 m son supuestos editables; no se ha calculado radio de giro, accesibilidad, dotación reglamentaria ni acceso autorizado a la calle.`, 'Estacionamiento, andadores y maniobras se reservan como espacios sin edificación y se validan contra el polígono real.'] })
      }
    }
  }
  return result
}

function houseCandidates(input: PlanningInput, boundary: Point[], upper = false): Candidate[] {
  const program = input.description.replace(/ampliaci[oó]n|planta alta|segundo piso/gi, '')
  const variants = housingVariants({ ...input, category: 'Casas', description: program })
  const result: Candidate[] = []
  for (const variant of variants) {
    const minX = Math.min(...variant.rooms.map(r => r.x)), minY = Math.min(...variant.rooms.map(r => r.y)), width = Math.max(...variant.rooms.map(r => r.x + r.width)) - minX, depth = Math.max(...variant.rooms.map(r => r.y + r.depth)) - minY
    for (const x of [.2, Math.max(.2, (input.width - width) / 2)]) for (const y of [.2, Math.max(.2, (input.depth - depth) / 2)]) {
      let p = clone(variant); p.id = uid(); p.category = input.category; p.description = input.description; p.plot.vertices = boundary.map(v => ({ ...v }))
      translate(p, x - minX, y - minY)
      if (!inside(p)) continue
      const bedrooms = p.rooms.filter(r => r.name.startsWith('Recámara')).length, baths = p.rooms.filter(r => r.name.startsWith('Baño')).length
      const assumptions = [...p.notes, 'La búsqueda evalúa particiones y posiciones de circulación, conservando todas las habitaciones del programa. Las formas rectangulares se comprueban dentro del polígono real, incluyendo espesor de muros.']
      if (upper) {
        if (!input.existing?.rooms.length) continue
        const existing = parseProject(input.existing), nextId = Math.max(...existing.levels.map(l => l.id)) + 1
        const elevation = Math.max(...existing.levels.map(l => l.elevation + Math.max(2.8, ...existing.rooms.filter(r => r.level === l.id).map(r => r.height)))) + .2
        const newRooms = p.rooms.map(r => ({ ...freshRoom(r), level: nextId }))
        const newFurniture = p.furniture.map(f => ({ ...f, id: uid(), level: nextId }))
        p = clone(existing); p.id = uid(); p.name = `${input.name} · ampliación`; p.category = input.category; p.plot.vertices = boundary.map(v => ({ ...v })); p.rooms.push(...newRooms); p.furniture.push(...newFurniture); p.levels.push({ id: nextId, name: 'Ampliación propuesta', elevation })
        const warning = 'PROPUESTA DE PLANTA ALTA: escalera y acceso vertical pendientes; no se ha comprobado estructura, cimentación, apoyos, voladizos ni capacidad de carga. No es una ampliación lista para construir.'
        const programWarning = `Programa provisional de ampliación: se propone una vivienda completa de ${bedrooms} recámaras, ${baths} baños, cocina, estancia-comedor y circulación. Las cantidades no especificadas usan supuestos de plantilla; confirma o modifica este programa, especialmente si solo quieres agregar un espacio.`
        assumptions.unshift(warning, programWarning); p.notes.push(warning, programWarning)
      }
      result.push({ project: p, units: 1, family: upper ? 'upper' : 'house', title: `${upper ? 'Planta alta propuesta' : 'Vivienda'} · ${bedrooms} recámaras · ${baths} baños`, assumptions })
    }
  }
  return result
}

/** Bounded geometric search. Scores rank only generated candidates, never certify compliance or a global optimum. */
export function generateAlternatives(input: PlanningInput): Alternative[] {
  const resolved = resolvePlanningInput(input)
  input = resolved
  blankProject(input)
  const boundary = input.boundary ?? input.existing?.plot.vertices ?? plotBoundary({ width: input.width, depth: input.depth })
  if (!validPolygon(boundary, input.width, input.depth)) throw new Error('El lote debe tener de 3 a 64 vértices ordenados, sin cruces, dentro del ancho y fondo indicados.')
  const category = normalize(input.category), description = normalize(input.description), text = `${category} ${description}`
  const classify = (value: string): 'upper' | 'commercial' | 'apartment' | 'house' | undefined => /ampliacion|planta alta|segundo piso/.test(value) ? 'upper' : /\b(?:local(?:es)?|comercial(?:es)?)\b/.test(value) ? 'commercial' : /departament|apartament/.test(value) ? 'apartment' : /casa|vivienda|recamara|dormitorio/.test(value) ? 'house' : undefined
  const kind = classify(description) ?? classify(category), upper = kind === 'upper'
  const unsupported = /oficinas?|consultorios?|industrial|bodegas?|hospital|escuela|hotel|fraccionamiento|duplex/
  if (unsupported.test(description) || (!classify(description) && unsupported.test(category)) || (!upper && /(?:dos|tres|[2-9])\s+(?:plantas|pisos|niveles)/.test(description || category))) return []
  if (/\b(?:local(?:es)?|comercial(?:es)?)\b/.test(description) && /recamara|dormitorio|vivienda|casa/.test(description)) return []
  if (kind === 'apartment' && /recamara|dormitorio|estacionamiento|cochera|alberca|piscina|(?:dos|tres|[2-9])\s+banos/.test(description)) return []
  if (/irregular|poligon/.test(text) && !input.boundary && !input.existing?.plot.vertices) throw new Error('Define los vértices reales del lote irregular; no se sustituye por un rectángulo.')
  const labels = { upper: 'Ampliaciones', commercial: 'Locales comerciales', apartment: 'Departamentos', house: 'Casas' }
  const planningInput = kind && classify(category) && classify(category) !== kind ? { ...input, category: labels[kind] } : input
  let candidates: Candidate[]
  if (upper) { if (!input.existing?.rooms.length) throw new Error('Abre el proyecto existente para proponer una ampliación sobre él.'); candidates = houseCandidates(planningInput, boundary, true) }
  else if (kind === 'apartment') candidates = apartmentCandidates(planningInput, boundary)
  else if (kind === 'commercial') candidates = commercialCandidates(planningInput, boundary)
  else if (kind === 'house') candidates = houseCandidates(planningInput, boundary)
  else return []
  const signatures = new Set<string>()
  const ranked = candidates.map(candidate => {
    const builtArea = candidate.project.rooms.reduce((sum, r) => sum + r.width * r.depth, 0), freeArea = Math.max(0, polygonArea(boundary) - footprintArea(candidate.project.rooms))
    const courtArea = (candidate.project.siteFeatures ?? []).filter(s => s.name.includes('Patio')).reduce((sum, s) => sum + s.width * s.depth, 0)
    return { ...candidate, metrics: { units: candidate.units, builtArea: round(builtArea), freeArea: round(freeArea) }, score: round(candidate.units * 10000 + freeArea * .1 + courtArea * .01) }
  }).sort((a, b) => b.score - a.score).filter(candidate => {
    const signature = JSON.stringify(candidate.project.rooms.map(r => [r.level, round(r.x), round(r.y), round(r.width), round(r.depth)]))
    if (signatures.has(signature)) return false
    signatures.add(signature); return true
  })
  const chosen: typeof ranked = []
  for (const family of [...new Set(ranked.map(c => c.family))]) { const candidate = ranked.find(c => c.family === family); if (candidate && chosen.length < 3) chosen.push(candidate) }
  for (const candidate of ranked) if (chosen.length < 3 && !chosen.includes(candidate)) chosen.push(candidate)
  const result: Alternative[] = []
  for (const candidate of [...chosen, ...ranked.filter(c => !chosen.includes(c)).slice(0, 12)]) {
    if (result.length >= 3) break
    let p: Project
    if (upper && input.existing) {
      const existingIds = new Set(input.existing.rooms.map(r => r.id)), addition = clone(candidate.project)
      addition.rooms = addition.rooms.filter(r => !existingIds.has(r.id))
      const improved = improveVentilation(addition), newRooms = new Map(improved.rooms.map(r => [r.id, r]))
      p = clone(candidate.project); p.rooms = p.rooms.map(r => newRooms.get(r.id) ?? r); p.notes.push(improved.notes.at(-1)!)
    } else p = improveVentilation(candidate.project)
    const issues = validateProject(p)
    if (issues.some(i => i.severity === 'error')) continue
    const assumptions = [...(resolved.dimensionNote ? [resolved.dimensionNote] : []), ...candidate.assumptions, `Comparación de ${ranked.length} candidatos geométricos distintos; puntuación heurística, no cumplimiento ni óptimo demostrado.`, 'Área construida = suma entre ejes de todas las plantas; área libre = terreno poligonal menos la unión de huellas edificadas, sin deducir estacionamiento descubierto.', ...issues.filter(i => i.severity === 'warning').map(i => i.message)]
    p.notes = [...new Set([...p.notes, ...assumptions])].slice(0, 100)
    // Rectangular lots retain the original optional-field JSON contract.
    if (!input.boundary && !input.existing?.plot.vertices) delete p.plot.vertices
    result.push({ id: uid(), title: candidate.title, project: p, score: candidate.score, metrics: candidate.metrics, assumptions })
  }
  return result.sort((a, b) => b.score - a.score)
}
