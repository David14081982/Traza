import { blankProject, plotBoundary, polygonArea, rectangleInPolygon, uid, validateProject, type Furniture, type Opening, type Point, type Project, type Room, type SiteFeature, type Stair, type Wall } from './engine'
import { generateAlternatives, improveVentilation, resolvePlanningInput, type Alternative, type PlanningInput } from './planner'
import { furnishProject } from './furnish'
import type { ArchitecturalProgram } from './program'

/**
 * General program designer. It accepts any list of spaces (interpreted by the AI or by the local
 * vocabulary), sizes them with typical or requested measurements and searches corridor, row and
 * multi-level layouts until every requested space fits on the lot. Spaces are never dropped
 * silently: if the program cannot fit even with minimum sizes and three levels it says so.
 */

type Zone = 'front' | 'social' | 'unit' | 'work' | 'service' | 'private'
type Outdoor = 'parking' | 'courtyard' | 'landscape'
export interface SpaceType { id: string; name: string; words: string; size: [number, number]; min: [number, number]; zone: Zone; outdoor?: Outdoor }
export interface DesignSpace { type: string; name: string; count: number; width: number | null; depth: number | null }
export interface DesignBrief { spaces: DesignSpace[]; levels: number | null; cars: number; unit: { bedrooms: number; baths: number } | null; notes: string[]; source: 'texto' | 'ia' | 'programa'; covered?: boolean }
export interface DesignResult { alternatives: Alternative[]; source: 'plantilla' | 'ia' | 'texto'; notice: string }

// Outdoor spaces first, then compound names before the generic words they contain.
export const SPACE_TYPES: SpaceType[] = [
  { id: 'cochera', name: 'Cochera', words: 'cocheras?|garages?|garajes?|estacionamientos?|cajon(?:es)? de estacionamiento|carports?', size: [3, 5.5], min: [2.6, 5], zone: 'front', outdoor: 'parking' },
  { id: 'patioServicio', name: 'Patio de servicio', words: 'patios? de servicio|patios? de tendido|tendederos?', size: [3, 2.5], min: [1.6, 1.6], zone: 'service', outdoor: 'courtyard' },
  { id: 'alberca', name: 'Alberca', words: 'albercas?|piscinas?|chapoteaderos?|jacuzzis?', size: [7, 3.5], min: [4, 2.5], zone: 'social', outdoor: 'landscape' },
  { id: 'asador', name: 'Área de asador', words: 'areas? de asador|asador(?:es)?|bbq|barbacoas?', size: [3, 2.5], min: [2, 2], zone: 'social', outdoor: 'courtyard' },
  { id: 'juegos', name: 'Área de juegos', words: 'areas? de juegos|juegos infantiles', size: [4, 3], min: [2.5, 2.5], zone: 'social', outdoor: 'landscape' },
  { id: 'terraza', name: 'Terraza', words: 'terrazas?|porches?|porticos?|pergolas?|balcon(?:es)?', size: [4, 3], min: [2, 2], zone: 'social', outdoor: 'courtyard' },
  { id: 'jardin', name: 'Jardín', words: 'jardin(?:es)?|areas? verdes?', size: [0, 4], min: [2, 2], zone: 'social', outdoor: 'landscape' },
  { id: 'patio', name: 'Patio', words: 'patios?', size: [0, 3], min: [2, 2], zone: 'service', outdoor: 'courtyard' },
  { id: 'cuartoServicio', name: 'Cuarto de servicio', words: '(?:cuartos?|recamaras?|habitacion(?:es)?) de servicio', size: [3, 3], min: [2.4, 2.4], zone: 'service' },
  { id: 'cuartoMaquinas', name: 'Cuarto de máquinas', words: 'cuartos? de maquinas', size: [2, 2.5], min: [1.5, 1.5], zone: 'service' },
  { id: 'lavanderia', name: 'Lavandería', words: 'lavanderias?|cuartos? de lavado|areas? de lavado', size: [2.2, 2.4], min: [1.5, 1.8], zone: 'service' },
  { id: 'salaTv', name: 'Sala de TV', words: 'salas? de (?:tv|television)|cuartos? de (?:tv|television|juegos)|family room|salas? familiar(?:es)?|ludotecas?', size: [3.5, 3.5], min: [2.7, 2.7], zone: 'private' },
  { id: 'salaJuntas', name: 'Sala de juntas', words: 'salas? de (?:juntas|reuniones|conferencias)', size: [4, 5], min: [3, 3.5], zone: 'work' },
  { id: 'salon', name: 'Salón de usos múltiples', words: 'salon(?:es)? de (?:eventos|fiestas|usos multiples)', size: [8, 12], min: [5, 6], zone: 'work' },
  { id: 'recepcion', name: 'Recepción', words: 'recepcion(?:es)?|salas? de espera|lobby', size: [4, 3.5], min: [2.4, 2.4], zone: 'front' },
  { id: 'recibidor', name: 'Recibidor', words: 'recibidor(?:es)?|vestibulos?|halls? de acceso', size: [2.2, 2.2], min: [1.5, 1.5], zone: 'front' },
  { id: 'salaComedor', name: 'Sala-comedor', words: '(?:salas?|estancias?)(?:[- ]| y )comedor(?:es)?', size: [4.5, 6], min: [3, 4.5], zone: 'social' },
  { id: 'cocinaComedor', name: 'Cocina-comedor', words: 'cocinas?(?:[- ]| y )comedor(?:es)?', size: [3.6, 4.6], min: [2.6, 3.4], zone: 'social' },
  { id: 'medioBano', name: 'Medio baño', words: 'medios? banos?|banos? de visitas?|toilets?|tocador(?:es)?', size: [1.3, 1.8], min: [1, 1.5], zone: 'social' },
  { id: 'sanitario', name: 'Sanitario', words: 'sanitarios?|wc', size: [1.8, 2.4], min: [1.2, 1.8], zone: 'service' },
  { id: 'vestidor', name: 'Vestidor', words: 'vestidor(?:es)?|walk[- ]?in[- ]?closets?', size: [1.8, 2.2], min: [1.2, 1.5], zone: 'private' },
  { id: 'recamaraPrincipal', name: 'Recámara principal', words: '(?:recamaras?|habitacion(?:es)?|dormitorios?|cuartos?) (?:principal(?:es)?|matrimonial(?:es)?)|suites?|master', size: [4, 4.2], min: [3, 3], zone: 'private' },
  { id: 'bano', name: 'Baño', words: '(?:cuartos? de )?banos?(?: completos?| compartidos?| privados?| propios?)?|regaderas?', size: [1.7, 2.6], min: [1.2, 2], zone: 'private' },
  { id: 'sala', name: 'Sala', words: 'salas?|estancias?|living', size: [4, 3.8], min: [3, 3], zone: 'social' },
  { id: 'comedor', name: 'Comedor', words: 'comedor(?:es)?', size: [3.5, 3.2], min: [2.6, 2.6], zone: 'social' },
  { id: 'desayunador', name: 'Desayunador', words: 'desayunador(?:es)?', size: [2.5, 2.5], min: [1.8, 1.8], zone: 'social' },
  { id: 'cocineta', name: 'Cocineta', words: 'cocinetas?|kitchenettes?', size: [2.2, 2.4], min: [1.5, 1.8], zone: 'service' },
  { id: 'cocina', name: 'Cocina', words: 'cocinas?', size: [3, 3.2], min: [2.2, 2.4], zone: 'social' },
  { id: 'despensa', name: 'Despensa', words: 'despensas?|alacenas?', size: [1.5, 1.8], min: [1, 1.2], zone: 'service' },
  { id: 'estudio', name: 'Estudio', words: 'estudios?|bibliotecas?|home office', size: [3, 3.2], min: [2.4, 2.4], zone: 'work' },
  { id: 'consultorio', name: 'Consultorio', words: 'consultorios?', size: [3.5, 3.8], min: [2.8, 3], zone: 'work' },
  { id: 'oficina', name: 'Oficina', words: 'oficinas?|privados?|despachos?|cubiculos?|direccion(?:es)?|administracion(?:es)?|gerencias?|coordinacion(?:es)?', size: [3, 3.5], min: [2.4, 2.6], zone: 'work' },
  { id: 'areaTrabajo', name: 'Área de trabajo', words: 'areas? de trabajo|areas? operativas?|open space|coworking', size: [6, 5], min: [3, 3], zone: 'work' },
  { id: 'aula', name: 'Aula', words: 'aulas?|salon(?:es)? de clases?', size: [6, 7], min: [5, 6], zone: 'work' },
  { id: 'local', name: 'Local comercial', words: 'local(?:es)? comercial(?:es)?|local(?:es)?|tiendas?|comercios?', size: [4, 6], min: [3, 4], zone: 'front' },
  { id: 'taller', name: 'Taller', words: 'taller(?:es)?', size: [5, 6], min: [3, 4], zone: 'work' },
  { id: 'gimnasio', name: 'Gimnasio', words: 'gimnasios?|gym', size: [4, 5], min: [3, 3], zone: 'work' },
  { id: 'bodega', name: 'Bodega', words: 'bodegas?|almacen(?:es)?|trasteros?', size: [3, 4], min: [1.5, 2], zone: 'service' },
  { id: 'departamento', name: 'Departamento', words: 'departamentos?|apartamentos?|deptos?', size: [6, 8], min: [3.7, 6], zone: 'unit' },
  { id: 'recamara', name: 'Recámara', words: 'recamaras?|habitacion(?:es)?|dormitorios?|alcobas?', size: [3.2, 3.4], min: [2.7, 2.8], zone: 'private' },
  { id: 'cuarto', name: 'Cuarto', words: 'cuartos?|cuartitos?', size: [3.2, 3.4], min: [2.7, 2.8], zone: 'private' },
]
const GENERIC: SpaceType = { id: 'otro', name: 'Espacio', words: '', size: [3, 3.5], min: [1.5, 1.5], zone: 'work' }
const TYPE = new Map(SPACE_TYPES.map(t => [t.id, t]))
const typeOf = (id: string) => TYPE.get(id) ?? GENERIC
const COLORS: Record<Zone | 'bath' | 'hall' | 'stair', string> = { front: '#d7c7af', social: '#d8cbb6', unit: '#cdbbce', work: '#d5c1b0', service: '#c7d3bd', private: '#bcc8db', bath: '#b6cbd0', hall: '#e0d9cc', stair: '#d9d3c7' }
const UNIT_ROOMS = new Set(['recamara', 'recamaraPrincipal', 'cuarto', 'bano', 'medioBano', 'sala', 'comedor', 'salaComedor', 'cocina', 'cocinaComedor', 'cocineta'])

