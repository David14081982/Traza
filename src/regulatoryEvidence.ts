/** User-declared evidence, never inferred from room names or screen orientation. */
export interface RoomRegulatoryEvidence {
  use?: 'habitable' | 'non-habitable' | 'other'
  netFloorAreaM2?: number
  orientation?: 'north' | 'south' | 'east-west-intermediate'
  qualifyingWindowAreaM2?: number
  freeVentilationAreaM2?: number
  daylightConditionsConfirmed?: boolean
  circulation?: 'private-housing' | 'shared-housing'
  clearPassageWidthM?: number
  occupants?: number
  connectsPublicWayToHousingGroup?: boolean
}
export interface ParkingRegulatoryEvidence {
  type?: 'large' | 'small'
  clearWidthM?: number
  clearDepthM?: number
}
export interface RegulatoryEvidence {
  schemaVersion: 1
  municipality?: 'hermosillo' | 'other'
  buildingUse?: 'housing' | 'other'
  /** Confirms the measurements against one exact geometry; edits invalidate it. */
  geometrySignature?: string
  rooms?: Record<string, RoomRegulatoryEvidence>
  parking?: Record<string, ParkingRegulatoryEvidence>
}

const record = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)
const number = (v: unknown) => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 1e8 ? v : undefined
const choice = <T extends string>(v: unknown, values: readonly T[]): T | undefined => values.includes(v as T) ? v as T : undefined
function entries<T>(value: unknown, parse: (entry: Record<string, unknown>) => T): Record<string, T> | undefined {
  if (!record(value)) return undefined
  return Object.fromEntries(Object.entries(value).slice(0, 1000).filter(([id, v]) => id.length > 0 && id.length <= 200 && !['__proto__', 'constructor', 'prototype'].includes(id) && record(v)).map(([id, v]) => [id, parse(v as Record<string, unknown>)]))
}

/** Import only bounded, known evidence. Missing/invalid values remain unevaluated. */
export function parseRegulatoryEvidence(value: unknown): RegulatoryEvidence | undefined {
  if (!record(value) || value.schemaVersion !== 1) return undefined
  return {
    schemaVersion: 1,
    municipality: choice(value.municipality, ['hermosillo', 'other']),
    buildingUse: choice(value.buildingUse, ['housing', 'other']),
    geometrySignature: typeof value.geometrySignature === 'string' && /^v1-[a-f0-9]{16}$/.test(value.geometrySignature) ? value.geometrySignature : undefined,
    rooms: entries(value.rooms, v => ({
      use: choice(v.use, ['habitable', 'non-habitable', 'other']),
      netFloorAreaM2: number(v.netFloorAreaM2),
      orientation: choice(v.orientation, ['north', 'south', 'east-west-intermediate']),
      qualifyingWindowAreaM2: number(v.qualifyingWindowAreaM2),
      freeVentilationAreaM2: number(v.freeVentilationAreaM2),
      daylightConditionsConfirmed: v.daylightConditionsConfirmed === true,
      circulation: choice(v.circulation, ['private-housing', 'shared-housing']),
      clearPassageWidthM: number(v.clearPassageWidthM),
      occupants: typeof v.occupants === 'number' && Number.isInteger(v.occupants) ? number(v.occupants) : undefined,
      connectsPublicWayToHousingGroup: typeof v.connectsPublicWayToHousingGroup === 'boolean' ? v.connectsPublicWayToHousingGroup : undefined,
    })),
    parking: entries(value.parking, v => ({ type: choice(v.type, ['large', 'small']), clearWidthM: number(v.clearWidthM), clearDepthM: number(v.clearDepthM) })),
  }
}
