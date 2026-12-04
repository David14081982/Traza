import { validateProject, type Project } from './engine'
import { roomArea } from './architecture'
import { parseRegulatoryEvidence } from './regulatoryEvidence'

export type RegulationStatus = 'pass' | 'fail' | 'unknown'
export interface RegulationSource {
  title: string
  url: string
  article: string
  /** One-based PDF page, not the NTC's internal page numbering. */
  pdfPage: number
  publishedAt?: string
  checkedAt: string
}
export interface RegulationResult {
  id: string
  category: 'geometry' | 'regulatory' | 'professional'
  topic: 'geometry' | 'lighting' | 'ventilation' | 'circulation' | 'parking' | 'open-space' | 'professional'
  status: RegulationStatus
  title: string
  detail: string
  missingData: string[]
  sources: RegulationSource[]
  roomId?: string
  featureId?: string
  measured?: number
  correction?: string
  required?: number
  unit?: 'm' | 'm²'
}
export const REGULATIONS_CHECKED_AT = '2026-12-04'
export const MUNICIPAL_REGULATION_URL = 'https://pmt.hermosillo.gob.mx/uploads/REGLAMENTO%20CONSTRUCCION.pdf'
export const NTC_ARCHITECTURE_URL = 'https://boletinoficial.sonora.gob.mx/boletin/images/boletinesPdf/2018/09/2018CCII19III.pdf'
export const CURRENT_REFORM_URL = 'https://boletinoficial.sonora.gob.mx/boletin.php?id=405'
const ntc = (article: string, pdfPage: number): RegulationSource => ({ title: 'NTC-PA-2018 · Boletín Oficial 19, sección III', url: NTC_ARCHITECTURE_URL, article, pdfPage, publishedAt: '2018-09-03', checkedAt: REGULATIONS_CHECKED_AT })
const regulation = (article: string, pdfPage: number): RegulationSource => ({ title: 'Reglamento de Construcción de Hermosillo · reforma indicada: 18/05/2026', url: MUNICIPAL_REGULATION_URL, article, pdfPage, checkedAt: REGULATIONS_CHECKED_AT })
export const REGULATION_SOURCES = {
  lighting: ntc('Artículo 16, tabla X y fracciones II–VIII', 67),
  circulation: ntc('Artículo 9, fracciones II–IV y tabla V (pp. 50–51)', 51),
  parking: ntc('Artículo 14, fracción I', 53),
  parkingCount: ntc('Artículo 14, fracción VIII, tabla VIII', 56),
  patios: ntc('Artículo 15 y tabla IX', 67),
  planning: regulation('Artículos 37–41', 24),
  planningUse: regulation('Artículo 2, fracción VIII', 1),
}
const rounded = (value: number) => Number(value.toFixed(3))
const valid = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && n >= 0
const positive = (n: unknown): n is number => valid(n) && n > 0

/** Deterministic change detector, not a security signature or professional attestation. */
export function regulatoryGeometrySignature(project: Project): string {
  const data = JSON.stringify({ plot: project.plot, levels: project.levels, rooms: project.rooms.map(({ id, x, y, width, depth, height, level, doors, windows, vertices }) => ({ id, x, y, width, depth, height, level, doors, windows, vertices })), furniture: project.furniture, siteFeatures: project.siteFeatures ?? [], freeWalls: project.freeWalls ?? [], stairs: project.stairs ?? [] })
  let a = 2166136261, b = 5381
  for (let i = 0; i < data.length; i++) { a = Math.imul(a ^ data.charCodeAt(i), 16777619); b = Math.imul(b, 33) ^ data.charCodeAt(i) }
  return `v1-${(a >>> 0).toString(16).padStart(8, '0')}${(b >>> 0).toString(16).padStart(8, '0')}`
}