const normalize = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
const WORDS: Record<string, number> = { un: 1, una: 1, uno: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7, ocho: 8, nueve: 9, diez: 10, once: 11, doce: 12, quince: 15, veinte: 20 }
const QTY = `(\\d+|${Object.keys(WORDS).join('|')})`
const NUM = '(\\d+(?:[.,]\\d+)?)'
const number = (s: string) => WORDS[s] ?? Number(s.replace(',', '.'))
const r2 = (n: number) => Math.round(n * 100) / 100
const up = (n: number) => Math.ceil(n * 20 - 1e-9) / 20
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

/** Finds the vocabulary entry for a free-form space name, as written by the AI or the user. */
export function spaceTypeFor(name: string): SpaceType {
  const text = ` ${normalize(name)} `
  return SPACE_TYPES.find(t => new RegExp(`\\b(?:${t.words})\\b`).test(text)) ?? GENERIC
}
/** Typical measurements for a named space; used to complete programs without measurements. */
export function typicalSize(name: string): [number, number] {
  const type = spaceTypeFor(name)
  return type.size[0] ? [...type.size] : [Math.max(4, type.size[1]), type.size[1]]
}

function levelsFrom(text: string, category: string): number | null {
  const explicit = text.match(new RegExp(`\\b${QTY}\\s+(?:plantas|pisos|niveles)\\b`))
  if (explicit) return number(explicit[1])
  if (/\b(?:tercer(?:o)? (?:piso|nivel)|triplex)\b/.test(text)) return 3
  if (/\b(?:planta alta|segundo (?:piso|nivel)|dos pisos|duplex)\b/.test(text)) return 2
  if (/\b(?:una (?:sola )?planta|un (?:solo )?(?:piso|nivel))\b/.test(text)) return 1
  if (/dos plantas|duplex/.test(category)) return 2
  return null
}
function carsFrom(text: string): number | null {
  const m = text.match(new RegExp(`\\b(?:para|de|con)\\s+${QTY}\\s+(?:autos?|carros?|coches?|vehiculos?|camionetas?|cajon(?:es)?|lugar(?:es)?)\\b`)) ?? text.match(new RegExp(`\\b${QTY}\\s+(?:autos?|carros?|coches?|vehiculos?|cajon(?:es)?|lugar(?:es)? de estacionamiento)\\b`))
  if (m) return number(m[1])
  if (/\b(?:cochera|garage|garaje) doble|doble (?:cochera|garage|garaje)\b/.test(text)) return 2
  if (/\b(?:cochera|garage|garaje) triple\b/.test(text)) return 3
  return null
}

function defaultsFor(category: string, text: string): { spaces: DesignSpace[]; levels: number | null; note: string } {
  const s = (type: string, count = 1): DesignSpace => ({ type, name: typeOf(type).name, count, width: null, depth: null })
  const all = `${category} ${text}`
  if (/oficina|consultorio/.test(all)) return { spaces: [s('recepcion'), s(/consultorio/.test(all) ? 'consultorio' : 'oficina', 2), s('salaJuntas'), s('sanitario', 2)], levels: null, note: 'Programa base de oficinas: recepción, dos privados, sala de juntas y sanitarios.' }
  if (/bodega|industrial/.test(all)) return { spaces: [{ ...s('bodega'), width: 8, depth: 12 }, s('oficina'), s('sanitario')], levels: null, note: 'Programa base de bodega: nave de 8 × 12 m, oficina y sanitario.' }
  if (/local|comercial/.test(all)) return { spaces: [s('local', 2), s('sanitario')], levels: null, note: 'Programa base comercial: dos locales y sanitario.' }
  if (/departament|apartament|edificio/.test(all)) return { spaces: [s('departamento', 4)], levels: null, note: 'Programa base: cuatro departamentos de una recámara.' }
  if (/dos plantas/.test(all)) return { spaces: [s('sala'), s('comedor'), s('cocina'), s('medioBano'), s('recamaraPrincipal'), s('recamara', 2), s('bano', 2)], levels: 2, note: 'Programa base de casa en dos plantas: sala, comedor, cocina y medio baño abajo; tres recámaras y dos baños arriba.' }
  return { spaces: [s('salaComedor'), s('cocina'), s('recamara', 2), s('bano')], levels: null, note: 'Programa base de vivienda: sala-comedor, cocina, dos recámaras y un baño.' }
}

/** Unit mode: bedrooms and baths written next to "departamentos" describe each unit, not the building. */
function applyUnits(spaces: DesignSpace[], notes: string[]): { spaces: DesignSpace[]; unit: DesignBrief['unit'] } {
  const units = spaces.filter(s => s.type === 'departamento')
  if (!units.length) return { spaces, unit: null }
  const total = (ids: string[]) => spaces.filter(s => ids.includes(s.type)).reduce((t, s) => t + s.count, 0)
  const count = units.reduce((t, s) => t + s.count, 0)
  const beds = total(['recamara', 'recamaraPrincipal', 'cuarto']), baths = total(['bano'])
  // An AI program may list all bedrooms of the building; a sentence usually states them per unit.
  const bedrooms = Math.min(4, beds >= count * 2 && beds % count === 0 && count > 1 ? beds / count : beds || 1)
  const unit = { bedrooms, baths: Math.min(3, Math.max(1, baths >= count * 2 && baths % count === 0 && count > 1 ? baths / count : baths || 1)) }
  notes.push(`Cada departamento: ${plural(unit.bedrooms, 'recámara', 'recámaras')}, ${plural(unit.baths, 'baño', 'baños')}, estancia-comedor y cocina.`)
  return { spaces: spaces.filter(s => !UNIT_ROOMS.has(s.type)), unit }
}

/** Local interpreter: counts, measurements and outdoor areas from free Spanish text. */
export function briefFromText(description: string, category = ''): DesignBrief {
  const cat = normalize(category)
  let text = ` ${normalize(description)} `.replace(/\s+/g, ' ')
    .replace(/\b(?:terreno|solar|lote|predio)\s*(?:(?:es\s+)?de|mide|con)?\s*[\d.,]+\s*(?:m(?:etros)?\s*)?(?:x|×|por)\s*[\d.,]+(?:\s*m(?:etros)?)?/g, ' ')
    .replace(new RegExp(`\\b${QTY}\\s+banos?\\s+y\\s+medio\\b`, 'g'), (_, q) => `${q} banos y un medio bano`)
  const levels = levelsFrom(text, cat), cars = carsFrom(text)
  const notes: string[] = []
  const spaces: DesignSpace[] = []
  let principalByArticle = false
  for (const type of SPACE_TYPES) {
    const re = new RegExp(`(?:\\b(sin|cada|la|el|las|los|su|sus)\\s+)?(?:\\b${QTY}\\s+)?\\b(?:${type.words})\\b(?:\\s*(?:de|:|con medidas de)?\\s*${NUM}\\s*(?:m(?:ts?|etros)?\\.?\\s*)?(?:x|×|por)\\s*${NUM}(?:\\s*m(?:ts?|etros)?\\b\\.?)?|\\s*de\\s*${NUM}\\s*(?:m2|m²|mts2|metros cuadrados))?`, 'g')
    const found: { article?: string; count: number | null; width: number | null; depth: number | null; plural: boolean }[] = []
    text = text.replace(re, (_m, article?: string, qty?: string, w?: string, d?: string, area?: string) => {
      if (article === 'sin') return ' '
      let width = w ? number(w) : null, depth = d ? number(d) : null
      if (area && !w) { const a = number(area); if (a >= 1 && a <= 5000) { const side = type.size[0] ? Math.sqrt(a * type.size[0] / type.size[1]) : Math.sqrt(a); width = r2(side); depth = r2(a / side) } }
      if (width !== null && depth !== null && !(width >= .8 && depth >= .8 && width <= 200 && depth <= 200)) { width = null; depth = null }
      found.push({ article, count: qty ? number(qty) : null, width, depth, plural: /(?:banos|sanitarios|regaderas)\b/.test(_m) })
      return ' '
    })
    if (!found.length) continue
    const numeric = found.filter(f => f.count !== null && f.count > 0)
    const referenceDims = found.find(f => f.count === null && f.article && f.width !== null)
    const bareDims = found.filter(f => f.count === null && !f.article && f.width !== null)
    // "Baños" without a number in a school, gym or office means one for women and one for men.
    const pairOfBaths = !numeric.length && !bareDims.length && found.some(f => f.plural && f.count === null) && !/casa|vivienda|cabana|residencia|hogar|departament|apartament|recamara/.test(`${cat} ${normalize(description)}`)
    if (pairOfBaths) notes.push(`${type.name}: se proponen dos (mujeres y hombres). Escribe la cantidad para cambiarla.`)
    let entries: Array<{ count: number | null; width: number | null; depth: number | null }> = numeric.length || bareDims.length ? [...numeric, ...bareDims.map(f => ({ ...f, count: 1 }))] : found.some(f => f.article !== 'cada') ? [{ count: pairOfBaths ? 2 : 1, width: referenceDims?.width ?? null, depth: referenceDims?.depth ?? null }] : []
    if (referenceDims) entries = entries.map(e => e.width === null ? { ...e, width: referenceDims.width, depth: referenceDims.depth } : e)
    if (type.id === 'recamaraPrincipal' && !numeric.length && found.some(f => f.article)) principalByArticle = true
    for (const e of entries) spaces.push({ type: type.id, name: type.name, count: Math.min(40, Math.max(1, Math.round(e.count ?? 1))), width: e.width, depth: e.depth })
  }
  // "3 recámaras, la recámara principal con vestidor" describes one of the three.
  const bedrooms = spaces.filter(s => s.type === 'recamara')
  if (principalByArticle && bedrooms.reduce((t, s) => t + s.count, 0) >= 2) { const first = bedrooms[0]; first.count -= 1; if (!first.count) spaces.splice(spaces.indexOf(first), 1) }
  return finishBrief(spaces, { levels, cars, notes, category: cat, text: normalize(description), source: 'texto' })
}

