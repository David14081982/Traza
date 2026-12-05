import { parseRegulatoryEvidence, type RegulatoryEvidence } from './regulatoryEvidence'
import { architectureWallSegments, validateArchitecture, roomFromPolygon, simplePolygon } from './architecture'
import { parseBudget, type Budget } from './budgetSchema'

export type Wall = 'north' | 'south' | 'east' | 'west'
export interface Opening { id: string; wall: Wall; offset: number; width: number; height: number; sill: number; edge?: number }
export interface Point { x: number; y: number }
export interface Room { id: string; name: string; x: number; y: number; width: number; depth: number; height: number; level: number; color: string; doors: Opening[]; windows: Opening[]; material?: 'plaster' | 'brick' | 'concrete' | 'wood'; vertices?: Point[] }
export interface FreeWall { id: string; name: string; start: Point; end: Point; height: number; thickness: number; level: number; color: string; doors: Opening[]; windows: Opening[]; material?: Room['material'] }
export interface Stair { id: string; name: string; x: number; y: number; width: number; depth: number; rotation: number; fromLevel: number; toLevel: number; steps: number }
export interface Furniture { id: string; name: string; x: number; y: number; width: number; depth: number; height: number; rotation: number; level: number; color: string; kind?: 'block' | 'sofa' | 'bed' | 'table' | 'tree' | 'car' }
export interface SiteFeature { id: string; kind: 'courtyard' | 'parking' | 'landscape' | 'stair'; name: string; x: number; y: number; width: number; depth: number; level: number }
export interface Level { id: number; name: string; elevation: number }
export interface ReferenceImage { dataUrl: string; widthPx: number; heightPx: number; metersPerPixel: number; originX: number; originY: number }
export interface Project { id: string; name: string; category: string; createdAt: string; updatedAt: string; plot: { width: number; depth: number; vertices?: Point[] }; rooms: Room[]; furniture: Furniture[]; levels: Level[]; notes: string[]; description: string; referenceImage?: ReferenceImage; siteFeatures?: SiteFeature[]; regulatoryEvidence?: RegulatoryEvidence; freeWalls?: FreeWall[]; stairs?: Stair[]; budget?: Budget }
export interface Issue { id: string; severity: 'error' | 'warning' | 'info'; message: string; roomId?: string }
export interface WallSegment { id: string; roomId: string; x1: number; y1: number; x2: number; y2: number; bottom: number; height: number; level: number; thickness: number; color: string }
export interface ProjectInput { name: string; category: string; width: number; depth: number; description: string }
const EPS = 0.001
const WALL_THICKNESS = .12
const near = (a: number, b: number) => Math.abs(a - b) < EPS
export function polygonArea(vertices: Point[]): number { return Math.abs(vertices.reduce((sum, p, i) => { const q = vertices[(i + 1) % vertices.length]; return sum + p.x * q.y - q.x * p.y }, 0)) / 2 }
const cross = (a: Point, b: Point, c: Point) => (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x)
function onSegment(p: Point, a: Point, b: Point): boolean { return Math.abs(cross(a, b, p)) < 1e-8 && p.x >= Math.min(a.x, b.x) - 1e-8 && p.x <= Math.max(a.x, b.x) + 1e-8 && p.y >= Math.min(a.y, b.y) - 1e-8 && p.y <= Math.max(a.y, b.y) + 1e-8 }
export function pointInPolygon(p: Point, vertices: Point[]): boolean {
  let inside = false
  for (let i = 0, j = vertices.length - 1; i < vertices.length; j = i++) {
    const a = vertices[j], b = vertices[i]
    if (onSegment(p, a, b)) return true
    if ((a.y > p.y) !== (b.y > p.y) && p.x < (b.x - a.x) * (p.y - a.y) / (b.y - a.y) + a.x) inside = !inside
  }
  return inside
}
export function validPolygon(vertices: Point[], width: number, depth: number): boolean {
  if (vertices.length < 3 || vertices.length > 64 || vertices.some(p => !Number.isFinite(p.x) || !Number.isFinite(p.y) || p.x < 0 || p.y < 0 || p.x > width || p.y > depth) || polygonArea(vertices) < .01) return false
  for (let i = 0; i < vertices.length; i++) {
    const a = vertices[i], b = vertices[(i + 1) % vertices.length]
    if (Math.hypot(a.x - b.x, a.y - b.y) < 1e-6) return false
    for (let j = i + 1; j < vertices.length; j++) {
      if (j === i + 1 || (i === 0 && j === vertices.length - 1)) continue
      const c = vertices[j], d = vertices[(j + 1) % vertices.length]
      if ((cross(a, b, c) * cross(a, b, d) < 0 && cross(c, d, a) * cross(c, d, b) < 0) || onSegment(c, a, b) || onSegment(d, a, b) || onSegment(a, c, d) || onSegment(b, c, d)) return false
    }
  }
  return true
}
export function plotBoundary(plot: Project['plot']): Point[] { return plot.vertices ?? [{ x: 0, y: 0 }, { x: plot.width, y: 0 }, { x: plot.width, y: plot.depth }, { x: 0, y: plot.depth }] }
/** Exact axis-aligned containment: corners plus concave crossings; no bounding-box approximation. */
export function rectangleInPolygon(r: { x: number; y: number; width: number; depth: number }, vertices: Point[], margin = 0): boolean {
  const x = r.x - margin, y = r.y - margin, w = r.width + margin * 2, d = r.depth + margin * 2
  if (![x, y, w, d].every(Number.isFinite) || w <= 0 || d <= 0) return false
  const corners = [{ x, y }, { x: x + w, y }, { x: x + w, y: y + d }, { x, y: y + d }]
  if (corners.some(p => !pointInPolygon(p, vertices))) return false
  if (vertices.some(p => p.x > x + 1e-8 && p.x < x + w - 1e-8 && p.y > y + 1e-8 && p.y < y + d - 1e-8)) return false
  for (let i = 0; i < 4; i++) for (let j = 0; j < vertices.length; j++) {
    const a = corners[i], b = corners[(i + 1) % 4], c = vertices[j], e = vertices[(j + 1) % vertices.length]
    if (cross(a, b, c) * cross(a, b, e) < -1e-10 && cross(c, e, a) * cross(c, e, b) < -1e-10) return false
  }
  return true
}
export const uid = () => globalThis.crypto?.randomUUID?.() ?? `traza-${Date.now()}-${Math.random().toString(36).slice(2)}`
export const defaultRoom = (x = 0, y = 0, level = 0): Room => ({ id: uid(), name: 'Habitación', x, y, width: 3, depth: 3, height: 2.8, level, color: '#b4c8bd', doors: [{ id: uid(), wall: 'south', offset: 1, width: .9, height: 2.1, sill: 0 }], windows: [{ id: uid(), wall: 'north', offset: 1, width: 1, height: 1.1, sill: 1 }] })
/** Rotate a rectangular room clockwise about its center, preserving opening locations. */
export function rotateRoom(room: Room): Room {
  if (room.vertices) {
    const cx = room.x + room.width / 2, cy = room.y + room.depth / 2
    return roomFromPolygon(room, room.vertices.map(p => ({ x: cx - (p.y - cy), y: cy + (p.x - cx) })))
  }
  const walls: Record<Wall, Wall> = { north: 'east', east: 'south', south: 'west', west: 'north' }
  const turn = (o: Opening): Opening => ({ ...o, wall: walls[o.wall], offset: o.edge === undefined && (o.wall === 'east' || o.wall === 'west') ? room.depth - o.offset - o.width : o.offset, ...(o.edge === undefined ? {} : { edge: (o.edge + 1) % 4 }) })
  return { ...room, x: room.x + (room.width - room.depth) / 2, y: room.y + (room.depth - room.width) / 2, width: room.depth, depth: room.width, doors: room.doors.map(turn), windows: room.windows.map(turn) }
}
const opening = (wall: Wall, offset: number, width = .9, window = false): Opening => ({ id: uid(), wall, offset, width, height: window ? 1 : 2.1, sill: window ? 1.1 : 0 })
export function blankProject(input: ProjectInput): Project {
  if (![input.width, input.depth].every(n => Number.isFinite(n) && n >= 1 && n <= 1000)) throw new Error('El terreno debe medir entre 1 y 1000 metros por lado.')
  const now = new Date().toISOString()
  return { id: uid(), name: input.name.trim() || 'Mi proyecto', category: input.category, createdAt: now, updatedAt: now, plot: { width: input.width, depth: input.depth }, description: input.description, rooms: [], furniture: [], levels: [{ id: 0, name: 'Planta baja', elevation: 0 }], notes: [] }
}

