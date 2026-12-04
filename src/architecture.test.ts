import { describe, expect, it } from 'vitest'
import { blankProject, defaultRoom, getWallSegments, parseProject, rotateRoom, validateProject, type Opening, type Point, type Project, type Room, type Stair } from './engine'
import { architectureWallSegments, createFreeWall, mergeRooms, moveRoom, openingSegment, polygonWithin, polygonsOverlap, resizeRoom, roomArea, roomFromPolygon, roomPolygon, simplePolygon, splitRoom, stairFootprint, stairSteps } from './architecture'

const base = (): Project => blankProject({ name: 'Libre', category: 'Personalizado', width: 14, depth: 18, description: '' })
const door = (edge: number, offset = 1, width = .9): Opening => ({ id: crypto.randomUUID(), wall: 'north', edge, offset, width, height: 2.1, sill: 0 })
const polyRoom = (vertices: Point[]): Room => roomFromPolygon({ ...defaultRoom(), doors: [], windows: [] }, vertices)
const errors = (p: Project) => validateProject(p).filter(i => i.severity === 'error')
const lShape = [{ x: 1, y: 1 }, { x: 7, y: 1 }, { x: 7, y: 3 }, { x: 3, y: 3 }, { x: 3, y: 7 }, { x: 1, y: 7 }]