function finishBrief(input: DesignSpace[], o: { levels: number | null; cars: number | null; notes: string[]; category: string; text: string; source: DesignBrief['source'] }): DesignBrief {
  let spaces = input.map(s => ({ ...s }))
  const sp = (type: string, count = 1): DesignSpace => ({ type, name: typeOf(type).name, count, width: null, depth: null })
  const units = o.source !== 'programa' && o.text.match(new RegExp(`\\b(?:${typeOf('departamento').words})\\b`))
  if (units && !spaces.some(s => s.type === 'departamento')) spaces.push(sp('departamento'))
  const unitPlural = /\b(?:departamentos|apartamentos|deptos)\b/.test(o.text)
  const unitSpace = spaces.find(s => s.type === 'departamento')
  if (unitSpace && unitSpace.count === 1 && unitPlural && !new RegExp(`\\b${QTY}\\s+(?:departamentos|apartamentos|deptos)`).test(o.text)) { unitSpace.count = 4; o.notes.push('No se indicó cuántos departamentos: se proponen 4. Escribe la cantidad para cambiarla.') }
  const applied = applyUnits(spaces, o.notes)
  spaces = applied.spaces
  let levels = o.levels
  const interior = spaces.filter(s => !typeOf(s.type).outdoor)
  const building = /casa|vivienda|cabana|residencia|hogar|oficina|consultorio|local|bodega|departament|edificio|habitacion|recamara|cuarto|cocina|bano|construir|construccion/
  const outdoorOnly = /patio|jardin|terraza|alberca|recreativ/.test(o.category) && !building.test(o.text)
  if (!interior.length && !outdoorOnly && (building.test(`${o.category} ${o.text}`) || !spaces.length)) {
    const base = defaultsFor(o.category, o.text)
    spaces = [...base.spaces, ...spaces]; levels ??= base.levels
    o.notes.push(`${base.note} Agrega o cambia espacios en la descripción para ajustarlo.`)
  } else if (o.source !== 'programa' && !applied.unit && /\b(?:casa|casita|vivienda|cabana|residencia|hogar)\b/.test(o.text)) {
    // A dwelling described by a few spaces still needs the basic ones; they are added and reported, never hidden.
    const has = (ids: string[]) => spaces.some(s => ids.includes(s.type)), added: string[] = []
    if (!has(['sala', 'salaComedor', 'cocinaComedor'])) { spaces.unshift(sp('salaComedor')); added.push('sala-comedor') }
    if (!has(['cocina', 'cocineta', 'cocinaComedor'])) { spaces.push(sp('cocina')); added.push('cocina') }
    if (!has(['recamara', 'recamaraPrincipal', 'cuarto'])) { spaces.push(sp('recamara', 2)); added.push('dos recámaras') }
    if (!has(['bano', 'medioBano', 'sanitario'])) { spaces.push(sp('bano')); added.push('baño') }
    if (added.length) o.notes.push(`Se agregaron ${added.join(', ')} porque una vivienda los necesita; quítalos de la descripción si no aplican.`)
  }
  let cars = 0
  const parking = spaces.filter(s => s.type === 'cochera')
  // "Departamentos / locales con estacionamiento" without a number: one space per unit.
  const perUnit = applied.unit ? spaces.filter(s => s.type === 'departamento').reduce((t, s) => t + s.count, 0) : spaces.filter(s => s.type === 'local').reduce((t, s) => t + s.count, 0)
  if (parking.length) cars = Math.min(40, o.cars ?? Math.max(1, perUnit, parking.reduce((t, s) => t + s.count, 0)))
  else if (o.cars) cars = Math.min(40, o.cars)
  spaces = spaces.filter(s => s.type !== 'cochera')
  if (levels !== null && levels > 3) { o.notes.push(`Se solicitaron ${levels} niveles; este diseñador propone hasta 3.`); levels = 3 }
  const covered = cars > 0 && /\b(?:techad[ao]s?|cubiert[ao]s?|bajo techo|garage|garaje)\b/.test(o.text)
  return { spaces, levels: levels !== null && levels >= 1 ? levels : null, cars, unit: applied.unit, notes: o.notes, source: o.source, ...(covered ? { covered } : {}) }
}

/** Program from the AI interpretation (or the measured-program form). Measurements stay explicit only when given. */
export function briefFromProgram(program: ArchitecturalProgram, description = '', category = '', source: DesignBrief['source'] = 'ia'): DesignBrief {
  const text = normalize(description), local = briefFromText(description, category)
  const spaces: DesignSpace[] = []
  for (const room of program.rooms) {
    const name = room.name.trim().slice(0, 60)
    if (!name) continue
    const type = spaceTypeFor(name)
    const measured = [room.width, room.depth].every(n => typeof n === 'number' && Number.isFinite(n) && n >= .8 && n <= 200)
    const fromText = !measured ? local.spaces.find(s => s.type === type.id && s.width !== null) : undefined
    const count = Math.min(40, Math.max(1, Math.round(room.count || 1)))
    spaces.push({ type: type.id, name: name.charAt(0).toUpperCase() + name.slice(1), count, width: measured ? room.width : fromText?.width ?? null, depth: measured ? room.depth : fromText?.depth ?? null })
  }
  if (!spaces.some(s => !typeOf(s.type).outdoor)) return { ...local, notes: [...local.notes], source: local.source }
  // A measured program is taken as written: parking only when it lists a garage.
  const brief = finishBrief(spaces, { levels: local.levels, cars: source === 'programa' ? null : carsFrom(text), notes: [...program.notes.slice(0, 6).map(n => String(n).slice(0, 300))], category: normalize(category), text, source })
  if (source !== 'programa' && !brief.cars && local.cars) brief.cars = local.cars
  return brief
}

// ---------------------------------------------------------------- layout

interface Spec { name: string; type: SpaceType; w: number; d: number; explicit: boolean; color: string; unit?: number }
interface OutdoorSpec { name: string; type: SpaceType; w: number; d: number; explicit: boolean }
type Rect = { x: number; y: number; width: number; depth: number }
interface Slot { spec: Spec; across: number; along: number; y: number; x?: number }
interface Section { kind: 'corridor' | 'enfilade'; left: Slot[]; right: Slot[]; cells: Slot[]; start: number; end: number }
interface Pocket { spec: Spec; x: number; across: number }
interface LevelPlan { section: Section | null; pockets: Pocket[]; emptyPocket: number }
interface Band { y: number; depth: number; transverse: boolean }
type Mode = 'double' | 'single' | 'row'
type Orientation = 'depth' | 'depth-flip' | 'width-east' | 'width-west'
type Parking = 'none' | 'under' | 'front' | 'side-left' | 'side-right'
interface Candidate { mode: Mode; orientation: Orientation; parking: Parking; levels: LevelPlan[]; Wl: number; Wr: number; width: number; length: number; envelope: Rect; parkingRect: Rect | null; scale: number; relax: number; score: number; band: Band | null; front: number; keepOutdoor: boolean; row?: { spec: Spec; w: number; d: number }[] }

const CORRIDOR = 1.2, MARGIN = .2, GAP = .1, ROOM_HEIGHT = 2.8, LEVEL_HEIGHT = 3, CAR_WIDTH = 2.6, CAR_DEPTH = 5.5
const STAIR_WIDTH = 1, STAIR_STEPS = Math.ceil(LEVEL_HEIGHT / .18), STAIR_RUN = r2(STAIR_STEPS * .25)
// A transverse flight needs its 0.9 m bottom landing, the run and a clearance to the side wall.
const TRANSVERSE_MIN = r2(1 + STAIR_RUN + .35)
const BASE_WIDTHS = [2.4, 2.7, 3, 3.3, 3.6, 4, 4.5, 5, 5.5, 6, 7, 8, 9, 10, 12, 15]
const ZONE_RANK: Record<Zone, number> = { front: 0, social: 1, unit: 2, work: 3, service: 4, private: 5 }

function unitAlong(across: number, bedrooms: number, baths: number): number | null {
  if (bedrooms === 0) { if (across < 2.6) return null; return up(Math.max(3, 24 / across)) + up(Math.max(1.5, 4 / across)) }
  const inner = across - 1
  if (inner < 2.6) return null
  return up(Math.max(3, 20 / across)) + bedrooms * up(Math.max(2.8, 10.5 / inner)) + baths * up(Math.max(1.5, 4.2 / inner))
}

function fit(spec: Spec, W: number, scale: number, unit: DesignBrief['unit']): { across: number; along: number } | null {
  if (spec.unit !== undefined && unit) {
    if (spec.explicit) { const o = [[spec.w, spec.d], [spec.d, spec.w]].filter(([a]) => a <= W + 1e-6 && a >= 3.6).sort((p, q) => q[0] - p[0])[0]; return o ? { across: o[0], along: o[1] } : null }
    const across = Math.min(W, 9), along = unitAlong(across, unit.bedrooms, unit.baths)
    return along === null ? null : { across, along }
  }
  if (spec.explicit) {
    const k = scale < .8 ? .9 : 1
    const options = [[spec.w * k, spec.d * k], [spec.d * k, spec.w * k]].filter(([a]) => a <= W + 1e-6).sort((p, q) => q[0] - p[0])
    return options.length ? { across: r2(options[0][0]), along: r2(options[0][1]) } : null
  }
  const [a, b] = spec.type.min, lo = Math.min(a, b), hi = Math.max(a, b)
  if (W < lo - 1e-6) return null
  // Small rooms do not stretch across a very wide wing; the rest of that band stays open.
  const across = Math.min(W, Math.max(spec.w, spec.d) * 1.35, Math.max(hi, 2.4) * 2.2)
  const area = spec.w * spec.d * scale * scale
  return { across: r2(across), along: up(Math.max(across >= hi ? lo : hi, area / across)) }
}

function orderSpecs(specs: Spec[]): Spec[] {
  const by = (zone: Zone) => specs.filter(s => s.type.zone === zone)
  const priv = by('private'), principal = priv.filter(s => s.type.id === 'recamaraPrincipal'), dressing = priv.filter(s => s.type.id === 'vestidor')
  const baths = priv.filter(s => s.type.id === 'bano'), beds = priv.filter(s => s.type.id === 'recamara' || s.type.id === 'cuarto')
  const others = priv.filter(s => ![...principal, ...dressing, ...baths, ...beds].includes(s))
  const seq: Spec[] = [...principal, ...dressing]
  if (principal.length && baths.length) seq.push(baths.shift()!)
  const every = baths.length ? Math.max(1, Math.ceil(beds.length / baths.length)) : Infinity
  beds.forEach((bed, i) => { seq.push(bed); if ((i + 1) % every === 0 && baths.length) seq.push(baths.shift()!) })
  seq.push(...baths, ...others)
  const rest = specs.filter(s => s.type.zone !== 'private' && s.type.id !== 'otro')
  return [...rest.sort((a, b) => ZONE_RANK[a.type.zone] - ZONE_RANK[b.type.zone]), ...specs.filter(s => s.type.id === 'otro'), ...seq]
}

function splitLevels(specs: Spec[], levels: number, weights?: number[]): Spec[][] {
  if (levels <= 1) return [specs]
  const area = specs.map(s => s.w * s.d), total = area.reduce((a, b) => a + b, 0)
  const w = weights ?? Array<number>(levels).fill(1), wt = w.reduce((a, b) => a + b, 0)
  const out: Spec[][] = []
  let start = 0
  for (let k = 1; k < levels; k++) {
    const target = total * w.slice(0, k).reduce((a, b) => a + b, 0) / wt
    let best = start + 1, bestCost = Infinity
    for (let i = start + 1; i <= specs.length - (levels - k); i++) {
      const before = area.slice(0, i).reduce((a, b) => a + b, 0)
      const zoneBreak = specs[i - 1].type.zone !== 'private' && specs[i]?.type.zone === 'private'
      const cost = Math.abs(before - target) - (zoneBreak ? total * .12 : 0)
      if (cost < bestCost) { bestCost = cost; best = i }
    }
    out.push(specs.slice(start, best)); start = best
  }
  out.push(specs.slice(start))
  return out
}