/** Bounded housing templates: counts/dimensions are interpreted, arbitrary prose is not. */
function generateHouse(p: Project, input: ProjectInput, variant = 0): void {
  const text = input.description.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  const numberWords: Record<string, number> = { cero: 0, un: 1, una: 1, uno: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7, ocho: 8, nueve: 9, diez: 10, once: 11, doce: 12 }
  const quantity = `(-?\\d+(?:[.,]\\d+)?|${Object.keys(numberWords).join('|')})`
  const bedroomsWord = '(?:recamaras?|dormitorios?|habitaciones?)', bathsWord = 'banos?'
  const count = (noun: string, fallback: number) => {
    if (new RegExp(`\\bsin\\s+${noun}\\b`).test(text)) return { value: 0, explicit: true }
    const matches = [...text.matchAll(new RegExp(`(?:^|\\s)${quantity}\\s+${noun}\\b`, 'g'))]
    if (matches.length) return { value: matches.reduce((sum, m) => sum + (numberWords[m[1]] ?? Number(m[1].replace(',', '.'))), 0), explicit: true }
    return { value: new RegExp(`\\b${noun}\\b`).test(text) ? 1 : fallback, explicit: false }
  }
  const bedrooms = count(bedroomsWord, 2), baths = count(bathsWord, 1)
  const fail = (message: string) => { p.notes.push(`No se generó la vivienda: ${message}`) }
  if (!Number.isInteger(bedrooms.value) || !Number.isInteger(baths.value) || bedrooms.value < 0 || baths.value < 0 || bedrooms.value > 6 || baths.value > 4) {
    fail('este generador admite de 0 a 6 recámaras y de 0 a 4 baños, en cantidades enteras. Conserva tu programa y utiliza el editor para una alternativa.'); return
  }
  const unsupported = text.match(/\b(cochera|garaje|garage|estacionamiento|estudio|oficina|lavanderia|terraza|piscina|alberca|patio|jardin|sotano|escaleras?|doble altura|(?:dos|tres|[2-9])\s+(?:plantas|pisos|niveles)|bano privado|banos privados|bano en cada|medios? banos?|comedor separado|cocina abierta)\b/)
  if (unsupported) { fail(`el programa incluye «${unsupported[0]}», que no está resuelto por la plantilla local de una planta. No se omiten esos espacios; puedes trazarlos manualmente o usar una propuesta de IA configurada.`); return }
  const dimensions = (noun: string, defaults: [number, number]): [number, number] => {
    const match = text.match(new RegExp(`\\b${noun}\\s*(?:(?:cada una?\\s*)?(?:de|:)\\s*)?(\\d+(?:[.,]\\d+)?)\\s*(?:m(?:etros)?\\s*)?[x×]\\s*(\\d+(?:[.,]\\d+)?)`))
    return match ? [Number(match[1].replace(',', '.')), Number(match[2].replace(',', '.'))] : defaults
  }
  const bedSize = dimensions(bedroomsWord, [3, 3]), bathSize = dimensions(bathsWord, [1.8, 2.2]), kitchenSize = dimensions('cocina', [3, 2.4]), livingSize = dimensions('(?:sala|estancia|sala comedor)', [3.5, 3.4])
  const envelope = dimensions('(?:casa|vivienda|construccion)', [input.width, input.depth])
  const specs = [{ name: 'Estancia-comedor', size: livingSize, color: '#d8cbb6' }, { name: 'Cocina', size: kitchenSize, color: '#c7d3bd' }, ...Array.from({ length: bedrooms.value }, (_, i) => ({ name: `Recámara ${i + 1}`, size: bedSize, color: '#bcc8db' })), ...Array.from({ length: baths.value }, (_, i) => ({ name: `Baño ${i + 1}`, size: bathSize, color: '#b6cbd0' }))]
  if (specs.some(s => s.size.some(n => !Number.isFinite(n) || n < 1.2 || n > 100)) || envelope.some(n => !Number.isFinite(n) || n <= 0 || n > 1000)) {
    fail('las dimensiones solicitadas no permiten esta plantilla (lados de habitación entre 1.2 y 100 m). Es una limitación geométrica del generador, no una regla normativa.'); return
  }
  const margin = WALL_THICKNESS / 2, corridorWidth = 1.2
  const maxWidth = Math.min(input.width, envelope[0]) - WALL_THICKNESS, maxDepth = Math.min(input.depth, envelope[1]) - WALL_THICKNESS
  type Candidate = { mask: number; rotated: boolean; left: number; right: number; depth: number; width: number; score: number }
  let best: Candidate | undefined
  const viable: Candidate[] = []
  // At most 12 programmed rooms -> 8192 cheap candidates, including a global rotation.
  for (const rotated of [false, true]) for (let mask = 0; mask < 2 ** specs.length; mask++) {
    let left = 0, right = 0, leftDepth = 0, rightDepth = 0
    specs.forEach((s, i) => {
      if (mask & (1 << i)) { left = Math.max(left, s.size[0]); leftDepth += s.size[1] }
      else { right = Math.max(right, s.size[0]); rightDepth += s.size[1] }
    })
    const width = left + corridorWidth + right, depth = Math.max(leftDepth, rightDepth), score = width * depth + Math.abs(width - depth) * .01
    const candidate = { mask, rotated, left, right, width, depth, score }
    if ((rotated ? depth : width) <= maxWidth + EPS && (rotated ? width : depth) <= maxDepth + EPS) { if (!best || score < best.score) best = candidate; if (variant) viable.push(candidate) }
  }
  if (variant && viable.length) best = viable.sort((a, b) => a.score - b.score)[Math.min(variant, viable.length - 1)]
  if (!best) {
    fail(`no cabe el programa completo de ${bedrooms.value} recámaras, ${baths.value} baños, estancia-comedor, cocina y circulación en ${Math.min(input.width, envelope[0])} × ${Math.min(input.depth, envelope[1])} m, con los tamaños solicitados o de plantilla. Se probaron pasillos de uno y dos lados en dos orientaciones; esto no demuestra que otras distribuciones sean imposibles. Reduce el programa, amplía el terreno o dibuja otra solución.`); return
  }
  const chosen = best
  const hall: Room = { ...defaultRoom(chosen.left, 0), name: 'Circulación', width: corridorWidth, depth: chosen.depth, color: '#e0d9cc', doors: [opening('north', .15), opening('south', .15)], windows: [] }
  let leftY = 0, rightY = 0
  specs.forEach((spec, i) => {
    const left = Boolean(chosen.mask & (1 << i)), y = left ? leftY : rightY
    const [width, depth] = spec.size
    const doorOffset = (depth - .9) / 2, windowWidth = Math.min(1.2, depth - .4)
    const room: Room = { ...defaultRoom(left ? chosen.left - width : chosen.left + corridorWidth, y), name: spec.name, width, depth, color: spec.color, doors: [opening(left ? 'east' : 'west', doorOffset)], windows: [opening(left ? 'west' : 'east', (depth - windowWidth) / 2, windowWidth, true)] }
    hall.doors.push(opening(left ? 'west' : 'east', y + doorOffset))
    if (left) leftY += depth; else rightY += depth
    p.rooms.push(room)
  })
  p.rooms.push(hall)
  if (chosen.rotated) p.rooms = p.rooms.map(room => { const turned = rotateRoom(room); return { ...turned, x: chosen.depth - room.y - room.depth, y: room.x } })
  p.rooms = p.rooms.map(room => ({ ...room, x: room.x + margin, y: room.y + margin }))
  const kitchen = p.rooms.find(r => r.name === 'Cocina')!
  p.furniture.push({ id: uid(), name: 'Cocina integral', x: kitchen.x + .2, y: kitchen.y + .2, width: Math.min(1.8, kitchen.width - .4), depth: .55, height: .9, rotation: 0, level: 0, color: '#8d7560' })
  p.notes.push(`Programa local: ${bedrooms.value} recámaras, ${baths.value} baños, estancia-comedor y cocina conectados por circulación. ${bedrooms.explicit && baths.explicit ? 'Se respetaron las cantidades indicadas.' : 'Los tipos sin cantidad explícita usan valores de plantilla; comprueba el programa.'}`,
    `Plantilla de una planta: recámaras ${bedSize.join(' × ')} m, baños ${bathSize.join(' × ')} m, cocina ${kitchenSize.join(' × ')} m y estancia-comedor ${livingSize.join(' × ')} m; medidas entre ejes. Las dimensiones no indicadas son supuestos editables, no mínimos normativos. Circulación de 1.2 m entre ejes y margen exterior de muro de 0.06 m.`,
    'Se evaluaron distribuciones de pasillo en dos orientaciones; no se afirma optimización global. La plantilla solo interpreta cantidades y dimensiones de estos espacios. Orientación solar, relaciones especiales, ventilación reglamentaria y otras instrucciones requieren revisión.')
  if (envelope[0] !== input.width || envelope[1] !== input.depth) p.notes.push(`La dimensión de vivienda ${envelope.join(' × ')} m se utilizó como envolvente máxima, sin garantizar que toda su superficie quede construida.`)
}

