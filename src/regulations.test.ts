import { describe, expect, it } from 'vitest'
import { blankProject, defaultRoom, parseProject, type Project } from './engine'
import { assessRegulations, REGULATION_SOURCES, regulatoryGeometrySignature } from './regulations'
import { parseRegulatoryEvidence, type RegulatoryEvidence } from './regulatoryEvidence'

function fixture(): Project {
  const p = blankProject({ name: 'Revisión parcial', category: 'Casas', width: 20, depth: 20, description: '' })
  p.rooms = [{ ...defaultRoom(1, 1), id: 'room1', name: 'Recámara', width: 4, depth: 5, windows: [{ id: 'w1', wall: 'north', offset: .5, width: 3, height: 1.5, sill: 1 }] }]
  return p
}
function confirmed(p: Project, patch: Partial<RegulatoryEvidence> = {}): Project {
  return { ...p, regulatoryEvidence: { schemaVersion: 1, municipality: 'hermosillo', buildingUse: 'housing', geometrySignature: regulatoryGeometrySignature(p), rooms: { room1: { use: 'habitable', netFloorAreaM2: 18, orientation: 'north', qualifyingWindowAreaM2: 3.6, freeVentilationAreaM2: 1.2, daylightConditionsConfirmed: true } }, ...patch } }
}
const find = (p: Project, id: string) => assessRegulations(p).find(r => r.id === id)!