/** Level assignments worth trying: balanced by area, weighted by the room each level offers, and day / night. */
function splitVariants(specs: Spec[], levels: number, capacity: number[]): Spec[][][] {
  if (levels <= 1) return [[specs]]
  const out = [splitLevels(specs, levels), splitLevels(specs, levels, capacity)]
  const day = specs.filter(s => s.type.zone !== 'private'), night = specs.filter(s => s.type.zone === 'private')
  if (day.length && night.length >= levels - 1) out.push([day, ...splitLevels(night, levels - 1)])
  const seen = new Set<string>()
  return out.filter(split => { const key = split.map(l => l.length).join(','); if (seen.has(key)) return false; seen.add(key); return true })
}

/** Stair hall shared by all levels at the same place: a flight across the building when it is wide enough, else along it. */
function makeBand(width: number, levels: number, y: number): Band | null {
  if (levels < 2) return null
  if (width >= TRANSVERSE_MIN) return { y, depth: r2((levels - 1) * (STAIR_WIDTH + .05) - .05 + .1 + CORRIDOR), transverse: true }
  if (width < (levels - 1) * (STAIR_WIDTH + .05) + .2 + 1) return null
  return { y, depth: r2((levels > 2 ? .9 : .1) + STAIR_RUN + .9), transverse: false }
}
const walkwayX = (levels: number) => r2(.1 + (levels - 1) * (STAIR_WIDTH + .05) + .1)
/** Where a door on the hall's front wall can open without meeting a flight, inside [x, x + across]. */
function bandDoor(band: Band, width: number, levels: number, x: number, across: number): number | null {
  const fits = (d: number) => d >= x + .05 - 1e-6 && d + .9 <= x + across - .05 + 1e-6 ? r2(d) : null
  if (band.transverse) return fits(.1) ?? (width - 1 >= 1 + STAIR_RUN + .1 ? fits(width - 1) : null)
  return fits(Math.max(x + .1, walkwayX(levels)))
}

function planCorridor(level: Spec[], Wl: number, Wr: number, single: boolean, scale: number, unit: DesignBrief['unit'], start: number): Section | null {
  const section: Section = { kind: 'corridor', left: [], right: [], cells: [], start, end: start }
  let lenL = start, lenR = start
  for (const spec of level) {
    const l = fit(spec, Wl, scale, unit), r = single ? null : fit(spec, Wr, scale, unit)
    if (!l && !r) return null
    const left = l && (!r || lenL + l.along <= lenR + r.along + 1e-6)
    if (left) { section.left.push({ spec, ...l!, y: lenL }); lenL = r2(lenL + l!.along) } else { section.right.push({ spec, ...r!, y: lenR }); lenR = r2(lenR + r!.along) }
  }
  // Small differences are absorbed by the last room so the façade stays flush.
  const flush = (slots: Slot[], short: number, long: number) => { const last = slots.at(-1); if (last && long - short > 1e-6 && long - short <= 1.5 && (last.along + long - short) <= last.across * 2.6) { last.along = r2(last.along + long - short); return long } return short }
  if (!single) { if (lenL < lenR) lenL = flush(section.left, lenL, lenR); else if (lenR < lenL) lenR = flush(section.right, lenR, lenL) }
  section.end = Math.max(lenL, lenR)
  return section
}

/** Depth of a typical-size space when it takes exactly `across` metres; null when it would be too narrow or too elongated. */
function alongFor(spec: Spec, across: number, scale: number): number | null {
  if (spec.explicit || spec.unit !== undefined) return null
  const [a, b] = spec.type.min, lo = Math.min(a, b), hi = Math.max(a, b)
  if (across < lo - 1e-6) return null
  const along = up(Math.max(across >= hi ? lo : hi, spec.w * spec.d * scale * scale / across))
  return Math.max(along / across, across / along) > 2.4 ? null : along
}

/** Open plan (living → dining → kitchen…), only for levels without bedrooms or baths. Paired: two spaces share a row when that shortens the plan. */
function planEnfilade(level: Spec[], width: number, scale: number, unit: DesignBrief['unit'], start: number, paired: boolean): Section | null {
  if (level.some(s => s.type.zone === 'private' || s.unit !== undefined)) return null
  const cells: Slot[] = []
  let y = start
  for (let i = 0; i < level.length; i++) {
    const spec = level[i], f = fit(spec, width, scale, unit)
    if (paired && i + 1 < level.length) {
      const next = level[i + 1], g = fit(next, width, scale, unit)
      let best: { a: number; along: number; cost: number } | null = null
      for (let a = 1.5; a <= width - 1.5 + 1e-6; a = r2(a + .15)) {
        const l = alongFor(spec, a, scale), r = alongFor(next, r2(width - a), scale)
        if (l === null || r === null) continue
        const along = Math.max(l, r)
        if (Math.max(along / a, a / along, along / (width - a), (width - a) / along) > 2.4) continue
        const cost = along + Math.abs(l - r) * .3
        if (!best || cost < best.cost) best = { a, along, cost }
      }
      if (best && (!f || !g || best.along < f.along + g.along - .3)) {
        cells.push({ spec, across: best.a, along: best.along, y, x: 0 }, { spec: next, across: r2(width - best.a), along: best.along, y, x: best.a })
        y = r2(y + best.along); i++
        continue
      }
    }
    if (!f || f.across < 1.2) return null
    cells.push({ spec, ...f, y }); y = r2(y + f.along)
  }
  return { kind: 'enfilade', left: [], right: [], cells, start, end: y }
}

/** Upper floors over a covered garage: one or two spaces take the band in front of the stair hall. */
function choosePockets(level: Spec[], width: number, depth: number, scale: number, band: Band, levels: number): { pockets: Pocket[]; rest: Spec[]; empty: number } {
  const half = r2(width / 2)
  const two: Array<[number, number]> = [[0, half], [half, r2(width - half)]]
  const layout = two.every(([x, a]) => a >= 2.4 && bandDoor(band, width, levels, x, a) !== null) ? two : [[0, width] as [number, number]]
  const pockets: Pocket[] = []
  let rest = [...level], empty = 0
  for (const [x, across] of layout) {
    const ok = (s: Spec) => {
      if (s.unit !== undefined || s.explicit || bandDoor(band, width, levels, x, across) === null) return false
      const [a, b] = s.type.min
      if (Math.min(across, depth) < Math.min(a, b) - 1e-6 || Math.max(across, depth) < Math.max(a, b) - 1e-6) return false
      // Compared with the typical size: a generous room over the garage beats an empty slab when the program is tight.
      return across * depth / (s.w * s.d) <= 2.2
    }
    const pick = rest.find(s => ok(s) && s.type.zone === 'private' && s.type.id !== 'bano' && s.type.id !== 'vestidor') ?? rest.find(ok)
    if (pick) { pockets.push({ spec: pick, x, across }); rest = rest.filter(s => s !== pick) } else empty += across * depth
  }
  return { pockets, rest, empty: r2(empty) }
}

const sideEnd = (slots: Slot[], start: number) => slots.reduce((t, s) => Math.max(t, s.y + s.along), start)

/** Living spaces, kitchens and reception belong on the ground floor: how many ended up above it. */
function misplacedCount(levels: LevelPlan[]): number {
  return levels.slice(1).reduce((t, l) => t + [...(l.section ? [...l.section.left, ...l.section.right, ...l.section.cells] : []), ...l.pockets].filter(s => s.spec.type.zone === 'social' || s.spec.type.zone === 'front').length, 0)
}

function scoreCandidate(c: Omit<Candidate, 'score'>, levelsCount: number, covered = false): number {
  let waste = 0, aspect = 0, ragged = 0, overhang = 0
  const misplaced = misplacedCount(c.levels)
  const shape = (s: { spec: Spec; across: number; along: number }, W: number) => {
    waste += (W - s.across) * s.along + Math.max(0, s.across * s.along - s.spec.w * s.spec.d) * .5
    aspect += Math.max(0, Math.max(s.along / s.across, s.across / s.along) - 2.2) * 15
  }
  const groundEnd = c.levels[0]?.section?.end ?? c.front
  for (const [i, level] of c.levels.entries()) {
    const sec = level.section
    if (sec?.kind === 'corridor') {
      waste += CORRIDOR * (sec.end - sec.start)
      sec.left.forEach(s => shape(s, c.Wl)); sec.right.forEach(s => shape(s, c.Wr))
      if (c.mode === 'double') ragged += Math.abs(sideEnd(sec.left, sec.start) - sideEnd(sec.right, sec.start)) * 1.5
    } else if (sec) sec.cells.forEach(s => shape(s, s.x !== undefined ? s.across : c.width))
    level.pockets.forEach(pk => shape({ spec: pk.spec, across: pk.across, along: c.front }, pk.across))
    waste += level.emptyPocket * .3
    if (i > 0) overhang += Math.max(0, (sec?.end ?? 0) - groundEnd) * c.width
  }
  if (c.band) waste += c.band.depth * c.width * .35 * c.levels.length
  const rowBonus = c.mode === 'row' ? -120 : c.mode === 'single' ? 15 : 0
  const flip = c.orientation === 'depth' ? 0 : c.orientation === 'depth-flip' ? 1 : 4
  // Building over the garage is the efficient norm on narrow lots; an explicit "cochera techada" makes it a requirement in practice.
  const parking = c.parking === 'under' ? (levelsCount > 1 ? -60 : 0) : c.parking !== 'none' && covered ? 250 : 0
  return levelsCount * 1000 + c.relax * 300 + (c.keepOutdoor ? 0 : 2000) + waste + aspect + ragged + overhang * 8 + misplaced * 60 + rowBonus + flip + parking + Math.abs(c.width - c.length) * .3
}

function shelfDepth(outdoor: OutdoorSpec[], width: number, useMin: boolean): number {
  let depth = 0, rowWidth = 0, rowDepth = 0
  for (const o of outdoor.filter(o => o.type.outdoor !== 'parking')) {
    const [w, d] = useMin ? [Math.max(o.type.min[0], 2), o.type.min[1]] : [o.w || Math.max(3, o.type.min[0]), o.d]
    const [fw, fd] = w <= width ? [w, d] : [d, w]
    if (rowWidth + fw > width + 1e-6) { depth += rowDepth; rowWidth = 0; rowDepth = 0 }
    rowWidth += fw; rowDepth = Math.max(rowDepth, fd)
  }
  return r2(depth + rowDepth)
}