/** Alternative feasible room partitions; used by the bounded geometric planner. */
export function housingVariants(input: ProjectInput): Project[] {
  const baseline = createProject(input)
  if (!baseline.rooms.length || /departament|apartament/i.test(`${input.category} ${input.description}`)) return baseline.rooms.length ? [baseline] : []
  return [baseline, ...[2, 6, 12].map(variant => { const p = blankProject(input); generateHouse(p, input, variant); return p }).filter(p => p.rooms.length)]
}

export function createProject(input: ProjectInput): Project {
  const p = blankProject(input)
  const text = `${input.category} ${input.description}`.toLowerCase()
  const normalizedCategory = input.category.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim()
  const normalizedProgram = input.description.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  const residential = /\b(casas?|viviendas?|residencial(?:es)?|cabanas?|departamentos?|apartamentos?)\b/
  const genericCategory = /^(?:(?:proyecto\s+)?personalizad[oa]s?|terrenos?(?:\s+pequenos)?|general|otro|sin categoria)?$/.test(normalizedCategory)
  const incompatibleCategory = /\b(comercial(?:es)?|oficinas?|consultorios?|bodegas?|industriales?|duplex|edificios|fraccionamientos?|conjuntos|remodelaciones?|ampliaciones?|interiores|patios?|jardines?|terrazas?|albercas?|recreativas?|irregulares|(?:dos|tres|[2-9])\s+(?:plantas|pisos|niveles))\b/.test(normalizedCategory)
  const incompatibleProgram = normalizedProgram.match(/\b(local(?:es)? comercial(?:es)?|comercios?|oficinas?|consultorios?|bodegas?|industriales?|restaurantes?|tiendas?|escuelas?|hospitales?|hoteles?|duplex|edificios|fraccionamientos?|(?:dos|tres|[2-9])\s+(?:plantas|pisos|niveles))\b/)
  const requestedResidence = residential.test(normalizedProgram) || /\b(recamara|recamaras|dormitorio|dormitorios)\b/.test(normalizedProgram)
  if (incompatibleCategory || incompatibleProgram || (!residential.test(normalizedCategory) && !(genericCategory && requestedResidence))) {
    p.notes.push(`No se generó una distribución: ${incompatibleProgram ? `el programa incluye «${incompatibleProgram[0]}»` : `la tipología «${input.category || 'sin categoría'}» no define una vivienda compatible`}. El generador local solo resuelve viviendas de una planta y departamentos con estancia, baño, cocina y acceso común. Las categorías personalizadas o de terrenos requieren una solicitud residencial explícita. Usa el editor en blanco para conservar otra tipología; no se sustituye por una vivienda.`)
    return p
  }
  const apartment = /departament|apartament/.test(text)
  if (apartment && /\b(recamara|recamaras|dormitorio|dormitorios|cochera|estacionamiento|patio|jardin|terraza|alberca|piscina|escaleras?)\b/.test(normalizedProgram)) {
    p.notes.push('No se generaron departamentos: el programa incluye espacios que la plantilla de estancia, baño, cocina y acceso común no resuelve. No se omiten recámaras independientes ni otros espacios solicitados; utiliza el editor en blanco para una distribución diferente.')
    return p
  }
  const sizePattern = /(\d+(?:[.,]\d+)?)\s*(?:m(?:etros)?\s*)?[x×]\s*(\d+(?:[.,]\d+)?)/gi
  const unitPhrase = input.description.match(/(?:departamentos?|apartamentos?)\s*(?:de\s*)?(\d+(?:[.,]\d+)?)\s*(?:m(?:etros)?\s*)?[x×]\s*(\d+(?:[.,]\d+)?)/i)
  const size = unitPhrase ?? [...input.description.matchAll(sizePattern)].at(-1)
  const uw = apartment && size ? Number(size[1].replace(',', '.')) : 4
  const ud = apartment && size ? Number(size[2].replace(',', '.')) : 7
  const corridor = 1.2
  const colors = ['#abc7b6', '#bcc8db', '#dbcbb1', '#cdbbce', '#b6cbd0', '#d5c1b0']
  const addUnit = (x: number, y: number, w: number, d: number, entrance: 'north' | 'south', n: number) => {
    const bathW = Math.min(1.7, w * .42), serviceD = Math.min(2.4, d * .36)
    const serviceY = entrance === 'south' ? y : y + d - serviceD
    const mainY = entrance === 'south' ? y + serviceD : y
    const join: Wall = entrance === 'south' ? 'north' : 'south'
    const opposite: Wall = entrance === 'south' ? 'south' : 'north'
    const c = colors[(n - 1) % colors.length]
    const base = { height: 2.8, level: 0, color: c }
    const main: Room = { ...base, id: uid(), name: `${apartment ? 'Depto.' : 'Estancia'} ${n}`, x, y: mainY, width: w, depth: d - serviceD, doors: [opening(entrance, Math.max(.1, (w - .9) / 2)), opening(join, .35, .8), opening(join, bathW + .25, .8)], windows: [opening(entrance, .15, Math.min(.8, w * .2), true)] }
    const bath: Room = { ...base, id: uid(), name: `Baño ${n}`, x, y: serviceY, width: bathW, depth: serviceD, doors: [opening(opposite, .35, .8)], windows: [opening(join, .4, .6, true)] }
    const kitchen: Room = { ...base, id: uid(), name: `Cocina ${n}`, x: x + bathW, y: serviceY, width: w - bathW, depth: serviceD, doors: [opening(opposite, .25, .8)], windows: [opening(join, .25, Math.min(1, w - bathW - .5), true)] }
    p.rooms.push(main, bath, kitchen)
    p.furniture.push({ id: uid(), name: 'Cocina integral', x: kitchen.x + .15, y: kitchen.y + (entrance === 'south' ? .1 : serviceD - .65), width: Math.max(.6, kitchen.width - .3), depth: .55, height: .9, rotation: 0, level: 0, color: '#8d7560' })
  }
  if (apartment && uw >= 3 && ud >= 4 && uw <= input.width && ud + corridor <= input.depth) {
    const columns = Math.min(8, Math.floor(input.width / uw))
    const bands = Math.min(4, Math.floor(input.depth / (2 * ud + corridor)))
    let n = 0
    if (bands) {
      for (let b = 0; b < bands; b++) {
        const cy = b * (ud * 2 + corridor) + ud
        for (let col = 0; col < columns; col++) {
          addUnit(col * uw, cy - ud, uw, ud, 'south', ++n)
          addUnit(col * uw, cy + corridor, uw, ud, 'north', ++n)
        }
        p.rooms.push({ ...defaultRoom(0, cy), name: 'Acceso común abierto', width: columns * uw, depth: corridor, color: '#ddd8cb', doors: [opening('west', .15, .9), opening('east', .15, .9), ...Array.from({ length: columns }, (_, col) => [opening('north', col * uw + (uw - .9) / 2), opening('south', col * uw + (uw - .9) / 2)]).flat()], windows: Array.from({ length: columns }, (_, col) => [opening('north', col * uw + .15, Math.min(.8, uw * .2), true), opening('south', col * uw + .15, Math.min(.8, uw * .2), true)]).flat() })
      }
    } else {
      for (let col = 0; col < columns; col++) addUnit(col * uw, 0, uw, ud, 'south', ++n)
      p.rooms.push({ ...defaultRoom(0, ud), name: 'Acceso común abierto', width: columns * uw, depth: corridor, color: '#ddd8cb', doors: [opening('west', .15), opening('east', .15), ...Array.from({ length: columns }, (_, col) => opening('north', col * uw + (uw - .9) / 2))], windows: Array.from({ length: columns }, (_, col) => opening('north', col * uw + .15, Math.min(.8, uw * .2), true)) })
    }
    p.notes.push(`${n} unidades de ${uw} × ${ud} m con baño, cocina y paso común de ${corridor} m. Distribución determinista; no se demuestra un máximo global.`, 'Las ventanas hacia el paso común requieren revisar iluminación y ventilación con un profesional. El paso se propone abierto y no se representa una cubierta.')
  } else if (apartment && uw >= 3 && ud >= 4 && uw <= input.depth && ud + corridor <= input.width) {
    // Reuse the same deterministic layout on exchanged plot axes; the guarded call cannot recurse twice.
    const rotated = createProject({ ...input, width: input.depth, depth: input.width })
    p.rooms = rotated.rooms.map(room => ({ ...rotateRoom(room), x: input.width - room.y - room.depth, y: room.x }))
    p.furniture = rotated.furniture.map(furniture => ({ ...furniture, x: input.width - furniture.y - furniture.depth, y: furniture.x, width: furniture.depth, depth: furniture.width }))
    p.notes.push(`El esquema de ${uw} × ${ud} m no cabe en la orientación inicial; se giró toda la distribución 90° para ajustarla al terreno.`, ...rotated.notes)
  } else if (apartment) {
    p.notes.push(`No cabe una unidad de ${uw} × ${ud} m más el paso común de ${corridor} m en las dos orientaciones evaluadas, o sus dimensiones no permiten esta plantilla. No se demuestra imposibilidad de otros esquemas; amplía el terreno, cambia las dimensiones o dibuja una alternativa.`)
  } else {
    generateHouse(p, input)
  }
  p.notes.push('Anteproyecto geométrico en metros. No verifica normativa, estructura, instalaciones, accesibilidad reglamentaria ni permisos.')
  return p
}