describe('real polygon room geometry and persistence', () => {
  it('preserves concavity, derives bounds, and tests actual area/containment rather than envelopes', () => {
    const room = polyRoom(lShape), insideNotch = polyRoom([{ x: 4, y: 4 }, { x: 6, y: 4 }, { x: 6, y: 6 }, { x: 4, y: 6 }])
    expect(roomArea(room)).toBe(20)
    expect(room).toMatchObject({ x: 1, y: 1, width: 6, depth: 6 })
    expect(polygonsOverlap(roomPolygon(room), roomPolygon(insideNotch))).toBe(false)
    expect(polygonWithin(roomPolygon(insideNotch), roomPolygon(room))).toBe(false)
    const p = base(); p.rooms = [room, insideNotch]
    expect(errors(p)).toEqual([])
    p.furniture = [{ id: 'notch', name: 'Mesa en hueco', x: 3.5, y: 3.5, width: .4, depth: .4, height: .8, rotation: 0, level: 0, color: '#777777' }]
    expect(validateProject(p).some(i => i.message.includes('fuera de una habitación'))).toBe(true)
  })
  it('rejects self-crossing outlines and catches a concave parcel notch even with all vertices inside', () => {
    expect(simplePolygon([{ x: 0, y: 0 }, { x: 4, y: 4 }, { x: 0, y: 4 }, { x: 4, y: 0 }])).toBe(false)
    const p = base(); p.plot.vertices = [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }, { x: 7, y: 10 }, { x: 7, y: 3 }, { x: 3, y: 3 }, { x: 3, y: 10 }, { x: 0, y: 10 }]
    p.rooms = [polyRoom([{ x: 2, y: 2 }, { x: 8, y: 2 }, { x: 8, y: 8 }, { x: 2, y: 8 }])]
    expect(errors(p).some(i => i.message.includes('fuera del polígono'))).toBe(true)
  })
  it('moves, resizes and rotates vertices and edge openings consistently', () => {
    const room = polyRoom([{ x: 1, y: 1 }, { x: 5, y: 1 }, { x: 3, y: 4 }]); room.doors = [door(0)]
    const moved = moveRoom(room, 3, 4)
    expect(moved.vertices![0]).toEqual({ x: 3, y: 4 })
    expect(openingSegment(moved, moved.doors[0])).toEqual({ start: { x: 4, y: 4 }, end: { x: 4.9, y: 4 } })
    expect(roomArea(resizeRoom(room, 8, 6))).toBeCloseTo(roomArea(room) * 4)
    const turned = rotateRoom(room)
    expect(roomArea(turned)).toBeCloseTo(roomArea(room))
    expect(turned.doors[0].edge).toBe(0)
    expect(openingSegment(turned, turned.doors[0])!.start.x).toBeCloseTo(openingSegment(turned, turned.doors[0])!.end.x)
    expect(room.vertices![0]).toEqual({ x: 1, y: 1 })
  })
  it('round-trips optional geometry while retaining old rectangular JSON and rejects malformed edge/stair values', () => {
    const p = base(), room = polyRoom(lShape); room.doors = [door(0)]
    p.rooms = [room]; p.freeWalls = [createFreeWall({ x: 9, y: 2 }, { x: 12, y: 5 })]
    p.levels.push({ id: 1, name: 'Alta', elevation: 3 }); p.stairs = [{ id: 'stair', name: 'Escalera', x: 9, y: 8, width: 1.2, depth: 4, rotation: 30, fromLevel: 0, toLevel: 1, steps: 16 }]
    expect(parseProject(JSON.parse(JSON.stringify(p)))).toEqual(p)
    expect(parseProject({ ...p, rooms: [{ ...room, x: 999, width: 999 }] }).rooms[0]).toEqual(room)
    expect(() => parseProject({ ...p, rooms: [{ ...room, doors: [{ ...room.doors[0], edge: 1.5 }] }] })).toThrow()
    expect(() => parseProject({ ...p, stairs: [{ ...p.stairs![0], steps: 1001 }] })).toThrow()
    const legacy = base(); expect(parseProject(legacy)).toEqual(legacy); expect(parseProject(legacy)).not.toHaveProperty('freeWalls')
  })
})
describe('diagonal walls, openings, intersections and mixed connectivity', () => {
  it('cuts a true opening in a diagonal edge and splits crossing free walls at the joint', () => {
    const p = base(), wall = createFreeWall({ x: 1, y: 1 }, { x: 5, y: 5 })
    wall.doors = [door(0, 1, 1)]; p.freeWalls = [wall]
    const segments = getWallSegments(p)
    expect(segments.every(s => Math.abs(s.x1 - s.y1) < 1e-6 && Math.abs(s.x2 - s.y2) < 1e-6)).toBe(true)
    const area = segments.reduce((sum, s) => sum + Math.hypot(s.x2 - s.x1, s.y2 - s.y1) * s.height, 0)
    expect(area).toBeCloseTo(Math.sqrt(32) * 2.8 - 2.1)
    p.freeWalls.push(createFreeWall({ x: 1, y: 5 }, { x: 5, y: 1 }))
    expect(getWallSegments(p).filter(s => Math.abs(s.x1 - 3) < 1e-6 && Math.abs(s.y1 - 3) < 1e-6).length).toBeGreaterThan(0)
    expect(errors(p)).toEqual([])
  })
  it('requires matching doors on shared polygon/rectangular walls and does not count invalid doors or windows as access', () => {
    const p = base(), a = polyRoom([{ x: 1, y: 1 }, { x: 4, y: 1 }, { x: 4, y: 4 }, { x: 1, y: 4 }])
    const b: Room = { ...defaultRoom(4, 1), doors: [{ ...door(0), edge: undefined, wall: 'east' }], windows: [] }
    a.doors = [door(1, 1)]; p.rooms = [a, b]
    expect(errors(p).some(i => i.message.includes('puerta da contra'))).toBe(true)
    b.doors.push({ ...door(0), edge: undefined, wall: 'west' })
    expect(errors(p)).toEqual([])
    expect(validateProject(p).filter(i => i.message.includes('sin conexión'))).toEqual([])
    a.doors = [{ ...door(0, 5) }]
    expect(errors(p).some(i => i.message.includes('apertura fuera'))).toBe(true)
    expect(validateProject(p).some(i => i.roomId === a.id && i.message.includes('sin conexión'))).toBe(true)
    a.doors = []; a.windows = [{ ...door(0), height: 1, sill: 0 }]
    expect(validateProject(p).some(i => i.roomId === a.id && i.message.includes('sin conexión'))).toBe(true)
  })
  it('detects overlap with polygons but permits touching edges and warns about isolated space behind a free partition', () => {
    const p = base(), room = polyRoom([{ x: 1, y: 1 }, { x: 7, y: 1 }, { x: 7, y: 7 }, { x: 1, y: 7 }]); room.doors = [door(0)]
    p.rooms = [room]; p.freeWalls = [createFreeWall({ x: 1, y: 4 }, { x: 7, y: 4 })]
    expect(validateProject(p).some(i => i.message.includes('zona aislada'))).toBe(true)
    p.freeWalls[0].doors = [door(0, 2, 1)]
    expect(validateProject(p).some(i => i.message.includes('zona aislada'))).toBe(false)
    expect(errors(p)).toEqual([])
  })
  it('flags an opening blocked at an intersection and derives a valid shared-wall union', () => {
    const p = base(), a = createFreeWall({ x: 1, y: 3 }, { x: 7, y: 3 }), b = createFreeWall({ x: 3, y: 1 }, { x: 3, y: 6 }); a.doors = [door(0, 1.5, 1)]
    p.freeWalls = [a, b]
    expect(errors(p).some(i => i.message.includes('intersección'))).toBe(true)
    p.freeWalls = [a, { ...a, id: 'parallel', doors: [] }]
    const area = architectureWallSegments(p).reduce((sum, s) => sum + Math.hypot(s.x2 - s.x1, s.y2 - s.y1) * s.height, 0)
    expect(area).toBeCloseTo(6 * 2.8)
  })
})