describe('Hermosillo evidence-based, partial regulatory checks', () => {
  it('invalidates evidence for polygon, free-wall and stair edits', () => {
    const p = confirmed(fixture()), signature = regulatoryGeometrySignature(p)
    p.rooms[0].vertices = [{x:1,y:1},{x:5,y:1},{x:4,y:6},{x:1,y:6}]
    expect(regulatoryGeometrySignature(p)).not.toBe(signature)
    expect(find(p, 'lighting-room1').status).toBe('unknown')
    delete p.rooms[0].vertices
    p.freeWalls = [{id:'free',name:'Libre',start:{x:8,y:8},end:{x:10,y:9},height:2.8,thickness:.12,level:0,color:'#eeeeee',doors:[],windows:[]}]
    expect(regulatoryGeometrySignature(p)).not.toBe(signature)
    p.freeWalls = []
    p.stairs = [{id:'s',name:'Escalera',x:8,y:8,width:1.2,depth:4,rotation:0,fromLevel:0,toLevel:1,steps:18}]
    expect(regulatoryGeometrySignature(p)).not.toBe(signature)
  })
  it('provides a source-backed correction only for a deficient evaluated criterion', () => {
    const p = confirmed(fixture())
    p.regulatoryEvidence!.rooms!.room1.freeVentilationAreaM2 = .8
    const result = find(p, 'ventilation-room1')
    expect(result.correction).toContain('1.2 m²')
    expect(result.correction).toContain('vidrio fijo')
    expect(result.sources).toContainEqual(REGULATION_SOURCES.lighting)
    expect(find(p, 'lighting-room1').correction).toBeUndefined()
    expect(find(fixture(), 'ventilation-room1').correction).toBeUndefined()
  })
  it('does not interpret category, room names or north walls as regulatory evidence', () => {
    const results = assessRegulations(fixture())
    expect(results.find(r => r.id === 'geometry')?.status).toBe('pass')
    expect(results.filter(r => r.category !== 'geometry').every(r => r.status === 'unknown')).toBe(true)
    expect(results.find(r => r.id === 'lighting-room1')?.missingData).toContain('Orientación geográfica de los vanos')
  })
  it.each([['north', 3.6], ['south', 3.06], ['east-west-intermediate', 1.8]] as const)('uses verified orientation %s only when explicitly declared', (orientation, required) => {
    const p = confirmed(fixture())
    Object.assign(p.regulatoryEvidence!.rooms!.room1, { orientation, qualifyingWindowAreaM2: required, freeVentilationAreaM2: required / 3 })
    expect(find(p, 'lighting-room1')).toMatchObject({ status: 'pass', measured: required, required })
    expect(find(p, 'ventilation-room1').status).toBe('pass')
    p.regulatoryEvidence!.rooms!.room1.qualifyingWindowAreaM2 = required - .01
    expect(find(p, 'lighting-room1').status).toBe('fail')
  })
  it('uses free ventilation, never glass area, and detects deficiency independently', () => {
    const p = confirmed(fixture())
    p.regulatoryEvidence!.rooms!.room1.freeVentilationAreaM2 = .8
    expect(find(p, 'lighting-room1').status).toBe('pass')
    expect(find(p, 'ventilation-room1')).toMatchObject({ status: 'fail', measured: .8, required: 1.2 })
    delete p.regulatoryEvidence!.rooms!.room1.freeVentilationAreaM2
    expect(find(p, 'ventilation-room1').status).toBe('unknown')
  })
  it('refuses assertions without direct-exterior, setbacks and applicability confirmation', () => {
    const p = confirmed(fixture())
    p.regulatoryEvidence!.rooms!.room1.daylightConditionsConfirmed = false
    expect(find(p, 'lighting-room1').status).toBe('unknown')
    p.regulatoryEvidence!.rooms!.room1.daylightConditionsConfirmed = true
    p.regulatoryEvidence!.rooms!.room1.use = 'non-habitable'
    expect(find(p, 'lighting-room1').status).toBe('unknown')
    p.regulatoryEvidence!.rooms!.room1.use = 'habitable'
    p.regulatoryEvidence!.municipality = 'other'
    expect(find(p, 'lighting-room1').status).toBe('unknown')
  })
  it('rejects impossible declared areas instead of producing a passing result', () => {
    const p = confirmed(fixture())
    p.regulatoryEvidence!.rooms!.room1.netFloorAreaM2 = 25
    expect(find(p, 'lighting-room1').status).toBe('unknown')
    p.regulatoryEvidence!.rooms!.room1.netFloorAreaM2 = 18
    p.regulatoryEvidence!.rooms!.room1.qualifyingWindowAreaM2 = 5
    expect(find(p, 'lighting-room1').status).toBe('unknown')
    p.regulatoryEvidence!.rooms!.room1.qualifyingWindowAreaM2 = 3.6
    p.regulatoryEvidence!.rooms!.room1.freeVentilationAreaM2 = 4
    expect(find(p, 'ventilation-room1').status).toBe('unknown')
  })
  it('invalidates confirmed evidence on geometric edits and furniture obstruction changes', () => {
    const p = confirmed(fixture())
    expect(find(p, 'lighting-room1').status).toBe('pass')
    p.rooms[0].width += .1
    expect(find(p, 'lighting-room1').status).toBe('unknown')
    p.regulatoryEvidence!.geometrySignature = regulatoryGeometrySignature(p)
    expect(find(p, 'lighting-room1').status).toBe('pass')
    p.furniture.push({ id: 'f1', name: 'Mueble', x: 1.5, y: 2, width: 1, depth: 1, height: 1, rotation: 0, level: 0, color: '#aaa' })
    expect(find(p, 'lighting-room1').status).toBe('unknown')
  })
  it('cannot declare a partial normative pass with unresolved geometric errors', () => {
    const p = fixture()
    p.rooms[0].x = 30
    const checked = confirmed(p)
    expect(find(checked, 'geometry').status).toBe('fail')
    expect(find(checked, 'lighting-room1').status).toBe('unknown')
  })
  it('invalidates evidence when the real plot polygon or site features change', () => {
    const p = confirmed(fixture())
    p.plot.vertices = [{ x: 0, y: 0 }, { x: 20, y: 0 }, { x: 18, y: 20 }, { x: 0, y: 20 }]
    expect(find(p, 'lighting-room1').status).toBe('unknown')
    p.regulatoryEvidence!.geometrySignature = regulatoryGeometrySignature(p)
    expect(find(p, 'lighting-room1').status).toBe('pass')
    p.siteFeatures = [{ id: 'court1', kind: 'courtyard', name: 'Patio', x: 10, y: 10, width: 3, depth: 3, level: 0 }]
    expect(find(p, 'lighting-room1').status).toBe('unknown')
  })
  it('checks clear passage width with the declared residential circulation class', () => {
    const p = confirmed(fixture())
    Object.assign(p.regulatoryEvidence!.rooms!.room1, { circulation: 'private-housing', clearPassageWidthM: .9, occupants: 4, connectsPublicWayToHousingGroup: false })
    expect(find(p, 'circulation-room1')).toMatchObject({ status: 'pass', required: .9 })
    p.regulatoryEvidence!.rooms!.room1.circulation = 'shared-housing'
    expect(find(p, 'circulation-room1')).toMatchObject({ status: 'fail', required: 1.2 })
    p.regulatoryEvidence!.rooms!.room1.clearPassageWidthM = 4.5
    expect(find(p, 'circulation-room1').status).toBe('unknown')
    p.regulatoryEvidence!.rooms!.room1.clearPassageWidthM = 1.2
    p.regulatoryEvidence!.buildingUse = 'other'
    expect(find(p, 'circulation-room1').status).toBe('unknown')
  })
  it('does not approve a shared passage without occupancy or the special public-access rule', () => {
    const p = confirmed(fixture())
    const r = p.regulatoryEvidence!.rooms!.room1
    Object.assign(r, { circulation: 'shared-housing', clearPassageWidthM: 1.2 })
    expect(find(p, 'circulation-room1').status).toBe('unknown')
    Object.assign(r, { occupants: 20, connectsPublicWayToHousingGroup: true })
    expect(find(p, 'circulation-room1').status).toBe('unknown')
    r.connectsPublicWayToHousingGroup = false
    expect(find(p, 'circulation-room1').status).toBe('pass')
    r.occupants = 101
    expect(find(p, 'circulation-room1').status).toBe('unknown')
  })
  it('checks ordinary bay dimensions without approving parking quantity or accessible bays', () => {
    const raw = fixture()
    raw.siteFeatures = [{ id: 'bay1', kind: 'parking', name: 'Cajón', x: 10, y: 1, width: 2.5, depth: 5.5, level: 0 }]
    const p = confirmed(raw, { parking: { bay1: { type: 'large', clearWidthM: 2.5, clearDepthM: 5.5 } } })
    expect(find(p, 'parking-bay1').status).toBe('pass')
    expect(find(p, 'parking-count').status).toBe('unknown')
    p.regulatoryEvidence!.parking!.bay1.clearDepthM = 4.5
    expect(find(p, 'parking-bay1').status).toBe('fail')
    p.regulatoryEvidence!.parking!.bay1.type = 'small'
    expect(find(p, 'parking-bay1').status).toBe('pass')
    p.regulatoryEvidence!.parking!.bay1.clearWidthM = 3
    expect(find(p, 'parking-bay1').status).toBe('unknown')
    delete p.regulatoryEvidence!.parking!.bay1.type
    expect(find(p, 'parking-bay1').status).toBe('unknown')
  })
  it('keeps zoning, patios and professional feasibility pending even with passing partial checks', () => {
    const p = confirmed(fixture())
    expect(find(p, 'open-space').status).toBe('unknown')
    expect(find(p, 'professional').status).toBe('unknown')
    for (const result of assessRegulations(p).filter(r => r.category !== 'geometry')) {
      expect(result.sources.length).toBeGreaterThan(0)
      expect(result.sources.every(s => s.url.startsWith('https://') && s.url.includes('.gob.mx/') && s.article && s.checkedAt && s.pdfPage > 0)).toBe(true)
    }
    expect(REGULATION_SOURCES.lighting.pdfPage).toBe(67)
  })
  it('persists evidence in exported/imported project without trusting imported verdicts', () => {
    const p = confirmed(fixture())
    const restored = parseProject(JSON.parse(JSON.stringify(p)))
    expect(find(restored, 'lighting-room1').status).toBe('pass')
    const unsafe = { ...p.regulatoryEvidence, rooms: { room1: { netFloorAreaM2: NaN, freeVentilationAreaM2: Infinity, qualifyingWindowAreaM2: -1, use: 'unverified', daylightConditionsConfirmed: 'true', status: 'pass' } } }
    const parsed = parseRegulatoryEvidence(unsafe)!
    expect(parsed.rooms!.room1.netFloorAreaM2).toBeUndefined()
    expect(parsed.rooms!.room1.daylightConditionsConfirmed).toBe(false)
    expect(parsed.rooms!.room1).not.toHaveProperty('status')
    expect(parseRegulatoryEvidence(null)).toBeUndefined()
    expect(parseRegulatoryEvidence({ schemaVersion: 2 })).toBeUndefined()
  })
})