type Boundary = { room: Room; wall: Wall; axis: 'x' | 'y'; coordinate: number; start: number; end: number }
function boundaries(r: Room): Boundary[] {
  return [{ room: r, wall: 'north', axis: 'x', coordinate: r.y, start: r.x, end: r.x + r.width }, { room: r, wall: 'south', axis: 'x', coordinate: r.y + r.depth, start: r.x, end: r.x + r.width }, { room: r, wall: 'west', axis: 'y', coordinate: r.x, start: r.y, end: r.y + r.depth }, { room: r, wall: 'east', axis: 'y', coordinate: r.x + r.width, start: r.y, end: r.y + r.depth }]
}
function validOpening(room: Room, o: Opening, door: boolean): boolean {
  const length = o.wall === 'north' || o.wall === 'south' ? room.width : room.depth
  return ['north', 'south', 'east', 'west'].includes(o.wall) && [o.offset, o.width, o.height, o.sill, length, room.height].every(Number.isFinite) && o.offset >= 0 && o.width > 0 && o.height > 0 && o.sill >= 0 && o.offset + o.width <= length + EPS && o.sill + o.height <= room.height + EPS && (!door || near(o.sill, 0))
}
/** Shared wall geometry for SVG and WebGL. Window/door voids have no solid boxes. Heights are relative to the named level. */
export function getWallSegments(p: Project): WallSegment[] {
  if (p.rooms.some(r => r.vertices || [...r.doors, ...r.windows].some(o => o.edge !== undefined)) || p.freeWalls?.length) return architectureWallSegments(p)
  const groups = new Map<string, Boundary[]>()
  for (const r of p.rooms) {
    if (![r.x, r.y, r.width, r.depth, r.height].every(Number.isFinite) || r.width <= 0 || r.depth <= 0 || r.height <= 0) continue
    for (const b of boundaries(r)) { const key = `${r.level}:${b.axis}:${b.coordinate.toFixed(4)}`; groups.set(key, [...(groups.get(key) ?? []), b]) }
  }
  const result: WallSegment[] = []
  for (const [key, bs] of groups) {
    const xs = new Set<number>()
    for (const b of bs) {
      xs.add(b.start); xs.add(b.end)
      for (const o of [...b.room.doors, ...b.room.windows].filter(o => o.wall === b.wall)) {
        xs.add(Math.max(b.start, Math.min(b.end, b.start + o.offset))); xs.add(Math.max(b.start, Math.min(b.end, b.start + o.offset + o.width)))
      }
    }
    const xx = [...xs].sort((a, b) => a - b)
    for (let i = 0; i < xx.length - 1; i++) {
      const mid = (xx[i] + xx[i + 1]) / 2
      const active = bs.filter(b => mid > b.start - EPS && mid < b.end + EPS)
      const zs = new Set<number>([0])
      for (const b of active) {
        zs.add(b.room.height)
        for (const o of [...b.room.doors, ...b.room.windows].filter(o => o.wall === b.wall && mid > b.start + o.offset && mid < b.start + o.offset + o.width)) { zs.add(Math.max(0, Math.min(b.room.height, o.sill))); zs.add(Math.max(0, Math.min(b.room.height, o.sill + o.height))) }
      }
      const zz = [...zs].sort((a, b) => a - b)
      for (let j = 0; j < zz.length - 1; j++) {
      const z = (zz[j] + zz[j + 1]) / 2
      const solid = active.find(b => z < b.room.height && ![...b.room.doors, ...b.room.windows].some(o => o.wall === b.wall && mid > b.start + o.offset && mid < b.start + o.offset + o.width && z > o.sill && z < o.sill + o.height))
      if (!solid || xx[i + 1] - xx[i] < EPS || zz[j + 1] - zz[j] < EPS) continue
      result.push({ id: `${key}:${i}:${j}`, roomId: solid.room.id, x1: solid.axis === 'x' ? xx[i] : solid.coordinate, y1: solid.axis === 'x' ? solid.coordinate : xx[i], x2: solid.axis === 'x' ? xx[i + 1] : solid.coordinate, y2: solid.axis === 'x' ? solid.coordinate : xx[i + 1], bottom: zz[j], height: zz[j + 1] - zz[j], level: solid.room.level, thickness: WALL_THICKNESS, color: solid.room.color })
      }
    }
  }
  return result
}