function parkingRect(option: Parking, cars: number, W: number, D: number): Rect | null {
  if (option === 'none' || option === 'under' || !cars) return null
  const perRow = Math.max(1, Math.floor((W - .2) / CAR_WIDTH))
  if (option !== 'front') { if (cars > 3) return null; const width = r2(cars * CAR_WIDTH + .3); return width > W - 3.8 ? null : { x: option === 'side-left' ? 0 : r2(W - width), y: r2(D - CAR_DEPTH), width, depth: CAR_DEPTH } }
  const rows = Math.ceil(cars / perRow)
  if (rows > 3) return null
  const depth = rows === 1 ? CAR_DEPTH : rows === 2 ? CAR_DEPTH * 2 + 6 : CAR_DEPTH * 3 + 6
  const width = r2(Math.min(W, Math.min(cars, perRow) * CAR_WIDTH + .3))
  return depth > D - 3 ? null : { x: 0, y: r2(D - depth), width, depth }
}

function search(W: number, D: number, specs: Spec[], outdoor: OutdoorSpec[], brief: DesignBrief): Candidate[] {
  const ordered = orderSpecs(specs), interiorCount = ordered.length
  const maxLevels = Math.min(3, Math.max(1, interiorCount))
  const start = Math.min(brief.levels ?? 1, maxLevels)
  // Slightly smaller rooms (92 %) before an extra level; a second level before strongly reduced rooms; a third one only after 85 %.
  const passes: Array<[number, number, boolean]> = []
  for (let L = start; L <= maxLevels; L++) { passes.push([L, 0, true], [L, 1, true]); if (L > 1) passes.push([L, 2, true]) }
  for (let L = start; L <= maxLevels; L++) { if (L === 1) passes.push([L, 2, true]); passes.push([L, 3, true]) }
  // Last resort: outdoor spaces take whatever free ground remains (or the roof) instead of a reserved strip at the rear.
  if (outdoor.length) for (let L = start; L <= maxLevels; L++) passes.push([L, 1, false], [L, 3, false])
  const explicitWidths = specs.filter(s => s.explicit).flatMap(s => [s.w, s.d])
  let fallback: Candidate[] | null = null
  for (const [L, relax, keepOutdoor] of passes) {
    const scale = [1, .92, .85, .78][relax], useMinOutdoor = relax >= 1
    const found: Candidate[] = [], openPlans = new Map<string, Section | null>()
    const openPlan = (list: Spec[], width: number, from: number, paired: boolean) => {
      const key = `${width}|${from}|${paired}|${list.map(s => s.name).join('/')}`
      if (!openPlans.has(key)) openPlans.set(key, planEnfilade(list, width, scale, brief.unit, from, paired))
      return openPlans.get(key)!
    }
    const parkings: Parking[] = brief.cars ? [...(brief.cars <= 3 ? ['under' as const] : []), 'front', 'side-left', 'side-right'] : ['none']
    for (const parking of parkings) {
      const pr = parkingRect(parking, brief.cars, W, D), under = parking === 'under'
      if (brief.cars && !pr && !under) continue
      const rear = keepOutdoor ? shelfDepth(outdoor, W - 2 * MARGIN, useMinOutdoor) : 0
      const x0 = parking === 'side-left' && pr ? pr.width + GAP : MARGIN, x1 = parking === 'side-right' && pr ? W - pr.width - GAP : W - MARGIN
      const y0 = rear ? rear + GAP : MARGIN, y1 = parking === 'front' && pr ? pr.y - GAP : D - MARGIN
      const envelope = { x: x0, y: y0, width: r2(x1 - x0), depth: r2(y1 - y0) }
      if (envelope.width < 2 || envelope.depth < 2) continue
      if (!interiorCount) { found.push({ mode: 'row', orientation: 'depth', parking, levels: [], Wl: 0, Wr: 0, width: 0, length: 0, envelope, parkingRect: pr, scale, relax, score: relax * 300 + (keepOutdoor ? 0 : 2000), band: null, front: 0, keepOutdoor, row: [] }); continue }
      const front = under ? CAR_DEPTH : 0
      for (const orientation of (under ? ['depth', 'depth-flip'] : ['depth', 'depth-flip', 'width-east', 'width-west']) as Orientation[]) {
        const rotated = orientation.startsWith('width'), cw = rotated ? envelope.depth : envelope.width, cd = rotated ? envelope.width - 1.2 : envelope.depth
        // Row: up to three spaces without corridor, the main one in the middle with the entrance.
        if (L === 1 && interiorCount <= 3 && !under) {
          const main = [...ordered].sort((a, b) => b.w * b.d - a.w * a.d)[0], others = ordered.filter(s => s !== main)
          const arranged = [others[0], main, others[1]].filter(Boolean) as Spec[]
          const row = arranged.map(spec => { const k = spec.explicit ? 1 : scale, w = r2(spec.w * k), d = r2(spec.d * k); return w > d && w > cw / arranged.length ? { spec, w: d, d: w } : { spec, w, d } })
          const width = r2(row.reduce((t, r) => t + r.w, 0)), length = Math.max(...row.map(r => r.d))
          if (width <= cw + 1e-6 && length <= cd + 1e-6 && row.every(r => r.d >= 1.2)) {
            const c = { mode: 'row' as const, orientation, parking, levels: [], Wl: width, Wr: 0, width, length, envelope, parkingRect: pr, scale, relax, band: null, front: 0, keepOutdoor, row }
            found.push({ ...c, score: scoreCandidate(c, L, brief.covered) })
          }
        }
        // The ground floor under a stair hall and a covered garage offers less length than the floors above.
        const hallDepth = L > 1 ? (makeBand(cw, L, 0)?.depth ?? 0) : 0
        const splits = splitVariants(ordered, L, Array.from({ length: L }, (_, i) => Math.max(1, cd - hallDepth - (i === 0 ? front : 0))))
        const widths = [...new Set([...BASE_WIDTHS, ...explicitWidths, r2(cw - CORRIDOR), r2((cw - CORRIDOR) / 2)])].filter(w => w >= 2.4 && w <= cw - CORRIDOR + 1e-6).sort((a, b) => a - b)
        for (const mode of ['double', 'single'] as const) for (const Wl of widths) for (const Wr of mode === 'single' ? [0] : widths) {
          const width = r2(Wl + CORRIDOR + Wr)
          if (width > cw + 1e-6 || (under && width < brief.cars * CAR_WIDTH + .3)) continue
          const band = makeBand(width, L, front)
          if (L > 1 && !band) continue
          const sectionStart = r2(front + (band ? band.depth : 0))
          for (const split of splits) {
            // Two readings per level: the preferred one (open plan when it is not much longer) and the most compact one.
            const preferred: LevelPlan[] = [], compact: LevelPlan[] = []
            for (const [i, level] of split.entries()) {
              let list = level, pockets: Pocket[] = [], empty = 0
              if (i > 0 && under && band) ({ pockets, rest: list, empty } = choosePockets(level, width, front, scale, band, L))
              if (!list.length) { preferred.push({ section: null, pockets, emptyPocket: empty }); compact.push({ section: null, pockets, emptyPocket: empty }); continue }
              const series = openPlan(list, width, sectionStart, false), paired = openPlan(list, width, sectionStart, true)
              const options = [series, paired, planCorridor(list, Wl, Wr, mode === 'single', scale, brief.unit, sectionStart)].filter((s): s is Section => s !== null)
              if (!options.length) break
              const shortest = options.reduce((a, b) => (b.end < a.end ? b : a))
              const nice = series && series.end <= shortest.end + .5 ? series : paired && paired.end <= shortest.end + .5 ? paired : shortest
              preferred.push({ section: nice, pockets, emptyPocket: empty }); compact.push({ section: shortest, pockets, emptyPocket: empty })
            }
            if (preferred.length !== split.length) continue
            for (const plans of preferred.every((p, i) => p.section === compact[i].section) ? [preferred] : [preferred, compact]) {
              if (mode === 'double' && plans.some(p => p.section?.kind === 'corridor' && !p.section.right.length)) continue
              const length = Math.max(sectionStart, ...plans.map(p => p.section?.end ?? sectionStart))
              if (length > cd + 1e-6) continue
              const c = { mode, orientation, parking, levels: plans, Wl, Wr, width, length, envelope, parkingRect: pr, scale, relax, band, front, keepOutdoor }
              found.push({ ...c, score: scoreCandidate(c, L, brief.covered) })
            }
          }
        }
      }
    }
    if (!found.length) continue
    found.sort((a, b) => a.score - b.score)
    // A later pass (smaller rooms, another level, outdoor spaces elsewhere) is preferred to a kitchen or living room upstairs.
    if (found.some(c => !misplacedCount(c.levels))) return found
    fallback ??= found
  }
  return fallback ?? []
}

// ---------------------------------------------------------------- geometry

const op = (wall: Wall, offset: number, width = .9, window = false): Opening => ({ id: uid(), wall, offset: r2(Math.max(0, offset)), width, height: window ? 1 : 2.1, sill: window ? 1.1 : 0 })
const near = (a: number, b: number) => Math.abs(a - b) < 1e-6
const r6 = (n: number) => Math.round(n * 1e6) / 1e6
function room(name: string, x: number, y: number, width: number, depth: number, level: number, color: string): Room { return { id: uid(), name, x: r6(x), y: r6(y), width: r6(width), depth: r6(depth), height: ROOM_HEIGHT, level, color, doors: [], windows: [] } }
function ends(r: Room, o: Opening): [Point, Point] {
  if (o.wall === 'north' || o.wall === 'south') { const y = o.wall === 'north' ? r.y : r.y + r.depth; return [{ x: r.x + o.offset, y }, { x: r.x + o.offset + o.width, y }] }
  const x = o.wall === 'west' ? r.x : r.x + r.width; return [{ x, y: r.y + o.offset }, { x, y: r.y + o.offset + o.width }]
}
function transformRoom(r: Room, f: (p: Point) => Point): Room {
  const a = f({ x: r.x, y: r.y }), b = f({ x: r.x + r.width, y: r.y + r.depth })
  const x = r6(Math.min(a.x, b.x)), y = r6(Math.min(a.y, b.y)), width = r6(Math.abs(a.x - b.x)), depth = r6(Math.abs(a.y - b.y))
  const move = (o: Opening): Opening => {
    const [p, q] = ends(r, o).map(f)
    if (near(p.y, q.y)) return { ...o, wall: near(p.y, y) ? 'north' : 'south', offset: r6(Math.min(p.x, q.x) - x) }
    return { ...o, wall: near(p.x, x) ? 'west' : 'east', offset: r6(Math.min(p.y, q.y) - y) }
  }
  return { ...r, x, y, width, depth, doors: r.doors.map(move), windows: r.windows.map(move) }
}
function transformStair(s: Stair, f: (p: Point) => Point): Stair {
  const c = f({ x: s.x + s.width / 2, y: s.y + s.depth / 2 }), o = f({ x: 0, y: 0 })
  const t = s.rotation * Math.PI / 180, dir = f({ x: -Math.sin(t), y: Math.cos(t) })
  const dx = dir.x - o.x, dy = dir.y - o.y
  const rotation = ((Math.round(Math.atan2(-dx, dy) * 180 / Math.PI) % 360) + 360) % 360
  return { ...s, x: r6(c.x - s.width / 2), y: r6(c.y - s.depth / 2), rotation }
}