describe('real division, union and stairs', () => {
  it('splits diagonally with conserved area, retained outer openings and undo-safe immutable inputs', () => {
    const p = base(), r = { ...defaultRoom(1, 1), width: 6, depth: 6, doors: [{ ...door(0, .3), edge: undefined, wall: 'north' as const }], windows: [] }; p.rooms = [r]
    const before = JSON.stringify(p), split = splitRoom(p, r.id, { x: 0, y: 1 }, { x: 8, y: 6 })
    expect(split.rooms).toHaveLength(2)
    expect(split.rooms.reduce((sum, room) => sum + roomArea(room), 0)).toBeCloseTo(36)
    expect(split.rooms.flatMap(room => room.doors).map(o => o.id)).toContain(r.doors[0].id)
    expect(errors(split)).toEqual([])
    expect(JSON.stringify(p)).toBe(before)
    const merged = mergeRooms(split, split.rooms.map(room => room.id))
    expect(merged.rooms).toHaveLength(1); expect(roomArea(merged.rooms[0])).toBeCloseTo(36)
    expect(merged.rooms[0].doors.map(o => o.id)).toContain(r.doors[0].id)
    expect(() => splitRoom(p, r.id, { x: 1.5, y: 0 }, { x: 1.5, y: 8 })).toThrow('atraviesa una puerta')
  })
  it('unites an L outline without filling the notch and rejects disjoint or holed unions', () => {
    const p = base(); p.rooms = [{ ...defaultRoom(1, 1), width: 6, depth: 2, doors: [], windows: [] }, { ...defaultRoom(1, 3), width: 2, depth: 4, doors: [], windows: [] }]
    const merged = mergeRooms(p, p.rooms.map(r => r.id)); expect(roomArea(merged.rooms[0])).toBe(20); expect(merged.rooms[0].vertices).toHaveLength(6)
    p.rooms[1] = moveRoom(p.rooms[1], 9, 9)
    expect(() => mergeRooms(p, p.rooms.map(r => r.id))).toThrow('contiguos')
  })
  it('builds coherent steps reaching the target elevation and uses the stair for vertical connectivity', () => {
    const p = base(); p.levels.push({ id: 1, name: 'Alta', elevation: 3 })
    const lower = polyRoom([{ x: 1, y: 1 }, { x: 9, y: 1 }, { x: 9, y: 9 }, { x: 1, y: 9 }]); lower.doors = [door(0)]
    const upper = { ...structuredClone(lower), id: 'upper', level: 1, doors: [], windows: [] }; p.rooms = [lower, upper]
    const stair: Stair = { id: 'stair', name: 'Escalera', x: 4, y: 3, width: 1.2, depth: 4, rotation: 0, fromLevel: 0, toLevel: 1, steps: 16 }; p.stairs = [stair]
    const steps = stairSteps(p, stair)
    expect(steps).toHaveLength(16); expect(steps.at(-1)!.height + steps.at(-1)!.z).toBe(3)
    expect(steps[0].depth).toBe(.25); expect(steps[0].height).toBe(.1875)
    expect(stairFootprint({ ...stair, rotation: 90 })[0].x).toBeCloseTo(6.6)
    expect(errors(p)).toEqual([])
    expect(validateProject(p).some(i => i.roomId === upper.id && i.message.includes('sin conexión'))).toBe(false)
    expect(validateProject(p).some(i => i.message.includes('gálibo'))).toBe(true)
    p.stairs = []
    expect(validateProject(p).some(i => i.roomId === upper.id && i.message.includes('sin conexión'))).toBe(true)
    p.stairs = [{ ...stair, toLevel: 0 }]
    expect(errors(p).some(i => i.message.includes('escalera inválida'))).toBe(true)
  })
})