export function validateProject(p: Project): Issue[] {
  if (p.rooms.some(r => r.vertices || [...r.doors, ...r.windows].some(o => o.edge !== undefined)) || p.freeWalls?.length || p.stairs?.length) return validateArchitecture(p)
  const issues: Issue[] = []
  const add = (severity: Issue['severity'], message: string, roomId?: string) => issues.push({ id: `issue-${issues.length}`, severity, message, roomId })
  if (![p.plot.width, p.plot.depth].every(n => Number.isFinite(n) && n > 0 && n <= 1000)) add('error', 'Dimensiones del terreno inválidas.')
  const boundary = plotBoundary(p.plot), boundaryValid = validPolygon(boundary, p.plot.width, p.plot.depth)
  if (!boundaryValid) add('error', 'Polígono del terreno inválido: debe ser simple, sin cruces y dentro de sus dimensiones.')
  const seen = new Set<string>()
  for (const item of [...p.rooms, ...p.furniture, ...(p.siteFeatures ?? [])]) { if (seen.has(item.id)) add('error', 'Hay identificadores de elementos duplicados.', item.id); seen.add(item.id) }
  const graph = new Map<string, Set<string>>(p.rooms.map(r => [r.id, new Set()]))
  const accessible = new Set<string>()
  const levelIds = new Set(p.levels.map(l => l.id))
  const wallSegments = getWallSegments(p)
  const exteriorMaps = new Map<number, { xs: number[]; ys: number[]; columns: number; reached: Uint8Array }>()
  const connectsOutside = (room: Room, door: Opening): boolean => {
    if (![p.plot.width, p.plot.depth].every(n => Number.isFinite(n) && n > 0)) return false
    let map = exteriorMaps.get(room.level)
    if (!map) {
      const rooms = p.rooms.filter(r => r.level === room.level && [r.x, r.y, r.width, r.depth].every(Number.isFinite) && r.width > 0 && r.depth > 0)
      const clampX = (x: number) => Math.min(p.plot.width, Math.max(0, x)), clampY = (y: number) => Math.min(p.plot.depth, Math.max(0, y))
      const xs = [...new Set([0, p.plot.width, ...boundary.map(v => v.x), ...rooms.flatMap(r => [clampX(r.x), clampX(r.x + r.width)])])].sort((a, b) => a - b)
      const ys = [...new Set([0, p.plot.depth, ...boundary.map(v => v.y), ...rooms.flatMap(r => [clampY(r.y), clampY(r.y + r.depth)])])].sort((a, b) => a - b)
      const columns = xs.length - 1, rows = ys.length - 1, occupied = new Uint8Array(columns * rows), reached = new Uint8Array(columns * rows)
      for (const r of rooms) {
        const x1 = xs.indexOf(clampX(r.x)), x2 = xs.indexOf(clampX(r.x + r.width)), y1 = ys.indexOf(clampY(r.y)), y2 = ys.indexOf(clampY(r.y + r.depth))
        for (let y = y1; y < y2; y++) occupied.fill(1, y * columns + x1, y * columns + x2)
      }
      if (p.plot.vertices) for (let y = 0; y < rows; y++) for (let x = 0; x < columns; x++) if (!rectangleInPolygon({ x: xs[x], y: ys[y], width: xs[x + 1] - xs[x], depth: ys[y + 1] - ys[y] }, boundary)) occupied[y * columns + x] = 1
      const queue: number[] = []
      const visit = (index: number) => { if (!occupied[index] && !reached[index]) { reached[index] = 1; queue.push(index) } }
      for (let x = 0; x < columns; x++) { visit(x); visit((rows - 1) * columns + x) }
      for (let y = 0; y < rows; y++) { visit(y * columns); visit(y * columns + columns - 1) }
      for (let i = 0; i < queue.length; i++) {
        const cell = queue[i], x = cell % columns, y = Math.floor(cell / columns)
        if (x > 0) visit(cell - 1)
        if (x + 1 < columns) visit(cell + 1)
        if (y > 0) visit(cell - columns)
        if (y + 1 < rows) visit(cell + columns)
      }
      map = { xs, ys, columns, reached }; exteriorMaps.set(room.level, map)
    }
    const dx = door.wall === 'west' ? -1 : door.wall === 'east' ? 1 : 0, dy = door.wall === 'north' ? -1 : door.wall === 'south' ? 1 : 0
    const x = room.x + (dx ? dx > 0 ? room.width : 0 : door.offset + door.width / 2) + dx * EPS
    const y = room.y + (dy ? dy > 0 ? room.depth : 0 : door.offset + door.width / 2) + dy * EPS
    if (p.plot.vertices && !pointInPolygon({ x, y }, boundary)) return false
    if (x < 0 || y < 0 || x > p.plot.width || y > p.plot.depth) return true
    const col = map.xs.findIndex((v, i) => i < map!.xs.length - 1 && x >= v && x < map!.xs[i + 1])
    const row = map.ys.findIndex((v, i) => i < map!.ys.length - 1 && y >= v && y < map!.ys[i + 1])
    return col >= 0 && row >= 0 && Boolean(map.reached[row * map.columns + col])
  }
  for (const r of p.rooms) {
    if (![r.x, r.y, r.width, r.depth, r.height].every(Number.isFinite) || r.width <= 0 || r.depth <= 0 || r.height <= 0) { add('error', `${r.name}: dimensiones inválidas.`, r.id); continue }
    if (!levelIds.has(r.level)) add('error', `${r.name}: el nivel no existe.`, r.id)
    if (r.x < -EPS || r.y < -EPS || r.x + r.width > p.plot.width + EPS || r.y + r.depth > p.plot.depth + EPS) add('error', `${r.name}: está fuera del terreno.`, r.id)
    else if (r.x - WALL_THICKNESS / 2 < -EPS || r.y - WALL_THICKNESS / 2 < -EPS || r.x + r.width + WALL_THICKNESS / 2 > p.plot.width + EPS || r.y + r.depth + WALL_THICKNESS / 2 > p.plot.depth + EPS) add('warning', `${r.name}: el espesor físico del muro sale del terreno. Las medidas se toman entre ejes; el muro de 0.12 m se extiende 0.06 m a cada lado. Ajusta su posición o dimensión.`, r.id)
    if (p.plot.vertices && boundaryValid && !rectangleInPolygon(r, boundary)) add('error', `${r.name}: está fuera del polígono real del terreno.`, r.id)
    else if (p.plot.vertices && boundaryValid && !rectangleInPolygon(r, boundary, WALL_THICKNESS / 2)) add('warning', `${r.name}: el espesor físico del muro rebasa el polígono del terreno.`, r.id)
    if (!r.doors.length) add('warning', `${r.name}: no tiene puertas.`, r.id)
    if (!r.windows.length && !/acceso|pasillo|circulaci/i.test(r.name)) add('warning', `${r.name}: no tiene ventanas; revisar ventilación.`, r.id)
    const all = [...r.doors, ...r.windows]
    for (const o of all) {
      if (!validOpening(r, o, r.doors.includes(o))) add('error', `${r.name}: apertura fuera del muro o con dimensiones inválidas.`, r.id)
    }
    for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) if (all[i].wall === all[j].wall && Math.min(all[i].offset + all[i].width, all[j].offset + all[j].width) - Math.max(all[i].offset, all[j].offset) > EPS && Math.min(all[i].sill + all[i].height, all[j].sill + all[j].height) - Math.max(all[i].sill, all[j].sill) > EPS) add('error', `${r.name}: aperturas superpuestas.`, r.id)
    for (const door of r.doors) {
      if (!validOpening(r, door, true)) continue
      const b = boundaries(r).find(b => b.wall === door.wall)!
      const a = b.start + door.offset, end = a + door.width
      const neighbors = p.rooms.filter(other => other.id !== r.id && other.level === r.level).flatMap(other => boundaries(other)).filter(ob => ob.axis === b.axis && near(ob.coordinate, b.coordinate) && ob.wall !== b.wall && Math.min(ob.end, end) - Math.max(ob.start, a) > EPS)
      if (!neighbors.length) { if (connectsOutside(r, door)) accessible.add(r.id); continue }
      let matched = false
      for (const nb of neighbors) for (const otherDoor of nb.room.doors.filter(d => d.wall === nb.wall && validOpening(nb.room, d, true))) {
        const overlap = Math.min(end, nb.start + otherDoor.offset + otherDoor.width) - Math.max(a, nb.start + otherDoor.offset)
        if (overlap >= Math.min(door.width, otherDoor.width) - EPS && overlap > EPS) { graph.get(r.id)?.add(nb.room.id); matched = true }
      }
      if (!matched) add('error', `${r.name}: una puerta da contra el muro de otro espacio; alinea ambas aperturas.`, r.id)
    }
    for (const window of r.windows) {
      if (!validOpening(r, window, false)) continue
      const b = boundaries(r).find(b => b.wall === window.wall)!
      const start = b.start + window.offset, end = start + window.width
      const blocked = wallSegments.some(segment => {
        if (segment.level !== r.level || Math.min(segment.bottom + segment.height, window.sill + window.height) - Math.max(segment.bottom, window.sill) <= EPS) return false
        const sameWall = b.axis === 'x' ? near(segment.y1, b.coordinate) && near(segment.y2, b.coordinate) : near(segment.x1, b.coordinate) && near(segment.x2, b.coordinate)
        const s = b.axis === 'x' ? segment.x1 : segment.y1, e = b.axis === 'x' ? segment.x2 : segment.y2
        return sameWall && Math.min(e, end) - Math.max(s, start) > EPS
      })
      if (blocked) add('warning', `${r.name}: una ventana está bloqueada total o parcialmente por el muro contiguo. Alinea las aperturas; no se puede contar como ventilación libre.`, r.id)
    }
  }
  for (let i = 0; i < p.rooms.length; i++) for (let j = i + 1; j < p.rooms.length; j++) {
    const a = p.rooms[i], b = p.rooms[j]
    if (a.level === b.level && Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x) > EPS && Math.min(a.y + a.depth, b.y + b.depth) - Math.max(a.y, b.y) > EPS) add('error', `${a.name} y ${b.name} se superponen.`, a.id)
  }
  const queue = [...accessible]
  for (let i = 0; i < queue.length; i++) for (const next of graph.get(queue[i]) ?? []) if (!accessible.has(next)) { accessible.add(next); queue.push(next) }
  for (const r of p.rooms) if (!accessible.has(r.id)) add('warning', `${r.name}: sin conexión por puertas a un espacio exterior.`, r.id)
  if (p.levels.some(l => l.elevation > Math.min(...p.levels.map(level => level.elevation)) && p.rooms.some(r => r.level === l.id))) add('warning', 'Planta alta: acceso entre niveles, escalera, capacidad estructural y cimentación no verificados. Una reserva de escalera no demuestra una conexión ejecutable.')
  const overlap = (a: { x: number; y: number; width: number; depth: number }, b: { x: number; y: number; width: number; depth: number }) => Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x) > EPS && Math.min(a.y + a.depth, b.y + b.depth) - Math.max(a.y, b.y) > EPS
  for (const feature of p.siteFeatures ?? []) {
    if (![feature.x, feature.y, feature.width, feature.depth].every(Number.isFinite) || feature.width <= 0 || feature.depth <= 0 || !levelIds.has(feature.level)) add('error', `${feature.name}: espacio exterior con dimensiones o nivel inválidos.`)
    else if (!boundaryValid || !rectangleInPolygon(feature, boundary)) add('error', `${feature.name}: espacio exterior fuera del terreno real.`)
    for (const room of p.rooms) if (room.level === feature.level && overlap(feature, room)) add('error', `${feature.name} invade ${room.name}; el espacio libre no puede estar edificado.`, room.id)
  }
  for (let i = 0; i < (p.siteFeatures?.length ?? 0); i++) for (let j = i + 1; j < p.siteFeatures!.length; j++) {
    const a = p.siteFeatures![i], b = p.siteFeatures![j]
    if (a.level === b.level && overlap(a, b)) add('error', `${a.name} y ${b.name}: espacios exteriores superpuestos.`)
  }
  for (const f of p.furniture) {
    const theta = f.rotation * Math.PI / 180, w = Math.abs(f.width * Math.cos(theta)) + Math.abs(f.depth * Math.sin(theta)), d = Math.abs(f.width * Math.sin(theta)) + Math.abs(f.depth * Math.cos(theta)), cx = f.x + f.width / 2, cy = f.y + f.depth / 2
    if (![f.x, f.y, f.width, f.depth, f.height, f.rotation].every(Number.isFinite) || f.width <= 0 || f.depth <= 0 || f.height <= 0 || !levelIds.has(f.level)) add('error', `${f.name}: geometría o nivel inválido.`)
    else if (cx - w / 2 < -EPS || cy - d / 2 < -EPS || cx + w / 2 > p.plot.width + EPS || cy + d / 2 > p.plot.depth + EPS) add('error', `${f.name}: mobiliario fuera del terreno.`)
    else if (!p.rooms.some(r => r.level === f.level && cx - w / 2 >= r.x - EPS && cy - d / 2 >= r.y - EPS && cx + w / 2 <= r.x + r.width + EPS && cy + d / 2 <= r.y + r.depth + EPS) && !(p.siteFeatures ?? []).some(s => s.level === f.level && ((f.kind === 'car' && s.kind === 'parking') || (f.kind === 'tree' && s.kind === 'landscape')) && cx - w / 2 >= s.x - EPS && cy - d / 2 >= s.y - EPS && cx + w / 2 <= s.x + s.width + EPS && cy + d / 2 <= s.y + s.depth + EPS)) add('warning', `${f.name}: cruza muros o está fuera de una habitación.`)
    if (p.plot.vertices && boundaryValid && !rectangleInPolygon({ x: cx - w / 2, y: cy - d / 2, width: w, depth: d }, boundary)) add('error', `${f.name}: mobiliario fuera del polígono del terreno (envolvente de rotación).`)
  }
  const corners = (f: Furniture) => {
    const theta = f.rotation * Math.PI / 180, c = Math.cos(theta), s = Math.sin(theta), cx = f.x + f.width / 2, cy = f.y + f.depth / 2
    return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([sx, sy]) => ({ x: cx + sx * f.width / 2 * c - sy * f.depth / 2 * s, y: cy + sx * f.width / 2 * s + sy * f.depth / 2 * c }))
  }
  for (let i = 0; i < p.furniture.length; i++) for (let j = i + 1; j < p.furniture.length; j++) {
    const a = p.furniture[i], b = p.furniture[j]
    if (a.level !== b.level) continue
    const aa = corners(a), bb = corners(b)
    const axes = [...[aa, bb].flatMap(points => [0, 1].map(k => ({ x: points[k + 1].y - points[k].y, y: points[k].x - points[k + 1].x })))]
    const separated = axes.some(axis => {
      const length = Math.hypot(axis.x, axis.y)
      if (length < EPS) return true
      const project = (point: { x: number; y: number }) => (point.x * axis.x + point.y * axis.y) / length
      const ap = aa.map(project), bp = bb.map(project)
      return Math.min(Math.max(...ap), Math.max(...bp)) - Math.max(Math.min(...ap), Math.min(...bp)) <= EPS
    })
    if (!separated) add('warning', `${a.name} y ${b.name}: colisión entre mobiliario.`)
  }
  add('info', 'Comprobación geométrica preliminar. La conectividad comprueba puertas y salida a espacio libre del terreno; anchos de circulación, recorridos entre niveles y normativa requieren revisión profesional.')
  add('info', 'Convención dimensional: habitaciones y áreas se miden entre ejes de muros, no como medidas interiores libres. Los muros tienen 0.12 m de espesor centrado en sus ejes; el espacio útil y el ancho libre de paso son menores.')
  if (p.plot.vertices) add('info', 'En lotes poligonales, la conectividad usa celdas interiores conservadoras; un borde oblicuo puede requerir comprobar el recorrido manualmente. No se confirma acceso autorizado a vía pública.')
  return issues
}