function link(a: Room, aWall: Wall, b: Room, bWall: Wall, start: number) {
  // `start` is the absolute coordinate along the shared wall where the door starts; both rooms use the same value.
  const at = r2(start)
  const offset = (r: Room, wall: Wall) => wall === 'north' || wall === 'south' ? at - r.x : at - r.y
  a.doors.push(op(aWall, offset(a, aWall))); b.doors.push(op(bWall, offset(b, bWall)))
}

/** Places one unit inside its block: living-kitchen at the entrance, private rooms along an inner hall. */
function unitRooms(block: { x: number; y: number; across: number; along: number }, side: 'left' | 'right', level: number, index: number, unit: NonNullable<DesignBrief['unit']>, corridor: Room): Room[] {
  const { x, y, across, along } = block, tag = `Depto. ${index}`
  const corridorWall: Wall = side === 'left' ? 'east' : 'west', hallSide = side === 'left' ? x + across - 1 : x
  if (unit.bedrooms === 0) {
    const bathAlong = up(Math.max(1.5, 4 / across)), living = room(`${tag} · Estancia-cocina`, x, y, across, along - bathAlong, level, COLORS.unit)
    const bath = room(`${tag} · Baño`, x, y + along - bathAlong, across, bathAlong, level, COLORS.bath)
    link(living, corridorWall, corridor, side === 'left' ? 'west' : 'east', y + Math.max(.1, (along - bathAlong - .9) / 2))
    link(living, 'south', bath, 'north', x + .3)
    return [living, bath]
  }
  const inner = across - 1, social = up(Math.max(3, 20 / across))
  const living = room(`${tag} · Estancia-cocina`, x, y, across, social, level, COLORS.unit)
  link(living, corridorWall, corridor, side === 'left' ? 'west' : 'east', y + Math.max(.1, (social - .9) / 2))
  const hall = room(`${tag} · Pasillo`, hallSide, y + social, 1, along - social, level, COLORS.hall)
  link(living, 'south', hall, 'north', hallSide + .05)
  const roomsX = side === 'left' ? x : x + 1
  const list: Room[] = [living, hall]
  let cursor = y + social
  const order: Array<'bed' | 'bath'> = []
  for (let i = 0; i < unit.bedrooms; i++) { order.push('bed'); if (i === 0 && unit.baths) order.push('bath') }
  for (let i = 1; i < unit.baths; i++) order.push('bath')
  let bed = 0, bath = 0
  order.forEach((kind, i) => {
    let size = kind === 'bed' ? up(Math.max(2.8, 10.5 / inner)) : up(Math.max(1.5, 4.2 / inner))
    if (i === order.length - 1) size = r2(y + along - cursor)
    const r = room(kind === 'bed' ? `${tag} · Recámara ${unit.bedrooms > 1 ? ++bed : ''}`.trim() : `${tag} · Baño${unit.baths > 1 ? ` ${++bath}` : ''}`, roomsX, cursor, inner, size, level, kind === 'bed' ? COLORS.private : COLORS.bath)
    link(r, side === 'left' ? 'east' : 'west', hall, side === 'left' ? 'west' : 'east', cursor + Math.max(.05, (size - .9) / 2))
    list.push(r); cursor = r2(cursor + size)
  })
  return list
}

function flight(band: Band, levels: number, level: number): Stair {
  const name = levels > 2 ? `Escalera ${level + 1}` : 'Escalera', base = { id: uid(), name, width: STAIR_WIDTH, depth: STAIR_RUN, fromLevel: level, toLevel: level + 1, steps: STAIR_STEPS }
  if (band.transverse) {
    // Flights run across the hall from the 0.9 m landing next to the entrance; a second flight returns beside it.
    const cx = 1 + STAIR_RUN / 2, cy = band.y + .1 + level * (STAIR_WIDTH + .05) + STAIR_WIDTH / 2
    return { ...base, x: r6(cx - STAIR_WIDTH / 2), y: r6(cy - STAIR_RUN / 2), rotation: level % 2 ? 90 : 270 }
  }
  return { ...base, x: r6(.1 + level * (STAIR_WIDTH + .05)), y: r6(band.y + (levels > 2 ? .9 : .1)), rotation: level % 2 ? 0 : 180 }
}

function buildCandidate(input: PlanningInput & { width: number; depth: number }, c: Candidate, brief: DesignBrief, outdoor: OutdoorSpec[]): Project {
  const p = blankProject(input)
  if (input.boundary) p.plot.vertices = input.boundary.map(v => ({ ...v }))
  const L = Math.max(1, c.levels.length)
  p.levels = Array.from({ length: L }, (_, i) => ({ id: i, name: ['Planta baja', 'Planta alta', 'Segundo nivel'][i], elevation: i * LEVEL_HEIGHT }))
  const rooms: Room[] = [], stairs: Stair[] = [], cars: Furniture[] = []
  const bw = c.width, band = c.band
  let unitIndex = 0
  if (c.mode === 'row' && c.row?.length) {
    let x = 0
    const placed = c.row.map(r => { const out = room(r.spec.name, x, 0, r.w, r.d, 0, r.spec.color); x = r2(x + r.w); return out })
    const mainIndex = placed.length === 1 ? 0 : 1, main = placed[mainIndex]
    main.doors.push(op('north', (main.width - .9) / 2))
    for (const [i, r] of placed.entries()) if (i !== mainIndex) i < mainIndex ? link(r, 'east', main, 'west', .15) : link(r, 'west', main, 'east', .15)
    for (const r of placed) r.windows.push(op('south', Math.max(.1, (r.width - Math.min(1.2, r.width - .4)) / 2), Math.max(.4, Math.min(1.2, r.width - .4)), true))
    rooms.push(...placed)
  } else for (const [level, plan] of c.levels.entries()) {
    const levelRooms: Room[] = []
    let garage: Room | null = null, hallBand: Room | null = null
    if (c.front && level === 0) {
      // Covered garage across the front; the upper floor is built over it.
      garage = room(brief.cars > 1 ? `Cochera techada (${brief.cars} autos)` : 'Cochera techada', 0, 0, bw, c.front, 0, COLORS.front)
      garage.doors.push(op('north', .15, r2(Math.min(bw - .3, brief.cars * CAR_WIDTH + .2))))
      for (let i = 0; i < brief.cars; i++) cars.push({ id: uid(), name: `Auto ${i + 1}`, kind: 'car', x: r2(.3 + i * CAR_WIDTH + .4), y: .55, width: 1.8, depth: 4.4, height: 1.5, rotation: 0, level: 0, color: '#738795' })
      levelRooms.push(garage)
    }
    const pocketRooms = plan.pockets.map(pk => {
      const r = room(pk.spec.name, pk.x, 0, pk.across, c.front, level, pk.spec.color), w = Math.max(.4, Math.min(1.5, pk.across - .6))
      r.windows.push(op('north', (pk.across - w) / 2, w, true))
      return r
    })
    levelRooms.push(...pocketRooms)
    if (band) {
      hallBand = room(level === 0 ? 'Vestíbulo y escalera' : 'Vestíbulo', 0, band.y, bw, band.depth, level, COLORS.stair)
      const entry = bandDoor(band, bw, L, 0, bw)!
      if (level === 0) { if (garage) link(garage, 'south', hallBand, 'north', entry); else hallBand.doors.push(op('north', entry)) }
      plan.pockets.forEach((pk, i) => link(pocketRooms[i], 'south', hallBand!, 'north', bandDoor(band, bw, L, pk.x, pk.across)!))
      if (level < L - 1) stairs.push(flight(band, L, level))
      levelRooms.push(hallBand)
    }
    const before = hallBand ?? garage
    const sec = plan.section
    if (sec?.kind === 'corridor') {
      const hall = room('Circulación', c.Wl, sec.start, CORRIDOR, sec.end - sec.start, level, COLORS.hall)
      if (before) link(before, 'south', hall, 'north', c.Wl + .15); else hall.doors.push(op('north', .15))
      if (level === 0) hall.doors.push(op('south', .15))
      levelRooms.push(hall)
      for (const side of ['left', 'right'] as const) for (const slot of sec[side]) {
        const x = side === 'left' ? c.Wl - slot.across : c.Wl + CORRIDOR
        if (slot.spec.unit !== undefined && brief.unit) { levelRooms.push(...unitRooms({ x, y: slot.y, across: slot.across, along: slot.along }, side, level, ++unitIndex, brief.unit, hall)); continue }
        const r = room(slot.spec.name, x, slot.y, slot.across, slot.along, level, slot.spec.color)
        link(r, side === 'left' ? 'east' : 'west', hall, side === 'left' ? 'west' : 'east', slot.y + Math.max(.05, (slot.along - .9) / 2))
        const windowWidth = Math.max(.4, Math.min(1.2, slot.along - .4))
        r.windows.push(op(side === 'left' ? 'west' : 'east', (slot.along - windowWidth) / 2, windowWidth, true))
        levelRooms.push(r)
      }
    } else if (sec) {
      // Open plan in rows of one or two spaces; the doors line up along the right side, which works as the circulation.
      const doorX = r2(bw - 1)
      let prev: Room | null = null
      for (const y of [...new Set(sec.cells.map(cell => cell.y))]) {
        const row = sec.cells.filter(cell => cell.y === y)
        const placed = row.map((cell, i) => {
          const r = room(cell.spec.name, cell.x ?? bw - cell.across, cell.y, cell.across, cell.along, level, cell.spec.color)
          const windowWidth = Math.max(.4, Math.min(1.5, cell.along - .4))
          r.windows.push(op(row.length > 1 && i === row.length - 1 ? 'east' : 'west', (cell.along - windowWidth) / 2, windowWidth, true))
          return r
        })
        const main = placed[placed.length - 1], from = prev ?? before
        if (from) link(from, 'south', main, 'north', doorX); else main.doors.push(op('north', doorX - main.x))
        if (placed.length > 1) link(placed[0], 'east', main, 'west', y + Math.max(.05, (row[0].along - .9) / 2))
        prev = main; levelRooms.push(...placed)
      }
      if (level === 0 && prev) prev.doors.push(op('south', doorX - prev.x))
    } else if (level === 0 && hallBand) hallBand.doors.push(op('south', bw - 1))
    rooms.push(...levelRooms)
  }
  // Canonical frame: the entrance faces local y = 0. Translate and orient it inside the envelope.
  const e = c.envelope, rotated = c.orientation.startsWith('width'), cw = rotated ? e.depth : e.width, cd = rotated ? e.width : e.depth
  const tx = r2((cw - c.width) / 2), ty = rotated ? r2(Math.min(1.5, cd - c.length)) : 0
  const f = (pt: Point): Point => {
    const cx = pt.x + tx, cy = pt.y + ty
    switch (c.orientation) {
      case 'depth': return { x: e.x + cx, y: e.y + e.depth - cy }
      case 'depth-flip': return { x: e.x + e.width - cx, y: e.y + e.depth - cy }
      case 'width-east': return { x: e.x + e.width - cy, y: e.y + cx }
      case 'width-west': return { x: e.x + cy, y: e.y + e.depth - cx }
    }
  }
  p.rooms = rooms.map(r => transformRoom(r, f))
  if (stairs.length) p.stairs = stairs.map(s => transformStair(s, f))
  p.furniture.push(...cars.map(car => { const a = f({ x: car.x, y: car.y }), b = f({ x: car.x + car.width, y: car.y + car.depth }); return { ...car, x: r6(Math.min(a.x, b.x)), y: r6(Math.min(a.y, b.y)), width: r6(Math.abs(a.x - b.x)), depth: r6(Math.abs(a.y - b.y)) } }))
  const pocket = c.levels.slice(1).reduce((t, l) => t + l.emptyPocket, 0)
  if (pocket) p.notes.push(`Sobre la cochera queda una azotea de ${r2(pocket)} m² que puede aprovecharse como terraza.`)
  placeOutdoor(p, outdoor, c.parkingRect, brief.cars)
  return p
}

