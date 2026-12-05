import clipping, { type MultiPolygon, type Polygon } from 'polygon-clipping'
import type { FreeWall, Furniture, Issue, Opening, Point, Project, Room, Stair, WallSegment } from './engine'

const E = 1e-7, AREA = 1e-5
// randomUUID only exists in secure contexts (HTTPS/localhost); LAN over HTTP needs the fallback.
const id = () => globalThis.crypto?.randomUUID?.() ?? `traza-${Date.now()}-${Math.random().toString(36).slice(2)}`
const cross = (a: Point, b: Point, c: Point) => (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x)
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y)
const signedArea = (p: Point[]) => p.reduce((sum, a, i) => { const b = p[(i + 1) % p.length]; return sum + a.x * b.y - b.x * a.y }, 0) / 2
const polygon = (p: Point[]): Polygon => [p.map(v => [v.x, v.y])]
const ringPoints = (p: number[][]): Point[] => p.slice(0, -1).map(([x, y]) => ({ x, y }))
const areaOf = (p: MultiPolygon) => p.reduce((total, rings) => total + rings.reduce((sum, ring, i) => sum + Math.abs(signedArea(ring.map(([x, y]) => ({ x, y })))) * (i ? -1 : 1), 0), 0)
const at = (a: Point, b: Point, t: number): Point => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t })
function on(p: Point, a: Point, b: Point) { return Math.abs(cross(a, b, p)) < E && p.x >= Math.min(a.x, b.x) - E && p.x <= Math.max(a.x, b.x) + E && p.y >= Math.min(a.y, b.y) - E && p.y <= Math.max(a.y, b.y) + E }
function intersects(a: Point, b: Point, c: Point, d: Point) { return (cross(a, b, c) * cross(a, b, d) < -E && cross(c, d, a) * cross(c, d, b) < -E) || on(a, c, d) || on(b, c, d) || on(c, a, b) || on(d, a, b) }
export function simplePolygon(p: Point[]): boolean {
  if (p.length < 3 || p.length > 64 || p.some(v => !Number.isFinite(v.x) || !Number.isFinite(v.y)) || Math.abs(signedArea(p)) < E) return false
  for (let i = 0; i < p.length; i++) {
    const a = p[i], b = p[(i + 1) % p.length], c = p[(i + 2) % p.length]
    if (distance(a, b) < E || (Math.abs(cross(a, b, c)) < E && on(c, a, b))) return false
    for (let j = i + 2; j < p.length; j++) if (!(i === 0 && j === p.length - 1) && intersects(a, b, p[j], p[(j + 1) % p.length])) return false
  }
  return true
}
export function containsPoint(p: Point, vertices: Point[]): boolean {
  let inside = false
  for (let i = 0, j = vertices.length - 1; i < vertices.length; j = i++) {
    const a = vertices[j], b = vertices[i]
    if (on(p, a, b)) return true
    if ((a.y > p.y) !== (b.y > p.y) && p.x < (b.x - a.x) * (p.y - a.y) / (b.y - a.y) + a.x) inside = !inside
  }
  return inside
}
export function roomPolygon(room: Pick<Room, 'x' | 'y' | 'width' | 'depth' | 'vertices'>): Point[] { return room.vertices?.map(p => ({ ...p })) ?? [{ x: room.x, y: room.y }, { x: room.x + room.width, y: room.y }, { x: room.x + room.width, y: room.y + room.depth }, { x: room.x, y: room.y + room.depth }] }
export function roomArea(room: Room): number { return Math.abs(signedArea(roomPolygon(room))) }
export function polygonWithin(inner: Point[], outer: Point[]): boolean { return simplePolygon(inner) && simplePolygon(outer) && areaOf(clipping.difference(polygon(inner), polygon(outer))) <= AREA }
export function polygonsOverlap(a: Point[], b: Point[]): boolean { return simplePolygon(a) && simplePolygon(b) && areaOf(clipping.intersection(polygon(a), polygon(b))) > AREA }
export function roomFromPolygon(room: Room, vertices: Point[]): Room {
  if (!simplePolygon(vertices) || Math.abs(signedArea(vertices)) < .01) throw new Error('El espacio necesita un polígono simple de 3 a 64 vértices, sin cruces ni aristas nulas y al menos 0.01 m².')
  const x = Math.min(...vertices.map(p => p.x)), y = Math.min(...vertices.map(p => p.y))
  return { ...room, x, y, width: Math.max(...vertices.map(p => p.x)) - x, depth: Math.max(...vertices.map(p => p.y)) - y, vertices: vertices.map(p => ({ ...p })) }
}
export function moveRoom(room: Room, x: number, y: number): Room { return room.vertices ? roomFromPolygon(room, room.vertices.map(p => ({ x: p.x + x - room.x, y: p.y + y - room.y }))) : { ...room, x, y } }
export function resizeRoom(room: Room, width: number, depth: number): Room {
  if (![width, depth].every(n => Number.isFinite(n) && n > 0)) throw new Error('Ancho y fondo deben ser positivos.')
  if (!room.vertices) return { ...room, width, depth }
  const updated = roomFromPolygon(room, room.vertices.map(p => ({ x: room.x + (p.x - room.x) * width / room.width, y: room.y + (p.y - room.y) * depth / room.depth })))
  // Keep openings proportional to their original edge, and let validation report dimensions that no longer fit.
  const scaleOpening = (o: Opening) => {
    const edge = o.edge ?? -1, a = room.vertices![edge], b = room.vertices![(edge + 1) % room.vertices!.length]
    return a && b ? { ...o, offset: o.offset * distance(updated.vertices![edge], updated.vertices![(edge + 1) % updated.vertices!.length]) / distance(a, b) } : o
  }
  return { ...updated, doors: room.doors.map(scaleOpening), windows: room.windows.map(scaleOpening) }
}
export interface Segment { start: Point; end: Point }
export function openingSegment(room: Room, o: Opening): Segment | undefined {
  if (o.edge !== undefined) {
    const vertices = roomPolygon(room)
    if (!Number.isInteger(o.edge) || o.edge < 0 || o.edge >= vertices.length) return undefined
    const start = vertices[o.edge], end = vertices[(o.edge + 1) % vertices.length], length = distance(start, end)
    return length > E ? { start: at(start, end, o.offset / length), end: at(start, end, (o.offset + o.width) / length) } : undefined
  }
  if (room.vertices) return undefined
  const horizontal = o.wall === 'north' || o.wall === 'south'
  const x = room.x + (horizontal ? o.offset : o.wall === 'east' ? room.width : 0), y = room.y + (horizontal ? o.wall === 'south' ? room.depth : 0 : o.offset)
  return { start: { x, y }, end: { x: x + (horizontal ? o.width : 0), y: y + (horizontal ? 0 : o.width) } }
}
export function freeWallOpeningSegment(wall: FreeWall, o: Opening): Segment | undefined {
  const length = distance(wall.start, wall.end)
  return length > E ? { start: at(wall.start, wall.end, o.offset / length), end: at(wall.start, wall.end, (o.offset + o.width) / length) } : undefined
}
export function validRoomOpening(room: Room, o: Opening, door: boolean): boolean {
  const vertices = roomPolygon(room), index = o.edge
  if (room.vertices && index === undefined) return false
  if (index !== undefined && (!Number.isInteger(index) || index < 0 || index >= vertices.length)) return false
  const length = index === undefined ? (o.wall === 'north' || o.wall === 'south' ? room.width : room.depth) : distance(vertices[index], vertices[(index + 1) % vertices.length])
  return validOpeningDimensions(o, length, room.height, door)
}
function validOpeningDimensions(o: Opening, length: number, height: number, door: boolean) { return [o.offset, o.width, o.height, o.sill, length, height].every(Number.isFinite) && o.offset >= 0 && o.width > 0 && o.height > 0 && o.sill >= 0 && o.offset + o.width <= length + E && o.sill + o.height <= height + E && (!door || o.sill < E) }
export function createFreeWall(start: Point, end: Point, level = 0): FreeWall { return { id: id(), name: 'Muro libre', start: { ...start }, end: { ...end }, level, height: 2.8, thickness: .12, color: '#cfc8ba', doors: [], windows: [] } }
export function wallFootprint(start: Point, end: Point, thickness: number, cap = 0): Point[] {
  const length = distance(start, end), ux = (end.x - start.x) / length, uy = (end.y - start.y) / length, nx = -uy * thickness / 2, ny = ux * thickness / 2
  const a = { x: start.x - ux * cap, y: start.y - uy * cap }, b = { x: end.x + ux * cap, y: end.y + uy * cap }
  return [{ x: a.x + nx, y: a.y + ny }, { x: b.x + nx, y: b.y + ny }, { x: b.x - nx, y: b.y - ny }, { x: a.x - nx, y: a.y - ny }]
}
type Source = Segment & { owner: string; height: number; thickness: number; level: number; color: string; openings: Array<Segment & { sill: number; height: number }> }
function wallSources(p: Project, doorsOnly = false): Source[] {
  const result: Source[] = []
  for (const room of p.rooms) {
    const vertices = roomPolygon(room)
    if (!simplePolygon(vertices) || !Number.isFinite(room.height) || room.height <= 0) continue
    for (let i = 0; i < vertices.length; i++) {
      const start = vertices[i], end = vertices[(i + 1) % vertices.length]
      const openings = [...room.doors, ...(doorsOnly ? [] : room.windows)].filter(o => validRoomOpening(room, o, room.doors.includes(o))).flatMap(o => { const s = openingSegment(room, o); return s && on(s.start, start, end) && on(s.end, start, end) ? [{ ...s, sill: o.sill, height: o.height }] : [] })
      result.push({ start, end, owner: room.id, height: room.height, thickness: .12, level: room.level, color: room.color, openings })
    }
  }
  for (const wall of p.freeWalls ?? []) {
    const length = distance(wall.start, wall.end)
    if (![length, wall.height, wall.thickness].every(n => Number.isFinite(n) && n > E)) continue
    const openings = [...wall.doors, ...(doorsOnly ? [] : wall.windows)].filter(o => validOpeningDimensions(o, length, wall.height, wall.doors.includes(o))).map(o => ({ ...freeWallOpeningSegment(wall, o)!, sill: o.sill, height: o.height }))
    result.push({ ...wall, owner: wall.id, openings })
  }
  return result
}
/** Union of solids on each supporting line: shared walls remain solid unless every coincident wall has the opening. */
export function architectureWallSegments(p: Project, doorsOnly = false): WallSegment[] {
  type Projected = Source & { from: number; to: number; holes: Array<{ from: number; to: number; sill: number; height: number }> }
  type Group = { ux: number; uy: number; c: number; sources: Projected[]; cuts: Set<number> }
  const groups = new Map<string, Group>(), sources = wallSources(p, doorsOnly)
  for (const s of sources) {
    const length = distance(s.start, s.end), direction = s.end.x - s.start.x < -E || (Math.abs(s.end.x - s.start.x) < E && s.end.y < s.start.y) ? -1 : 1
    const ux = direction * (s.end.x - s.start.x) / length, uy = direction * (s.end.y - s.start.y) / length, c = -uy * s.start.x + ux * s.start.y
    const key = `${s.level}:${ux.toFixed(7)}:${uy.toFixed(7)}:${c.toFixed(6)}`, dot = (v: Point) => v.x * ux + v.y * uy
    const from = Math.min(dot(s.start), dot(s.end)), to = Math.max(dot(s.start), dot(s.end))
    const holes = s.openings.map(o => ({ from: Math.min(dot(o.start), dot(o.end)), to: Math.max(dot(o.start), dot(o.end)), sill: o.sill, height: o.height }))
    const group = groups.get(key) ?? { ux, uy, c, sources: [], cuts: new Set<number>() }
    group.sources.push({ ...s, from, to, holes }); group.cuts.add(from); group.cuts.add(to)
    for (const h of holes) { group.cuts.add(h.from); group.cuts.add(h.to) }
    // A crossing is a real joint, including diagonals, and splits both supporting segments.
    for (const other of sources) if (other !== s && other.level === s.level) {
      const dx = other.end.x - other.start.x, dy = other.end.y - other.start.y, denominator = ux * dy - uy * dx
      if (Math.abs(denominator) < E) continue
      const ax = other.start.x - s.start.x, ay = other.start.y - s.start.y, t = (ax * dy - ay * dx) / denominator, u = (ax * uy - ay * ux) / denominator
      const point = { x: s.start.x + ux * t, y: s.start.y + uy * t }
      if (u >= -E && u <= 1 + E && on(point, s.start, s.end)) group.cuts.add(dot(point))
    }
    groups.set(key, group)
  }
  const result: WallSegment[] = []
  for (const [key, g] of groups) {
    const cuts = [...g.cuts].sort((a, b) => a - b)
    for (let i = 0; i + 1 < cuts.length; i++) {
      const a = cuts[i], b = cuts[i + 1], mid = (a + b) / 2
      if (b - a < E) continue
      const active = g.sources.filter(s => mid > s.from - E && mid < s.to + E)
      const heights = [...new Set([0, ...active.flatMap(s => [s.height, ...s.holes.filter(h => mid > h.from && mid < h.to).flatMap(h => [h.sill, h.sill + h.height])])])].sort((x, y) => x - y)
      for (let j = 0; j + 1 < heights.length; j++) {
        const z = (heights[j] + heights[j + 1]) / 2, solid = active.filter(s => z < s.height && !s.holes.some(h => mid > h.from && mid < h.to && z > h.sill && z < h.sill + h.height))
        if (!solid.length || heights[j + 1] - heights[j] < E) continue
        result.push({ id: `${key}:${i}:${j}`, roomId: solid[0].owner, x1: g.ux * a - g.uy * g.c, y1: g.uy * a + g.ux * g.c, x2: g.ux * b - g.uy * g.c, y2: g.uy * b + g.ux * g.c, bottom: heights[j], height: heights[j + 1] - heights[j], thickness: Math.max(...solid.map(s => s.thickness)), level: solid[0].level, color: solid[0].color })
      }
    }
  }
  return result
}
function rotatedRect(rect: { x: number; y: number; width: number; depth: number; rotation?: number }): Point[] {
  const cx = rect.x + rect.width / 2, cy = rect.y + rect.depth / 2, theta = (rect.rotation ?? 0) * Math.PI / 180, c = Math.cos(theta), s = Math.sin(theta)
  return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, y]) => ({ x: cx + x * rect.width / 2 * c - y * rect.depth / 2 * s, y: cy + x * rect.width / 2 * s + y * rect.depth / 2 * c }))
}
export function stairFootprint(stair: Stair): Point[] { return rotatedRect(stair) }
export interface StairStep { x: number; y: number; z: number; width: number; depth: number; height: number; rotation: number }
export function stairSteps(project: Project, stair: Stair): StairStep[] {
  const from = project.levels.find(l => l.id === stair.fromLevel), to = project.levels.find(l => l.id === stair.toLevel)
  if (!from || !to || to.elevation <= from.elevation || !Number.isInteger(stair.steps) || stair.steps < 2 || stair.steps > 100 || stair.width <= 0 || stair.depth <= 0) return []
  const c = Math.cos(stair.rotation * Math.PI / 180), s = Math.sin(stair.rotation * Math.PI / 180), cx = stair.x + stair.width / 2, cy = stair.y + stair.depth / 2
  return Array.from({ length: stair.steps }, (_, i) => { const y = -stair.depth / 2 + stair.depth * (i + .5) / stair.steps; return { x: cx - y * s, y: cy + y * c, z: from.elevation, width: stair.width, depth: stair.depth / stair.steps, height: (to.elevation - from.elevation) * (i + 1) / stair.steps, rotation: stair.rotation } })
}
function overlapLength(a: Segment, b: Segment): number {
  const length = distance(a.start, a.end)
  if (length < E || Math.abs(cross(a.start, a.end, b.start)) / length > 1e-5 || Math.abs(cross(a.start, a.end, b.end)) / length > 1e-5) return 0
  const project = (p: Point) => ((p.x - a.start.x) * (a.end.x - a.start.x) + (p.y - a.start.y) * (a.end.y - a.start.y)) / length
  const c = project(b.start), d = project(b.end)
  return Math.max(0, Math.min(length, Math.max(c, d)) - Math.max(0, Math.min(c, d)))
}
function remapOpenings(sources: Room[], target: Room): Pick<Room, 'doors' | 'windows'> {
  const vertices = roomPolygon(target), result: Pick<Room, 'doors' | 'windows'> = { doors: [], windows: [] }
  for (const source of sources) for (const kind of ['doors', 'windows'] as const) for (const o of source[kind]) {
    const segment = openingSegment(source, o)
    if (!segment) continue
    for (let edge = 0; edge < vertices.length; edge++) {
      const start = vertices[edge], end = vertices[(edge + 1) % vertices.length]
      if (on(segment.start, start, end) && on(segment.end, start, end)) {
        const mapped = { ...o, edge, offset: Math.min(distance(start, segment.start), distance(start, segment.end)) }
        if (!result[kind].some(other => other.edge === edge && Math.abs(other.offset - mapped.offset) < E && Math.abs(other.width - mapped.width) < E)) result[kind].push(mapped)
        break
      }
    }
  }
  return result
}
/** Split by a directed infinite line; only two simple, hole-free parts are accepted. */
export function splitRoom(project: Project, roomId: string, start: Point, end: Point): Project {
  const source = project.rooms.find(r => r.id === roomId)
  if (!source || distance(start, end) < .01) throw new Error('Selecciona un espacio y dos puntos distintos para dividir.')
  const vertices = roomPolygon(source), extent = Math.max(project.plot.width, project.plot.depth, ...vertices.flatMap(p => [Math.abs(p.x), Math.abs(p.y)])) * 8 + 100
  const length = distance(start, end), ux = (end.x - start.x) / length, uy = (end.y - start.y) / length, a = { x: start.x - ux * extent, y: start.y - uy * extent }, b = { x: start.x + ux * extent, y: start.y + uy * extent }
  const clips = [1, -1].map(sign => polygon([a, b, { x: b.x - uy * extent * sign, y: b.y + ux * extent * sign }, { x: a.x - uy * extent * sign, y: a.y + ux * extent * sign }]))
  const halves = clips.map(clip => clipping.intersection(polygon(vertices), clip))
  if (halves.some(parts => parts.length !== 1 || parts[0].length !== 1 || areaOf(parts) < .25)) throw new Error('El corte debe producir dos espacios simples de al menos 0.25 m²; no admite partes desconectadas ni huecos.')
  const rooms = halves.map((parts, index) => { let room = roomFromPolygon({ ...source, id: index ? id() : source.id, name: `${source.name} ${index + 1}`, doors: [], windows: [] }, ringPoints(parts[0][0])); room = { ...room, ...remapOpenings([source], room) }; return room })
  const preserved = new Set(rooms.flatMap(r => [...r.doors, ...r.windows]).map(o => o.id))
  if ([...source.doors, ...source.windows].some(o => !preserved.has(o.id))) throw new Error('El corte atraviesa una puerta o ventana. Mueve el corte o la abertura antes de dividir.')
  const p = structuredClone(project); p.rooms = p.rooms.flatMap(r => r.id === roomId ? rooms : [r]); p.updatedAt = new Date().toISOString()
  p.notes = [...p.notes, 'Espacio dividido por una línea real. El muro nuevo queda sin puerta; añade una abertura alineada en ambos espacios y revisa acceso y estructura.'].slice(-100)
  return p
}
export function mergeRooms(project: Project, roomIds: string[]): Project {
  const ids = new Set(roomIds), rooms = project.rooms.filter(r => ids.has(r.id))
  if (rooms.length < 2 || rooms.length !== ids.size || rooms.some(r => r.level !== rooms[0].level || Math.abs(r.height - rooms[0].height) > E)) throw new Error('Selecciona al menos dos espacios del mismo nivel y altura para unir.')
  const result = clipping.union(...rooms.map(r => polygon(roomPolygon(r))) as [Polygon, ...Polygon[]])
  if (result.length !== 1 || result[0].length !== 1) throw new Error('Solo se pueden unir espacios contiguos sin crear huecos ni partes desconectadas.')
  let room = roomFromPolygon({ ...rooms[0], name: rooms.map(r => r.name).join(' + ').slice(0, 500), doors: [], windows: [] }, ringPoints(result[0][0]))
  room = { ...room, ...remapOpenings(rooms, room) }
  const p = structuredClone(project); p.rooms = [...p.rooms.filter(r => !ids.has(r.id)), room]; p.updatedAt = new Date().toISOString()
  p.notes = [...p.notes, 'Espacios unidos por su contorno real. Se retiraron del modelo los muros y aberturas interiores compartidos; la demolición y capacidad estructural requieren revisión profesional.'].slice(-100)
  return p
}