/** Only narrowly scoped criteria are evaluated; there is deliberately no building-compliant verdict. */
export function assessRegulations(project: Project): RegulationResult[] {
  const evidence = parseRegulatoryEvidence(project.regulatoryEvidence)
  const issues = validateProject(project), errors = issues.filter(i => i.severity === 'error')
  const missingContext = [
    ...(evidence?.municipality !== 'hermosillo' ? ['Ubicación confirmada en el municipio de Hermosillo'] : []),
    ...(!evidence?.buildingUse ? ['Uso de la edificación confirmado'] : []),
    ...(evidence?.geometrySignature !== regulatoryGeometrySignature(project) ? ['Confirmar los datos contra la geometría actual'] : []),
    ...(errors.length ? ['Resolver los errores geométricos antes de comprobar medidas normativas'] : []),
  ]
  const results: RegulationResult[] = [{ id: 'geometry', category: 'geometry', topic: 'geometry', status: errors.length ? 'fail' : project.rooms.length ? 'pass' : 'unknown', title: 'Geometría del modelo', detail: errors.length ? `${errors.length} errores geométricos. Consulta la lista de validación del editor.` : project.rooms.length ? `Sin errores geométricos detectados; ${issues.filter(i => i.severity === 'warning').length} advertencias. Esto no acredita normativa ni seguridad estructural.` : 'El proyecto todavía no contiene espacios.', missingData: [], sources: [] }]
  const unknown = (id: string, topic: RegulationResult['topic'], title: string, detail: string, missingData: string[], sources: RegulationSource[], extra: Partial<RegulationResult> = {}): RegulationResult => ({ id, category: 'regulatory', topic, status: 'unknown', title, detail, missingData: [...new Set([...missingContext, ...missingData])], sources, ...extra })
  const minimum = (base: RegulationResult, measured: number, required: number, unit: 'm' | 'm²') => ({ ...base, status: measured + 1e-8 >= required ? 'pass' as const : 'fail' as const, measured: rounded(measured), required: rounded(required), unit, missingData: [], detail: `${rounded(measured)} ${unit} declarados; mínimo de este criterio: ${rounded(required)} ${unit}. Comprobación parcial sobre los datos confirmados.` })

  for (const room of project.rooms) {
    const r = evidence?.rooms?.[room.id]
    const missingLight = [...(!r?.use ? ['Uso del espacio'] : r.use !== 'habitable' ? ['Revisión del régimen de iluminación aplicable a este uso; no se aplica automáticamente el de piezas habitables'] : []), ...(!positive(r?.netFloorAreaM2) ? ['Área interior neta medida'] : []), ...(!r?.orientation ? ['Orientación geográfica de los vanos'] : []), ...(r?.daylightConditionsConfirmed !== true ? ['Vanos en una sola orientación; acceso exterior/patio reglamentario, remetimiento y colindancias revisados, sin bloques de vidrio'] : []), ...(!valid(r?.qualifyingWindowAreaM2) ? ['Área de ventana admisible para iluminación'] : [])]
    const grossWindow = room.windows.reduce((total, w) => total + w.width * w.height, 0)
    if (positive(r?.netFloorAreaM2) && r.netFloorAreaM2 > roomArea(room) + 1e-8) missingLight.push('El área neta declarada supera el área entre ejes del modelo')
    if (valid(r?.qualifyingWindowAreaM2) && r.qualifyingWindowAreaM2 > grossWindow + 1e-8) missingLight.push('El área declarada de ventanas supera los vanos dibujados')
    const light = unknown(`lighting-${room.id}`, 'lighting', `Iluminación · ${room.name}`, 'Se verifica únicamente el área de vanos de piezas habitables con una sola orientación confirmada. Las orientaciones de la pantalla no definen el norte geográfico.', missingLight, [REGULATION_SOURCES.lighting], { roomId: room.id })
    const required = positive(r?.netFloorAreaM2) && r?.orientation ? r.netFloorAreaM2 * ({ north: .20, south: .17, 'east-west-intermediate': .10 }[r.orientation]) : undefined
    results.push(light.missingData.length === 0 && required !== undefined && valid(r?.qualifyingWindowAreaM2) ? minimum(light, r.qualifyingWindowAreaM2, required, 'm²') : light)
    const missingVent = [...missingLight, ...(!valid(r?.freeVentilationAreaM2) ? ['Superficie libre efectiva para ventilación (no el área del vidrio)'] : [])]
    if (valid(r?.freeVentilationAreaM2) && valid(r?.qualifyingWindowAreaM2) && r.freeVentilationAreaM2 > r.qualifyingWindowAreaM2 + 1e-8) missingVent.push('La ventilación libre no puede superar el área de los vanos declarados')
    const vent = unknown(`ventilation-${room.id}`, 'ventilation', `Ventilación · ${room.name}`, 'Se contrasta la superficie libre con un tercio del mínimo de iluminación; una ventana dibujada no demuestra que sea practicable.', missingVent, [REGULATION_SOURCES.lighting], { roomId: room.id })
    results.push(vent.missingData.length === 0 && required !== undefined && valid(r?.freeVentilationAreaM2) ? minimum(vent, r.freeVentilationAreaM2, required / 3, 'm²') : vent)
    if (r?.circulation) {
      const missing = [...(evidence?.buildingUse !== 'housing' ? ['Uso habitacional confirmado'] : []), ...(!positive(r.clearPassageWidthM) ? ['Ancho libre mínimo en todo el recorrido, descontando muros y obstáculos'] : []), ...(!positive(r.occupants) || !Number.isInteger(r.occupants) ? ['Número de usuarios servidos por el pasillo'] : r.occupants > 100 ? ['Revisión de incrementos de ancho por aforo, artículo 9 IV'] : []), ...(r.connectsPublicWayToHousingGroup !== false ? ['Confirmar que no comunica la vía pública con un grupo de viviendas; de hacerlo, aplicar artículo 9 II según fondo y longitud'] : [])]
      if (positive(r.clearPassageWidthM) && r.clearPassageWidthM > Math.min(room.width, room.depth) + 1e-8) missing.push('El paso libre declarado supera el ancho entre ejes del modelo')
      const base = unknown(`circulation-${room.id}`, 'circulation', `Ancho de circulación · ${room.name}`, 'Solo contrasta el ancho de tabla V; no evalúa evacuación, aforo, puertas, accesibilidad ni protección contra incendios.', missing, [REGULATION_SOURCES.circulation], { roomId: room.id })
      results.push(base.missingData.length === 0 && positive(r.clearPassageWidthM) ? { ...minimum(base, r.clearPassageWidthM, r.circulation === 'private-housing' ? .9 : 1.2, 'm'), detail: `${r.clearPassageWidthM} m libres declarados. Mínimo de tabla V: ${r.circulation === 'private-housing' ? '.90' : '1.20'} m. Evacuación y accesibilidad pendientes.` } : base)
    }
  }
  if (!project.rooms.length) for (const topic of ['lighting', 'ventilation'] as const) results.push(unknown(topic, topic, topic === 'lighting' ? 'Iluminación natural' : 'Ventilación natural', 'Faltan espacios y medidas interiores para aplicar el criterio.', ['Espacios del proyecto'], [REGULATION_SOURCES.lighting]))
  if (!results.some(r => r.topic === 'circulation')) results.push(unknown('circulation', 'circulation', 'Circulaciones', 'No se deduce que un espacio sea pasillo por su nombre.', ['Identificar pasillo interior de vivienda o corredor común a dos o más viviendas', 'Ancho libre real; aforo y ruta de evacuación para revisión integral'], [REGULATION_SOURCES.circulation]))

  for (const feature of project.siteFeatures?.filter(f => f.kind === 'parking') ?? []) {
    const p = evidence?.parking?.[feature.id]
    const missing = [...(!p?.type ? ['Clasificar cajón grande o chico'] : []), ...(!positive(p?.clearWidthM) || !positive(p?.clearDepthM) ? ['Ancho y largo libres del cajón'] : [])]
    if (positive(p?.clearWidthM) && positive(p?.clearDepthM) && !(p.clearWidthM <= feature.width + 1e-8 && p.clearDepthM <= feature.depth + 1e-8 || p.clearWidthM <= feature.depth + 1e-8 && p.clearDepthM <= feature.width + 1e-8)) missing.push('Las medidas libres no caben en el cajón dibujado')
    const base = unknown(`parking-${feature.id}`, 'parking', `Dimensiones · ${feature.name}`, 'Criterio dimensional para cajón ordinario; no valida accesos, maniobras, dosificación, proporción de cajones chicos ni accesibilidad.', missing, [REGULATION_SOURCES.parking], { featureId: feature.id })
    results.push(base.missingData.length === 0 && positive(p?.clearWidthM) && positive(p?.clearDepthM) ? { ...base, status: p.clearWidthM + 1e-8 >= 2.5 && p.clearDepthM + 1e-8 >= (p.type === 'large' ? 5.5 : 4.5) ? 'pass' : 'fail', detail: `${p.clearWidthM} × ${p.clearDepthM} m libres declarados; mínimo para cajón ${p.type === 'large' ? 'grande: 2.50 × 5.50' : 'chico: 2.50 × 4.50'} m. Resto del estacionamiento pendiente.` } : base)
  }
  results.push(unknown('parking-count', 'parking', 'Dotación y accesibilidad del estacionamiento', 'La cantidad depende del uso, giro y clasificación; la tabla VIII excluye el polígono histórico. No se estima a partir de la categoría comercial de TRAZA.', ['Clasificación normativa, unidades/superficie/aforo según uso', 'Ubicación respecto de la zona histórica', 'Cajones accesibles, proporción de chicos, accesos y maniobras'], [REGULATION_SOURCES.parkingCount]))
  results.push(unknown('open-space', 'open-space', 'Áreas libres, patios y restricciones', 'Dibujar un patio o jardín no acredita sus dimensiones reglamentarias ni el porcentaje libre del predio. La tabla IX del boletín consultado presenta renglones desalineados; se conserva pendiente su interpretación profesional.', ['Clave de zona y condiciones urbanísticas del predio', 'Área libre real y alturas/uso de las piezas que sirven los patios', 'Cotejo profesional del artículo 15 y tabla IX'], [REGULATION_SOURCES.patios, REGULATION_SOURCES.planningUse]))
  results.push({ id: 'professional', category: 'professional', topic: 'professional', status: 'unknown', title: 'Revisión profesional y autorización', detail: 'El modelo no certifica viabilidad constructiva, cumplimiento integral, seguridad estructural ni autorización para construir. Las comprobaciones parciales no sustituyen los proyectos y responsivas aplicables.', missingData: ['Uso de suelo y restricciones', 'Aforo, evacuación y accesibilidad', 'Cálculo estructural, suelo e instalaciones', 'Proyecto y revisión por profesionales competentes'], sources: [REGULATION_SOURCES.planning] })
  return results.map(result => {
    if (result.status !== 'fail') return result
    const correction = result.topic === 'lighting' ? `Revisar vanos admisibles hasta alcanzar al menos ${result.required} m² para la orientación y superficie confirmadas; conservar las condiciones del artículo 16.`
      : result.topic === 'ventilation' ? `Comprobar área realmente practicable de al menos ${result.required} m². Aumentar vidrio fijo no corrige por sí solo la ventilación.`
      : result.topic === 'circulation' ? `Revisar el paso libre hasta al menos ${result.required} m y comprobar por separado evacuación, aforo y accesibilidad.`
      : result.topic === 'parking' && result.featureId ? `Revisar el cajón ordinario a 2.50 m de ancho y ${evidence?.parking?.[result.featureId]?.type === 'large' ? '5.50' : '4.50'} m de largo libres; verificar maniobras y accesibilidad por separado.` : undefined
    return correction ? { ...result, correction } : result
  })
}