function subtract(free: Rect[], o: Rect): Rect[] {
  const out: Rect[] = []
  for (const f of free) {
    if (Math.min(f.x + f.width, o.x + o.width) - Math.max(f.x, o.x) <= 1e-6 || Math.min(f.y + f.depth, o.y + o.depth) - Math.max(f.y, o.y) <= 1e-6) { out.push(f); continue }
    if (o.y > f.y) out.push({ x: f.x, y: f.y, width: f.width, depth: o.y - f.y })
    if (o.y + o.depth < f.y + f.depth) out.push({ x: f.x, y: o.y + o.depth, width: f.width, depth: f.y + f.depth - o.y - o.depth })
    const top = Math.max(f.y, o.y), bottom = Math.min(f.y + f.depth, o.y + o.depth)
    if (o.x > f.x) out.push({ x: f.x, y: top, width: o.x - f.x, depth: bottom - top })
    if (o.x + o.width < f.x + f.width) out.push({ x: o.x + o.width, y: top, width: f.x + f.width - o.x - o.width, depth: bottom - top })
  }
  return out.filter(r => r.width > .3 && r.depth > .3).map(r => ({ x: r6(r.x), y: r6(r.y), width: r6(r.width), depth: r6(r.depth) }))
}

function placeOutdoor(p: Project, outdoor: OutdoorSpec[], parking: Rect | null, cars: number) {
  const boundary = plotBoundary(p.plot), features: SiteFeature[] = [], furniture: Furniture[] = [], missing: OutdoorSpec[] = []
  const feature = (kind: SiteFeature['kind'], name: string, r: Rect): SiteFeature => ({ id: uid(), kind, name, x: r6(r.x), y: r6(r.y), width: r6(r.width), depth: r6(r.depth), level: 0 })
  let free: Rect[] = [{ x: 0, y: 0, width: p.plot.width, depth: p.plot.depth }]
  const ground = p.rooms.filter(r => r.level === 0)
  if (ground.length) {
    const minX = Math.min(...ground.map(r => r.x)), minY = Math.min(...ground.map(r => r.y)), maxX = Math.max(...ground.map(r => r.x + r.width)), maxY = Math.max(...ground.map(r => r.y + r.depth))
    free = subtract(free, { x: minX - GAP, y: minY - GAP, width: maxX - minX + 2 * GAP, depth: maxY - minY + 2 * GAP })
  }
  if (parking && cars) {
    const spot = feature('parking', cars > 1 ? `Cochera para ${cars} autos` : 'Cochera', parking)
    features.push(spot); free = subtract(free, parking)
    const perRow = Math.max(1, Math.floor((parking.width - .2) / CAR_WIDTH))
    for (let i = 0; i < cars; i++) {
      const row = Math.floor(i / perRow), col = i % perRow
      const y = row === 0 ? parking.y + parking.depth - CAR_DEPTH + .55 : row === 1 ? parking.y + .55 : parking.y + CAR_DEPTH + 6 + .55
      furniture.push({ id: uid(), name: `Auto ${i + 1}`, kind: 'car', x: r6(parking.x + .2 + col * CAR_WIDTH + .4), y: r6(y), width: 1.8, depth: 4.4, height: 1.5, rotation: 0, level: 0, color: '#738795' })
    }
  }
  const fits = (r: Rect) => rectangleInPolygon(r, boundary)
  const fixed = outdoor.filter(o => o.w > 0).sort((a, b) => b.w * b.d - a.w * a.d), fill = outdoor.filter(o => !o.w)
  for (const o of fixed) {
    let placed: Rect | null = null
    for (const [w, d] of [[o.w, o.d], [o.d, o.w], [Math.max(o.type.min[0], 2), o.type.min[1]], [o.type.min[1], Math.max(o.type.min[0], 2)]]) {
      const host = free.filter(f => f.width + 1e-6 >= w && f.depth + 1e-6 >= d).sort((a, b) => a.width * a.depth - b.width * b.depth)
      for (const f of host) {
        // Hug the building side of the free area (largest y for rear strips, so the area is next to the house).
        const r = { x: f.x, y: f.y + f.depth - d, width: w, depth: d }
        if (fits(r)) { placed = r; break }
      }
      if (placed) break
    }
    if (!placed) { missing.push(o); continue }
    features.push(feature(o.type.outdoor!, o.name, placed)); free = subtract(free, placed)
  }
  for (const o of fill) {
    const host = free.filter(f => f.width >= o.type.min[0] && f.depth >= o.type.min[1] && fits(f)).sort((a, b) => b.width * b.depth - a.width * a.depth)[0]
    if (!host) { missing.push(o); continue }
    const others = fill.length - fill.indexOf(o) - 1
    let r = host
    if (others > 0 && host.width * host.depth > 12) {
      // Share a large free area with the remaining fill spaces instead of giving it all to the first one.
      if (host.width >= host.depth) r = { ...host, width: r2(Math.max(o.type.min[0], host.width / (others + 1))) }
      else r = { ...host, depth: r2(Math.max(o.type.min[1], host.depth / (others + 1))), y: host.y + host.depth - r2(Math.max(o.type.min[1], host.depth / (others + 1))) }
    }
    features.push(feature(o.type.outdoor!, o.name, r)); free = subtract(free, r)
    if (o.type.outdoor === 'landscape' && r.width >= 2.6 && r.depth >= 2.6) {
      const trees = Math.min(3, Math.floor(r.width / 3.5) || 1)
      for (let i = 0; i < trees; i++) furniture.push({ id: uid(), name: 'Árbol', kind: 'tree', x: r6(r.x + .3 + i * (r.width - 2.6) / Math.max(1, trees - 1)), y: r6(r.y + .3), width: 2, depth: 2, height: 3, rotation: 0, level: 0, color: '#739267' })
    }
  }
  p.siteFeatures = features
  p.furniture.push(...furniture)
  if (missing.length) {
    // Service courtyards, terraces and grills are commonly solved on the roof of small lots.
    const roof = p.rooms.length > 0 && missing.every(o => o.type.outdoor === 'courtyard')
    p.notes.push(`No cupo en el terreno libre: ${missing.map(o => o.name).join(', ')}. ${roof ? 'Puede resolverse en la azotea (como es habitual en terrenos angostos) o ampliando el terreno.' : 'Ajusta el terreno o dibújalo manualmente.'}`)
  }
}

function expand(brief: DesignBrief): { specs: Spec[]; outdoor: OutdoorSpec[] } {
  const totals = new Map<string, number>()
  for (const s of brief.spaces) totals.set(s.name, (totals.get(s.name) ?? 0) + s.count)
  const seen = new Map<string, number>(), specs: Spec[] = [], outdoor: OutdoorSpec[] = []
  let units = 0
  for (const s of brief.spaces) {
    const type = typeOf(s.type), explicit = s.width !== null && s.depth !== null
    for (let i = 0; i < s.count; i++) {
      const n = (seen.get(s.name) ?? 0) + 1; seen.set(s.name, n)
      const name = (totals.get(s.name) ?? 1) > 1 ? `${s.name} ${n}` : s.name
      if (type.outdoor) { if (type.outdoor !== 'parking') outdoor.push({ name, type, w: explicit ? s.width! : type.size[0], d: explicit ? s.depth! : type.size[1], explicit }); continue }
      const [w, d] = explicit ? [s.width!, s.depth!] : type.size
      const color = s.type === 'bano' || s.type === 'medioBano' || s.type === 'sanitario' ? COLORS.bath : COLORS[type.zone]
      specs.push({ name: s.type === 'departamento' ? `Departamento ${++units}` : name, type, w, d, explicit, color, ...(s.type === 'departamento' ? { unit: units } : {}) })
    }
  }
  return { specs: specs.slice(0, 60), outdoor: outdoor.slice(0, 12) }
}

/** Short name of the circulation scheme, for titles. */
function layoutName(c: Candidate): string {
  if (c.mode === 'row') return 'espacios en línea'
  const kinds = c.levels.map(l => l.section?.kind).filter(Boolean), corridor = c.mode === 'double' ? 'pasillo central' : 'pasillo lateral'
  if (!kinds.includes('corridor')) return 'planta abierta'
  return kinds.includes('enfilade') ? `planta abierta y ${corridor}` : corridor
}

/** How the spaces are reached, in one sentence for the notes. */
function layoutNote(c: Candidate, L: number, interior: number): string {
  if (c.mode === 'row') return interior ? 'Espacios en línea con acceso directo, sin pasillo.' : 'Proyecto de áreas exteriores.'
  const kinds = c.levels.map(l => l.section?.kind), access = c.orientation.startsWith('width') ? 'lateral' : 'desde el frente'
  const open = 'los espacios sociales se comunican entre sí (planta abierta) y las puertas se alinean junto a un muro lateral, que funciona como circulación'
  const corridor = `${c.mode === 'double' ? 'pasillo central' : 'pasillo lateral'} de ${CORRIDOR} m entre ejes`
  if (!kinds.includes('corridor')) return `Acceso ${access}; ${open}.`
  if (!kinds.includes('enfilade')) return `${corridor[0].toUpperCase()}${corridor.slice(1)} con acceso ${access}; los espacios sociales quedan cerca de la entrada y los privados al fondo${L > 1 ? ' o arriba' : ''}.`
  return `Acceso ${access}. Donde no hay recámaras ni baños, ${open}; en los niveles con recámaras, ${corridor}.`
}