/** Import boundary: reconstruct known fields only; reject malformed, unbounded and non-finite input. */
export function parseProject(value: unknown): Project {
  const object = (v: unknown): Record<string, unknown> => { if (!v || typeof v !== 'object' || Array.isArray(v)) throw new Error('Proyecto JSON inválido.'); return v as Record<string, unknown> }
  const str = (v: unknown, limit = 500): string => { if (typeof v !== 'string' || v.length > limit) throw new Error('Texto del proyecto inválido o demasiado largo.'); return v }
  const num = (v: unknown): number => { if (typeof v !== 'number' || !Number.isFinite(v) || Math.abs(v) > 1e6) throw new Error('Medida inválida en el proyecto.'); return v }
  const list = (v: unknown, max: number): unknown[] => { if (!Array.isArray(v) || v.length > max) throw new Error('Lista del proyecto inválida o demasiado grande.'); return v }
  const color = (v: unknown) => { const c = str(v, 32); if (!/^#[\da-f]{6}$/i.test(c)) throw new Error('Color inválido.'); return c }
  const enumeration = <T extends string>(v: unknown, allowed: readonly T[]): T => { if (typeof v !== 'string' || !allowed.includes(v as T)) throw new Error('Tipo o material del elemento inválido.'); return v as T }
  const openingFrom = (v: unknown): Opening => { const o = object(v); if (!['north', 'south', 'east', 'west'].includes(String(o.wall))) throw new Error('Muro de apertura inválido.'); const edge = o.edge === undefined ? undefined : num(o.edge); if (edge !== undefined && (!Number.isInteger(edge) || edge < 0 || edge > 63)) throw new Error('Arista de apertura inválida.'); return { id: str(o.id), wall: o.wall as Wall, offset: num(o.offset), width: num(o.width), height: num(o.height), sill: num(o.sill), ...(edge === undefined ? {} : { edge }) } }
  const raw = object(value), plot = object(raw.plot)
  const pointFrom = (v: unknown): Point => { const p = object(v); return { x: num(p.x), y: num(p.y) } }
  const rooms: Room[] = list(raw.rooms, 250).map(v => { const r = object(v); const room: Room = { id: str(r.id), name: str(r.name), x: num(r.x), y: num(r.y), width: num(r.width), depth: num(r.depth), height: num(r.height), level: num(r.level), color: color(r.color), doors: list(r.doors, 40).map(openingFrom), windows: list(r.windows, 40).map(openingFrom), ...(r.material !== undefined ? { material: enumeration(r.material, ['plaster', 'brick', 'concrete', 'wood'] as const) } : {}) }; if (r.vertices === undefined) return room; const vertices = list(r.vertices, 64).map(pointFrom); if (!simplePolygon(vertices)) throw new Error('Polígono de habitación inválido.'); return roomFromPolygon(room, vertices) })
  const furniture: Furniture[] = list(raw.furniture, 1000).map(v => { const f = object(v); return { id: str(f.id), name: str(f.name), x: num(f.x), y: num(f.y), width: num(f.width), depth: num(f.depth), height: num(f.height), rotation: num(f.rotation), level: num(f.level), color: color(f.color), ...(f.kind !== undefined ? { kind: enumeration(f.kind, ['block', 'sofa', 'bed', 'table', 'tree', 'car'] as const) } : {}) } })
  const levels = list(raw.levels, 20).map(v => { const l = object(v); return { id: num(l.id), name: str(l.name), elevation: num(l.elevation) } })
  if (!levels.length || new Set(levels.map(l => l.id)).size !== levels.length) throw new Error('Niveles inválidos o duplicados.')
  const p: Project = { id: str(raw.id), name: str(raw.name), category: str(raw.category), createdAt: str(raw.createdAt), updatedAt: str(raw.updatedAt), plot: { width: num(plot.width), depth: num(plot.depth) }, rooms, furniture, levels, notes: list(raw.notes, 100).map(v => str(v, 10000)), description: str(raw.description, 10000) }
  if (raw.freeWalls !== undefined) p.freeWalls = list(raw.freeWalls, 250).map(v => { const w = object(v); return { id: str(w.id), name: str(w.name), start: pointFrom(w.start), end: pointFrom(w.end), height: num(w.height), thickness: num(w.thickness), level: num(w.level), color: color(w.color), doors: list(w.doors, 40).map(openingFrom), windows: list(w.windows, 40).map(openingFrom), ...(w.material !== undefined ? { material: enumeration(w.material, ['plaster', 'brick', 'concrete', 'wood'] as const) } : {}) } })
  if (raw.stairs !== undefined) p.stairs = list(raw.stairs, 100).map(v => { const s = object(v), steps = num(s.steps); if (!Number.isInteger(steps) || steps < 2 || steps > 100) throw new Error('La escalera requiere de 2 a 100 contrahuellas enteras.'); return { id: str(s.id), name: str(s.name), x: num(s.x), y: num(s.y), width: num(s.width), depth: num(s.depth), rotation: num(s.rotation), fromLevel: num(s.fromLevel), toLevel: num(s.toLevel), steps } })
  if (raw.regulatoryEvidence !== undefined) { const evidence = parseRegulatoryEvidence(raw.regulatoryEvidence); if (evidence) p.regulatoryEvidence = evidence }
  if (raw.budget !== undefined) p.budget = parseBudget(raw.budget)
  if (plot.vertices !== undefined) {
    const vertices = list(plot.vertices, 64).map(value => { const point = object(value); return { x: num(point.x), y: num(point.y) } })
    if (!validPolygon(vertices, p.plot.width, p.plot.depth)) throw new Error('Polígono del terreno inválido: revisa cruces, vértices y dimensiones.')
    p.plot.vertices = vertices
  }
  if (raw.siteFeatures !== undefined) p.siteFeatures = list(raw.siteFeatures, 200).map(value => { const s = object(value); return { id: str(s.id), kind: enumeration(s.kind, ['courtyard', 'parking', 'landscape', 'stair'] as const), name: str(s.name), x: num(s.x), y: num(s.y), width: num(s.width), depth: num(s.depth), level: num(s.level) } })
  if (raw.referenceImage !== undefined) {
    const image = object(raw.referenceImage), dataUrl = str(image.dataUrl, 4 * 1024 * 1024)
    const match = dataUrl.match(/^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/]+={0,2})$/)
    if (!match || match[2].length % 4 !== 0) throw new Error('La referencia debe ser una imagen PNG, JPEG o WebP en base64 de hasta 4 MB.')
    const signature = atob(match[2].slice(0, 32))
    if ((match[1] === 'png' && !signature.startsWith('\x89PNG\r\n\x1a\n')) || (match[1] === 'jpeg' && !signature.startsWith('\xff\xd8\xff')) || (match[1] === 'webp' && !(signature.startsWith('RIFF') && signature.slice(8, 12) === 'WEBP'))) throw new Error('El contenido de la referencia no coincide con el formato de imagen declarado.')
    const ref: ReferenceImage = { dataUrl, widthPx: num(image.widthPx), heightPx: num(image.heightPx), metersPerPixel: num(image.metersPerPixel), originX: num(image.originX), originY: num(image.originY) }
    if (![ref.widthPx, ref.heightPx].every(n => Number.isInteger(n) && n >= 1 && n <= 16384) || ref.widthPx * ref.heightPx > 40_000_000 || ref.metersPerPixel < .000001 || ref.metersPerPixel > 1000 || ref.widthPx * ref.metersPerPixel > 10000 || ref.heightPx * ref.metersPerPixel > 10000 || ref.originX < 0 || ref.originY < 0 || ref.originX > ref.widthPx || ref.originY > ref.heightPx) throw new Error('Dimensiones, escala u origen de la referencia inválidos.')
    p.referenceImage = ref
  }
  if (p.plot.width < 1 || p.plot.depth < 1 || p.plot.width > 1000 || p.plot.depth > 1000) throw new Error('Terreno fuera del intervalo de 1–1000 metros.')
  const ids = [...rooms, ...furniture, ...rooms.flatMap(r => [...r.doors, ...r.windows]), ...(p.siteFeatures ?? []), ...(p.freeWalls ?? []), ...(p.freeWalls ?? []).flatMap(w => [...w.doors, ...w.windows]), ...(p.stairs ?? [])].map(x => x.id)
  if (new Set(ids).size !== ids.length || ids.some(id => !id.trim())) throw new Error('Identificadores de elementos vacíos o duplicados.')
  return p
}