/** Exact polygon clipping for the extended editor. Only implemented geometry is assessed, never structural or legal approval. */
export function validateArchitecture(project: Project): Issue[] {
  const issues: Issue[] = [], add = (severity: Issue['severity'], message: string, roomId?: string) => issues.push({ id: `issue-${issues.length}`, severity, message, roomId })
  const plot = project.plot.vertices ?? roomPolygon({ x: 0, y: 0, ...project.plot }), levels = new Set(project.levels.map(l => l.id))
  if (!simplePolygon(plot) || plot.some(p => p.x < 0 || p.y < 0 || p.x > project.plot.width || p.y > project.plot.depth) || ![project.plot.width, project.plot.depth].every(n => Number.isFinite(n) && n > 0 && n <= 1000)) { add('error', 'Polígono o dimensiones del terreno inválidos.'); return issues }
  if (!project.levels.length || levels.size !== project.levels.length || project.levels.some(l => !Number.isInteger(l.id) || !Number.isFinite(l.elevation))) add('error', 'Niveles inválidos o duplicados.')
  const allItems = [...project.rooms, ...project.furniture, ...(project.freeWalls ?? []), ...(project.stairs ?? []), ...(project.siteFeatures ?? []), ...project.rooms.flatMap(r => [...r.doors, ...r.windows]), ...(project.freeWalls ?? []).flatMap(w => [...w.doors, ...w.windows])]
  const seen = new Set<string>(); for (const item of allItems) { if (!item.id || seen.has(item.id)) add('error', 'Hay identificadores de elementos vacíos o duplicados.', item.id); seen.add(item.id) }
  const rooms = project.rooms.filter(room => { const valid = simplePolygon(roomPolygon(room)) && roomArea(room) >= .01 && [room.x, room.y, room.width, room.depth, room.height].every(Number.isFinite) && room.width > 0 && room.depth > 0 && room.height > 0; if (!valid) add('error', `${room.name}: polígono o dimensiones inválidas.`, room.id); return valid })
  for (const room of rooms) {
    const vertices = roomPolygon(room)
    if (!levels.has(room.level)) add('error', `${room.name}: el nivel no existe.`, room.id)
    if (!polygonWithin(vertices, plot)) add('error', `${room.name}: está fuera del polígono real del terreno.`, room.id)
    if (room.vertices) { const bounds = roomFromPolygon(room, vertices); if (['x', 'y', 'width', 'depth'].some(k => Math.abs(bounds[k as 'x'] - room[k as 'x']) > E)) add('error', `${room.name}: la envolvente no coincide con sus vértices.`, room.id) }
    if (!room.doors.length) add('warning', `${room.name}: no tiene puertas.`, room.id)
    if (!room.windows.length && !/acceso|pasillo|circulaci/i.test(room.name)) add('warning', `${room.name}: no tiene ventanas; revisar ventilación.`, room.id)
    for (const o of [...room.doors, ...room.windows]) if (!validRoomOpening(room, o, room.doors.includes(o))) add('error', `${room.name}: apertura fuera de la arista o con dimensiones inválidas.`, room.id)
    const openings = [...room.doors, ...room.windows].filter(o => validRoomOpening(room, o, room.doors.includes(o)))
    for (let i = 0; i < openings.length; i++) for (let j = i + 1; j < openings.length; j++) if (overlapLength(openingSegment(room, openings[i])!, openingSegment(room, openings[j])!) > E && Math.min(openings[i].sill + openings[i].height, openings[j].sill + openings[j].height) - Math.max(openings[i].sill, openings[j].sill) > E) add('error', `${room.name}: aperturas superpuestas.`, room.id)
  }
  for (let i = 0; i < rooms.length; i++) for (let j = i + 1; j < rooms.length; j++) if (rooms[i].level === rooms[j].level && polygonsOverlap(roomPolygon(rooms[i]), roomPolygon(rooms[j]))) add('error', `${rooms[i].name} y ${rooms[j].name} se superponen.`, rooms[i].id)
  for (const wall of project.freeWalls ?? []) {
    const length = distance(wall.start, wall.end)
    if (![length, wall.height, wall.thickness].every(n => Number.isFinite(n) && n > 0) || wall.thickness > 2 || wall.height > 100 || !levels.has(wall.level)) { add('error', `${wall.name}: geometría o nivel del muro inválido.`, wall.id); continue }
    if (!polygonWithin(wallFootprint(wall.start, wall.end, wall.thickness), plot)) add('error', `${wall.name}: el espesor del muro libre sale del terreno.`, wall.id)
    const openings = [...wall.doors, ...wall.windows]
    for (const o of openings) if (!validOpeningDimensions(o, length, wall.height, wall.doors.includes(o))) add('error', `${wall.name}: abertura fuera del muro o con dimensiones inválidas.`, wall.id)
    for (let i = 0; i < openings.length; i++) for (let j = i + 1; j < openings.length; j++) if (Math.min(openings[i].offset + openings[i].width, openings[j].offset + openings[j].width) > Math.max(openings[i].offset, openings[j].offset) + E && Math.min(openings[i].sill + openings[i].height, openings[j].sill + openings[j].height) > Math.max(openings[i].sill, openings[j].sill) + E) add('error', `${wall.name}: aperturas superpuestas.`, wall.id)
  }
  const solids = architectureWallSegments({ ...project, rooms })
  for (const wall of project.freeWalls ?? []) for (const kind of ['doors', 'windows'] as const) for (const o of wall[kind]) {
    if (!validOpeningDimensions(o, distance(wall.start, wall.end), wall.height, kind === 'doors')) continue
    const opening = freeWallOpeningSegment(wall, o)!
    if (solids.some(s => s.roomId !== wall.id && s.level === wall.level && Math.min(s.bottom + s.height, o.sill + o.height) > Math.max(s.bottom, o.sill) + E && polygonsOverlap(wallFootprint(opening.start, opening.end, .001), wallFootprint({ x: s.x1, y: s.y1 }, { x: s.x2, y: s.y2 }, s.thickness)))) add(kind === 'doors' ? 'error' : 'warning', `${wall.name}: abertura bloqueada por otro muro en la intersección.`, wall.id)
  }
  for (const room of rooms) {
    if (solids.filter(s => s.roomId === room.id).some(s => !polygonWithin(wallFootprint({ x: s.x1, y: s.y1 }, { x: s.x2, y: s.y2 }, s.thickness), plot))) add('warning', `${room.name}: el espesor físico del muro rebasa el terreno; las dimensiones se toman entre ejes.`, room.id)
    for (const kind of ['doors', 'windows'] as const) for (const o of room[kind].filter(o => validRoomOpening(room, o, kind === 'doors'))) {
      const segment = openingSegment(room, o)!
      const blocked = solids.some(s => s.level === room.level && Math.min(s.bottom + s.height, o.sill + o.height) - Math.max(s.bottom, o.sill) > E && (overlapLength(segment, { start: { x: s.x1, y: s.y1 }, end: { x: s.x2, y: s.y2 } }) > E || (s.roomId !== room.id && polygonsOverlap(wallFootprint(segment.start, segment.end, .001), wallFootprint({ x: s.x1, y: s.y1 }, { x: s.x2, y: s.y2 }, s.thickness)))))
      if (blocked) add(kind === 'doors' ? 'error' : 'warning', `${room.name}: ${kind === 'doors' ? 'una puerta da contra otro muro; alinea ambas aperturas.' : 'una ventana está bloqueada por otro muro; no cuenta como ventilación libre.'}`, room.id)
    }
  }
  for (const feature of project.siteFeatures ?? []) {
    const shape = roomPolygon(feature)
    if (!levels.has(feature.level) || !polygonWithin(shape, plot)) add('error', `${feature.name}: espacio exterior fuera del terreno o nivel inválido.`)
    for (const room of rooms) if (room.level === feature.level && polygonsOverlap(shape, roomPolygon(room))) add('error', `${feature.name} invade ${room.name}; el espacio libre no puede estar edificado.`, room.id)
  }
  for (let i = 0; i < (project.siteFeatures?.length ?? 0); i++) for (let j = i + 1; j < project.siteFeatures!.length; j++) { const a = project.siteFeatures![i], b = project.siteFeatures![j]; if (a.level === b.level && polygonsOverlap(roomPolygon(a), roomPolygon(b))) add('error', `${a.name} y ${b.name}: espacios exteriores superpuestos.`) }
  const furniture: Array<{ item: Furniture; shape: Point[] }> = []
  for (const item of project.furniture) {
    const shape = rotatedRect(item)
    if (![item.x, item.y, item.width, item.depth, item.height, item.rotation].every(Number.isFinite) || item.width <= 0 || item.depth <= 0 || item.height <= 0 || !levels.has(item.level)) { add('error', `${item.name}: geometría o nivel inválido.`); continue }
    furniture.push({ item, shape })
    if (!polygonWithin(shape, plot)) add('error', `${item.name}: mobiliario fuera del polígono del terreno.`)
    if (!rooms.some(r => r.level === item.level && polygonWithin(shape, roomPolygon(r))) && !(project.siteFeatures ?? []).some(s => s.level === item.level && ((item.kind === 'car' && s.kind === 'parking') || (item.kind === 'tree' && s.kind === 'landscape')) && polygonWithin(shape, roomPolygon(s)))) add('warning', `${item.name}: cruza muros o está fuera de una habitación.`)
    if (solids.some(s => s.level === item.level && s.bottom < item.height && polygonsOverlap(shape, wallFootprint({ x: s.x1, y: s.y1 }, { x: s.x2, y: s.y2 }, s.thickness)))) add('warning', `${item.name}: colisión con un muro.`)
  }
  for (let i = 0; i < furniture.length; i++) for (let j = i + 1; j < furniture.length; j++) if (furniture[i].item.level === furniture[j].item.level && polygonsOverlap(furniture[i].shape, furniture[j].shape)) add('warning', `${furniture[i].item.name} y ${furniture[j].item.name}: colisión entre mobiliario.`)
  const validStairs: Stair[] = []
  for (const stair of project.stairs ?? []) {
    const steps = stairSteps(project, stair), shape = stairFootprint(stair)
    if (!steps.length || ![stair.x, stair.y, stair.width, stair.depth, stair.rotation].every(Number.isFinite) || !polygonWithin(shape, plot)) { add('error', `${stair.name}: escalera inválida, fuera del terreno o sin dos niveles ascendentes.`, stair.id); continue }
    validStairs.push(stair)
    if (solids.some(s => (s.level === stair.fromLevel || s.level === stair.toLevel) && polygonsOverlap(shape, wallFootprint({ x: s.x1, y: s.y1 }, { x: s.x2, y: s.y2 }, s.thickness)))) add('error', `${stair.name}: la escalera atraviesa un muro; revisa posición y hueco.`, stair.id)
    const rise = steps.at(-1)!.height / stair.steps, tread = stair.depth / stair.steps
    add('info', `${stair.name}: ${stair.steps} contrahuellas de ${rise.toFixed(3)} m y huellas de ${tread.toFixed(3)} m; dimensiones geométricas, no mínimos normativos.`, stair.id)
    add('warning', `${stair.name}: comprobar descansos, gálibo, barandales, hueco de forjado y capacidad estructural. El modelo de peldaños no certifica seguridad ni normativa.`, stair.id)
  }
  for (let i = 0; i < validStairs.length; i++) for (let j = i + 1; j < validStairs.length; j++) if ((validStairs[i].fromLevel === validStairs[j].fromLevel || validStairs[i].toLevel === validStairs[j].toLevel) && polygonsOverlap(stairFootprint(validStairs[i]), stairFootprint(validStairs[j]))) add('error', `${validStairs[i].name} y ${validStairs[j].name}: escaleras superpuestas.`)
  // Exact free-space components at floor level; windows never create walking connections.
  type Component = { level: number; shape: Polygon; reachable: boolean; adjacent: Set<number> }
  const components: Component[] = [], navigationWalls = architectureWallSegments({ ...project, rooms }, true).filter(s => s.bottom < E)
  const minimumElevation = Math.min(...project.levels.map(l => l.elevation))
  try {
    for (const level of project.levels) {
      const obstacles = navigationWalls.filter(s => s.level === level.id).map(s => polygon(wallFootprint({ x: s.x1, y: s.y1 }, { x: s.x2, y: s.y2 }, s.thickness, s.thickness / 2)))
      const free = obstacles.length ? clipping.difference(polygon(plot), ...obstacles) : [polygon(plot)]
      for (const shape of free) {
        const boundary = ringPoints(shape[0]), touchesParcel = boundary.some((p, i) => plot.some((q, j) => overlapLength({ start: p, end: boundary[(i + 1) % boundary.length] }, { start: q, end: plot[(j + 1) % plot.length] }) > .05))
        components.push({ level: level.id, shape, reachable: level.elevation === minimumElevation && touchesParcel, adjacent: new Set() })
      }
    }
    const componentAt = (point: Point, level: number) => components.findIndex(c => c.level === level && containsPoint(point, ringPoints(c.shape[0])) && !c.shape.slice(1).some(h => containsPoint(point, ringPoints(h))))
    for (const stair of validStairs) {
      const steps = stairSteps(project, stair), a = componentAt(steps[0], stair.fromLevel), b = componentAt(steps.at(-1)!, stair.toLevel)
      const blocked = solids.some(s => (s.level === stair.fromLevel || s.level === stair.toLevel) && polygonsOverlap(stairFootprint(stair), wallFootprint({ x: s.x1, y: s.y1 }, { x: s.x2, y: s.y2 }, s.thickness)))
      const landings = rooms.some(r => r.level === stair.fromLevel && containsPoint(steps[0], roomPolygon(r))) && rooms.some(r => r.level === stair.toLevel && containsPoint(steps.at(-1)!, roomPolygon(r)))
      if (a >= 0 && b >= 0 && !blocked && landings) { components[a].adjacent.add(b); components[b].adjacent.add(a) } else add('warning', `${stair.name}: no se pudo conectar geométricamente el arranque y desembarco con superficies de piso modeladas.`, stair.id)
    }
    const queue = components.flatMap((c, i) => c.reachable ? [i] : [])
    for (let i = 0; i < queue.length; i++) for (const next of components[queue[i]].adjacent) if (!components[next].reachable) { components[next].reachable = true; queue.push(next) }
    for (const room of rooms) {
      const regions = components.filter(c => c.level === room.level && areaOf(clipping.intersection(polygon(roomPolygon(room)), c.shape)) > .02)
      if (!regions.length || !regions.some(c => c.reachable)) add('warning', `${room.name}: sin conexión por puertas a un espacio exterior.`, room.id)
      else if (regions.some(c => !c.reachable)) add('warning', `${room.name}: hay una zona aislada por muros libres sin conexión a la salida.`, room.id)
    }
  } catch { add('error', 'No fue posible resolver la conectividad del modelo; simplifica la geometría y revisa los encuentros de muros.') }
  if (project.levels.some(l => l.elevation > minimumElevation && rooms.some(r => r.level === l.id))) add('warning', 'Planta alta: capacidad estructural, cimentación, descansos y huecos entre niveles no verificados.')
  add('info', 'Polígonos y muros diagonales: contención y colisiones usan el contorno real. Conectividad mediante componentes geométricas a nivel de piso; no verifica paso libre reglamentario, gálibo ni acceso autorizado a vía pública.')
  add('info', 'Dimensiones entre ejes de muro; el espesor reduce el espacio interior libre. Las escaleras representan geometría editable y requieren revisión profesional.')
  return issues
}