/** Largest axis-aligned rectangle inside the lot, on a grid of about 40 steps per side (two pointers along y for each x range). */
function usableRect(boundary: Point[], W: number, D: number): Rect {
  const grid = (size: number, extra: number[]) => {
    const step = Math.max(.25, size / 40)
    return [...new Set([...Array.from({ length: Math.floor(size / step) + 1 }, (_, i) => r2(i * step)), size, ...extra].map(r2))].filter(v => v >= 0 && v <= size + 1e-9).sort((a, b) => a - b)
  }
  const xs = grid(W, boundary.map(p => p.x)), ys = grid(D, boundary.map(p => p.y))
  let best: Rect = { x: 0, y: 0, width: 0, depth: 0 }
  for (let a = 0; a < xs.length; a++) for (let b = xs.length - 1; b > a; b--) {
    const width = xs[b] - xs[a]
    if (width * D <= best.width * best.depth) break
    let i = 0
    for (let j = 1; j < ys.length; j++) {
      while (i < j && !rectangleInPolygon({ x: xs[a], y: ys[i], width, depth: ys[j] - ys[i] }, boundary)) i++
      if (i < j && width * (ys[j] - ys[i]) > best.width * best.depth) best = { x: xs[a], y: ys[i], width: r2(width), depth: r2(ys[j] - ys[i]) }
    }
  }
  return best.width > 0 ? best : { x: 0, y: 0, width: W, depth: D }
}

function describe(brief: DesignBrief): string {
  const parts = brief.spaces.map(s => `${s.count > 1 ? `${s.count} × ` : ''}${s.name}${s.width !== null ? ` (${s.width} × ${s.depth} m)` : ''}`)
  if (brief.cars) parts.push(`cochera para ${plural(brief.cars, 'auto', 'autos')}`)
  return parts.join(', ')
}

/** Designs up to three valid alternatives for any program. Throws only when nothing fits even with minimum sizes on three levels. */
export function designLayouts(raw: PlanningInput, brief: DesignBrief): Alternative[] {
  const input = resolvePlanningInput(raw)
  blankProject(input)
  const boundary = input.boundary ?? plotBoundary({ width: input.width, depth: input.depth })
  const { specs, outdoor } = expand(brief)
  if (!specs.length && !outdoor.length && !brief.cars) throw new Error('Describe al menos un espacio para diseñar (por ejemplo: «casa de 3 recámaras con cochera»).')
  // An irregular lot is designed inside the largest rectangle it contains; outdoor spaces may still use the rest.
  const usable = input.boundary ? usableRect(boundary, input.width, input.depth) : { x: 0, y: 0, width: input.width, depth: input.depth }
  const shift = (r: Rect | null) => r && { ...r, x: r2(r.x + usable.x), y: r2(r.y + usable.y) }
  const candidates = search(usable.width, usable.depth, specs, outdoor, brief).map(c => ({ ...c, envelope: shift(c.envelope)!, parkingRect: shift(c.parkingRect) }))
  const optional = brief.spaces.filter(s => ['cuartoServicio', 'estudio', 'salaTv', 'lavanderia', 'gimnasio', 'vestidor', 'despensa'].includes(s.type)).map(s => s.name.toLowerCase())
  const example = optional.length ? `quita ${optional.slice(0, 2).join(' o ')}` : specs.length > 1 ? 'quita algún espacio' : 'reduce sus medidas'
  const why = () => `El terreno de ${input.width} × ${input.depth} m no alcanza para ${describe(brief)}, ni con medidas reducidas en ${Math.min(3, Math.max(1, specs.length))} ${specs.length > 1 ? 'niveles' : 'nivel'}. Prueba con un terreno mayor o con menos programa (por ejemplo, ${example}${brief.cars ? ' o pide menos autos' : ''}).`
  if (!candidates.length) throw new Error(why())
  // Best candidate first, then the best of other families (row / corridor, orientation, parking) within reach, then the rest.
  const family = (c: Candidate) => `${c.mode}|${c.orientation.startsWith('width') ? 'w' : 'd'}|${c.parking}`
  const best = candidates[0].score, pool = candidates.slice(0, 400), queue: Candidate[] = [], families = new Set<string>()
  for (const c of pool) if (!families.has(family(c)) && c.score - best < 600) { families.add(family(c)); queue.push(c) }
  for (const c of pool) if (!queue.includes(c)) queue.push(c)
  const results: Alternative[] = [], shapes = new Set<string>()
  for (const c of queue.slice(0, 80)) {
    if (results.length >= 3) break
    const shape = `${c.mode}|${c.orientation}|${c.parking}|${c.Wl}|${c.Wr}`
    if (shapes.has(shape)) continue
    let p: Project
    try { p = buildCandidate(input, c, brief, outdoor) } catch { continue }
    if (!p.plot.vertices && p.rooms.some(r => r.x < -1e-6 || r.y < -1e-6 || r.x + r.width > input.width + 1e-6 || r.y + r.depth > input.depth + 1e-6)) continue
    if (p.rooms.some(r => !rectangleInPolygon(r, boundary, .06))) continue
    if (validateProject(p).some(i => i.severity === 'error')) continue
    try { p = improveVentilation(p) } catch { continue }
    const furnished = furnishProject(p)
    p = furnished.project
    const issues = validateProject(p)
    if (issues.some(i => i.severity === 'error')) continue
    shapes.add(shape)
    const L = p.levels.length, interior = specs.length
    const typical = specs.filter(s => !s.explicit && s.type.id !== 'departamento').map(s => s.name)
    const notes = [
      `Programa interpretado ${brief.source === 'ia' ? 'por la IA' : brief.source === 'programa' ? 'desde tu lista de espacios' : 'de tu descripción'}: ${describe(brief) || 'solo áreas exteriores'}.`,
      ...brief.notes,
      ...(typical.length ? [`Medidas típicas, editables, para: ${typical.slice(0, 12).join(', ')}${typical.length > 12 ? '…' : ''}. Escribe medidas (por ejemplo «recámara de 4x4») para fijarlas.`] : []),
      ...(c.scale < 1 ? [`Para que todo cupiera, las medidas típicas se redujeron al ${Math.round(c.scale * 100)} %${c.relax >= 3 ? ' y las indicadas al 90 %' : ''}; revisa si prefieres más niveles o un terreno mayor.`] : []),
      ...(L > 1 ? [`${L} niveles${brief.levels && brief.levels >= L ? ', como pediste' : ' porque el programa no cabe en una planta'}, unidos por escalera recta de ${STAIR_STEPS} peraltes de ${r2(LEVEL_HEIGHT / STAIR_STEPS * 100)} cm y huellas de 25 cm, dentro de su cubo con descanso al fondo.`] : []),
      layoutNote(c, L, interior),
      ...(brief.cars ? [c.front ? `Cochera techada para ${plural(brief.cars, 'auto', 'autos')} al frente (${CAR_WIDTH} × ${CAR_DEPTH} m por auto); ${L > 1 ? 'la planta alta se construye encima' : 'su losa puede usarse como terraza'}.` : `Cochera descubierta ${c.parking === 'front' ? 'al frente' : 'a un costado'} para ${plural(brief.cars, 'auto', 'autos')} (${CAR_WIDTH} × ${CAR_DEPTH} m por auto).`] : []),
      'Anteproyecto geométrico en metros, entre ejes de muros de 12 cm y altura de 2.8 m por nivel. No verifica normativa, estructura, instalaciones, accesibilidad reglamentaria ni permisos.',
      ...p.notes.filter(n => n.startsWith('No cupo')),
    ]
    const assumptions = [...notes, ...issues.filter(i => i.severity === 'warning').slice(0, 8).map(i => i.message)]
    p.notes = [...new Set([...notes, ...p.notes.filter(n => !n.startsWith('No cupo'))])].slice(0, 100)
    if (!input.boundary) delete p.plot.vertices
    const builtArea = r2(p.rooms.reduce((t, r) => t + r.width * r.depth, 0)), footprint = p.rooms.filter(r => r.level === 0).reduce((t, r) => t + r.width * r.depth, 0)
    const title = interior ? `${L > 1 ? `${L} niveles` : 'Una planta'} · ${layoutName(c)}${brief.cars ? ` · cochera ${c.front ? 'techada ' : ''}${brief.cars}` : ''}` : 'Áreas exteriores'
    results.push({ id: uid(), title, project: p, score: c.score, metrics: { units: interior || outdoor.length, builtArea, freeArea: r2(Math.max(0, polygonArea(boundary) - footprint)) }, assumptions })
  }
  if (!results.length) throw new Error(why())
  return results.sort((a, b) => a.score - b.score)
}

// ---------------------------------------------------------------- entry point

const aiCache = new Map<string, DesignBrief>()
async function aiBrief(input: PlanningInput): Promise<DesignBrief | null> {
  const key = `${input.category}\n${input.description}`
  if (aiCache.has(key)) return aiCache.get(key)!
  const services = await import('./services')
  if (!(await services.getSession().catch(() => null))) return null
  const result = await services.interpretPrompt(`${input.description}\n\n(Tipología elegida en TRAZA: ${input.category}. Terreno de ${input.width} × ${input.depth} m.)`)
  const brief = briefFromProgram(result.requirements as ArchitecturalProgram, input.description, input.category, 'ia')
  if (brief.source === 'ia') aiCache.set(key, brief)
  return brief
}

/** Reads the brief with the AI when there is a session (cached per description), otherwise with the local interpreter. */
export async function interpretBrief(input: PlanningInput, options: { ai?: boolean; onStage?: (stage: string) => void } = {}): Promise<{ brief: DesignBrief; notice: string }> {
  let brief: DesignBrief | null = null, notice = ''
  if (options.ai) {
    options.onStage?.('Interpretando con IA…')
    try { brief = await aiBrief(input) } catch (e) { notice = `La IA no respondió (${e instanceof Error ? e.message : String(e)}); se usó el intérprete local.` }
  }
  return { brief: brief ?? briefFromText(input.description, input.category), notice }
}

/** The general designer alone: interpretation (AI or local) followed by the layout search. */
export async function designFromDescription(input: PlanningInput, options: { ai?: boolean; onStage?: (stage: string) => void } = {}): Promise<DesignResult> {
  const { brief, notice } = await interpretBrief(input, options)
  options.onStage?.('Diseñando distribución…')
  await new Promise(resolve => setTimeout(resolve, 0))
  return { alternatives: designLayouts(input, brief), source: brief.source === 'ia' ? 'ia' : 'texto', notice }
}

/** Templates first (fast, deterministic); when they cannot represent the request, the general designer. */
export async function designProject(input: PlanningInput, options: { ai?: boolean; onStage?: (stage: string) => void } = {}): Promise<DesignResult> {
  let alternatives: Alternative[] = []
  try { alternatives = generateAlternatives(input) } catch (e) {
    if (input.existing || !/proyecto existente/.test(e instanceof Error ? e.message : String(e))) throw e
  }
  if (alternatives.length) return { alternatives, source: 'plantilla', notice: '' }
  return designFromDescription(input, options)
}
