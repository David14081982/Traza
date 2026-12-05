/**
 * Construction budget engine: reference material catalog, unit concepts with yields
 * (rendimientos), quantity takeoff from the editable model, Spanish text interpretation
 * and a sequential work schedule. Everything runs locally; no AI or network.
 *
 * Quantities follow common Mexican practice for small works. They are estimates for
 * preliminary budgets, not a structural design or a supplier quote.
 */
import { getWallSegments, uid, type Point, type Project, type Room } from './engine'
import { openingSegment, freeWallOpeningSegment, roomArea, roomPolygon } from './architecture'
import { emptyBudget, type Budget, type BudgetLine, type BudgetParam } from './budgetSchema'

// ---------------------------------------------------------------- materials

export type PriceBasis = 'referencia' | 'estimado'
export interface Material { id: string; name: string; unit: string; price: number; basis: PriceBasis; step: number }

export const PRICE_DATE = 'diciembre 2026'
export const PRICE_SOURCES = [
  { title: 'Tanda Casa · Materiales de construcción, presupuesto casa México 2026 (28 jun 2026)', url: 'https://tandacasa.com/blog/materiales-construccion-presupuesto-casa-mexico-2026' },
  { title: 'OneEstimate · Lista de precios de materiales de construcción México 2026 (22 ago 2026)', url: 'https://oneestimate.ai/es/blog/lista-precios-materiales-construccion-mexico-2026' },
  { title: 'Catálogo de materiales Bajlum 2026 (varilla 3/8" por pieza)', url: 'https://irp.cdn-website.com/b2f579ff/files/uploaded/CATALOGO_MATERIALES_BAJLUM+%281%29.pdf' },
]

const m = (id: string, name: string, unit: string, price: number, basis: PriceBasis, step = 1): Material => ({ id, name, unit, price, basis, step })
const R: PriceBasis = 'referencia', E: PriceBasis = 'estimado'
export const MATERIALS: Record<string, Material> = Object.fromEntries([
  m('cemento', 'Cemento gris CPC 30R', 'bulto 50 kg', 255, R),
  m('cal', 'Cal hidratada', 'bulto 25 kg', 105, R),
  m('arena', 'Arena', 'm³', 450, R, 0.5),
  m('grava', 'Grava 3/4"', 'm³', 520, R, 0.5),
  m('piedra', 'Piedra braza', 'm³', 615, R, 0.5),
  m('banco', 'Material de banco para relleno', 'm³', 280, E, 0.5),
  m('premezclado150', "Concreto premezclado f'c 150 kg/cm²", 'm³', 2450, E, 0.5),
  m('premezclado200', "Concreto premezclado f'c 200 kg/cm²", 'm³', 2600, E, 0.5),
  m('premezclado250', "Concreto premezclado f'c 250 kg/cm²", 'm³', 2750, E, 0.5),
  m('var38', 'Varilla corrugada 3/8" (6.68 kg)', 'pza 12 m', 185, R),
  m('var12', 'Varilla corrugada 1/2" (11.93 kg)', 'pza 12 m', 315, R),
  m('alambron', 'Alambrón 1/4" para estribos', 'kg', 30, R),
  m('alambre', 'Alambre recocido cal. 18', 'kg', 33, R),
  m('armex', 'Armado prefabricado tipo Armex 15x15-4', 'tramo 6 m', 300, R),
  m('malla6610', 'Malla electrosoldada 6x6-10/10 (rollo 2.5 × 40 m = 100 m²)', 'm²', 65, R),
  m('malla6666', 'Malla electrosoldada 6x6-6/6', 'm²', 90, E),
  m('cimbra', 'Cimbra de madera amortizada a 3 usos', 'm² contacto', 95, E),
  m('block12', 'Block hueco de concreto 12x20x40', 'pza', 17, R),
  m('block15', 'Block hueco de concreto 15x20x40', 'pza', 18, R),
  m('block20', 'Block hueco de concreto 20x20x40', 'pza', 24, E),
  m('tabique', 'Tabique rojo recocido 7x14x28', 'pza', 4.6, R),
  m('tabicon', 'Tabicón 10x14x28', 'pza', 11, R),
  m('panelyeso', 'Panel de yeso (tablaroca) 1.22 × 2.44 m', 'pza', 260, E),
  m('poste', 'Poste metálico cal. 26 de 3.05 m', 'pza', 75, E),
  m('canal', 'Canal metálico cal. 26 de 3.05 m', 'pza', 60, E),
  m('tornillo', 'Tornillo para panel de yeso', 'caja 1000', 230, E),
  m('redimix', 'Compuesto para juntas', 'cubeta 21.8 kg', 420, E),
  m('cinta', 'Cinta de refuerzo para juntas', 'rollo 75 m', 70, E),
  m('yeso', 'Yeso', 'bulto 40 kg', 150, E),
  m('vigueta', 'Vigueta pretensada', 'ml', 95, E),
  m('bovedillaConcreto', 'Bovedilla de concreto 15x25x56', 'pza', 18, E),
  m('bovedillaEps', 'Bovedilla de poliestireno de 1.22 m', 'pza', 55, E),
  m('pegazulejo', 'Adhesivo para cerámica (pegazulejo)', 'saco 20 kg', 210, R),
  m('pegaporcelanato', 'Adhesivo para porcelanato', 'saco 20 kg', 320, E),
  m('boquilla', 'Boquilla (junteador)', 'kg', 55, R),
  m('ceramico', 'Piso cerámico', 'm²', 230, R, 0.01),
  m('vitropiso', 'Vitropiso', 'm²', 250, R, 0.01),
  m('porcelanato', 'Porcelanato', 'm²', 420, E, 0.01),
  m('azulejo', 'Azulejo para muro', 'm²', 320, R, 0.01),
  m('pinturaEco', 'Pintura vinílica económica (cubeta 19 L ≈ $1,200)', 'L', 63, R, 4),
  m('pinturaStd', 'Pintura vinílica estándar (cubeta 19 L ≈ $1,800)', 'L', 95, R, 4),
  m('pinturaPre', 'Pintura vinílica premium (cubeta 19 L ≈ $2,400)', 'L', 126, R, 4),
  m('sellador', 'Sellador vinílico 5x1 (cubeta 19 L ≈ $900)', 'L', 47, R, 4),
  m('imper3', 'Impermeabilizante acrílico 3 años (cubeta 19 L ≈ $1,500)', 'L', 79, E, 4),
  m('imper5', 'Impermeabilizante acrílico 5 años (cubeta 19 L ≈ $2,100)', 'L', 111, E, 4),
  m('imper7', 'Impermeabilizante acrílico 7 años (cubeta 19 L ≈ $2,700)', 'L', 142, E, 4),
  m('imper10', 'Impermeabilizante acrílico 10 años (cubeta 19 L ≈ $3,400)', 'L', 179, E, 4),
  m('selladorImper', 'Sellador acrílico para impermeabilizante (cubeta 19 L ≈ $850)', 'L', 45, E, 4),
  m('mallaImper', 'Malla de refuerzo de poliéster (rollo 1.10 × 100 m ≈ $650)', 'm²', 6, E),
  m('cable12', 'Cable THW cal. 12 (rollo 100 m ≈ $2,000)', 'm', 20, R),
  m('conduit', 'Tubo conduit PVC 1/2"', 'tramo 3 m', 38, R),
  m('chalupa', 'Chalupa 2x4', 'pza', 12, E),
  m('accesorio', 'Contacto o apagador con placa', 'pza', 70, R),
  m('socket', 'Portalámpara para centro de luz', 'pza', 45, E),
  m('centroCarga', 'Centro de carga de 4 circuitos', 'pza', 650, E),
  m('pastilla', 'Interruptor termomagnético 1 polo', 'pza', 150, E),
  m('tuboHidra', 'Tubería hidráulica 1/2" CPVC/PPR', 'tramo 6 m', 160, E),
  m('pvc2', 'Tubo PVC sanitario 2"', 'tramo 6 m', 255, R),
  m('pvc4', 'Tubo PVC sanitario 4"', 'tramo 6 m', 500, R),
  m('conexiones', 'Conexiones y accesorios por salida', 'lote', 150, E),
  m('wc', 'WC con tanque y accesorios', 'pza', 2200, E),
  m('lavabo', 'Lavabo con llave mezcladora', 'pza', 1500, E),
  m('regadera', 'Regadera con mezcladora', 'pza', 1400, E),
  m('fregadero', 'Fregadero con llave', 'pza', 1600, E),
  m('lavadero', 'Lavadero', 'pza', 1300, E),
  m('puertaInt', 'Puerta interior de tambor 0.90 × 2.10 m con marco y chapa', 'pza', 3000, R),
  m('puertaExt', 'Puerta exterior metálica con marco y chapa', 'pza', 6000, R),
  m('ventana', 'Ventana de aluminio con vidrio', 'm²', 2000, R, 0.01),
].map(x => [x.id, x]))

// ---------------------------------------------------------------- concepts

export type Stage = 'preliminares' | 'cimentacion' | 'estructura' | 'losas' | 'instalaciones' | 'firmes' | 'acabados' | 'canceleria' | 'muebles' | 'otros'
export const STAGES: Array<[Stage, string]> = [
  ['preliminares', 'Preliminares'], ['cimentacion', 'Cimentación'], ['estructura', 'Estructura y muros'], ['losas', 'Losas y cubiertas'],
  ['instalaciones', 'Instalaciones'], ['firmes', 'Firmes'], ['acabados', 'Aplanados, pisos y pintura'], ['canceleria', 'Puertas y ventanas'],
  ['muebles', 'Muebles y accesorios'], ['otros', 'Otros conceptos'],
]

export interface ParamDef { key: string; label: string; default: BudgetParam; options?: Array<[string, string]>; min?: number; max?: number; step?: number }
export interface Need { material: string; qty: number }
export interface Activity { name: string; crewDays: number; official: number; helper: number }
interface Computed { spec: string; materials: Need[]; labor: Activity[]; waitDays?: number; waitReason?: string; directCost?: number; detail?: string }
export interface ConceptDef { id: string; name: string; unit: string; stage: Stage; params: ParamDef[]; compute: (q: number, p: Record<string, BudgetParam>) => Computed }

type P = Record<string, BudgetParam>
const num = (p: P, k: string, d: number) => (typeof p[k] === 'number' && Number.isFinite(p[k]) ? p[k] as number : d)
const str = (p: P, k: string, d: string) => (typeof p[k] === 'string' ? p[k] as string : d)
const yes = (p: P, k: string, d: boolean) => (typeof p[k] === 'boolean' ? p[k] as boolean : d)
const fmt = (n: number, digits = 2) => Number(n.toFixed(digits)).toLocaleString('es-MX', { maximumFractionDigits: digits })

/** Volumetric mix per m³ of site-mixed concrete (bags of 50 kg, m³ of aggregates). */
const CONCRETE: Record<string, { cement: number; sand: number; gravel: number }> = {
  '100': { cement: 5.5, sand: 0.6, gravel: 0.72 },
  '150': { cement: 7, sand: 0.55, gravel: 0.7 },
  '200': { cement: 8, sand: 0.52, gravel: 0.68 },
  '250': { cement: 9, sand: 0.5, gravel: 0.66 },
}
const MORTAR: Record<string, { cement: number; sand: number }> = { '1:4': { cement: 7, sand: 1.13 }, '1:5': { cement: 5.8, sand: 1.17 } }
/** kg per metre of corrugated bar. */
const BAR = { '1/4': 0.248, '3/8': 0.557, '1/2': 0.994 } as const
const FC: Array<[string, string]> = [['150', "f'c 150 kg/cm²"], ['200', "f'c 200 kg/cm²"], ['250', "f'c 250 kg/cm²"]]
const MIX: Array<[string, string]> = [['obra', 'Hecho en obra'], ['premezclado', 'Premezclado']]

function concrete(m3: number, fc: string, mix: string): Need[] {
  if (mix === 'premezclado' && fc !== '100') return [{ material: 'premezclado' + fc, qty: m3 * 1.03 }]
  const d = CONCRETE[fc] ?? CONCRETE['200'], v = m3 * 1.05
  return [{ material: 'cemento', qty: v * d.cement }, { material: 'arena', qty: v * d.sand }, { material: 'grava', qty: v * d.gravel }]
}
const concreteWork = (m3: number, mix: string): Activity => ({ name: 'Fabricación, colado y vibrado de concreto', crewDays: m3 / (mix === 'premezclado' ? 12 : 4), official: 1, helper: 3 })
const mortar = (m3: number, mix: string): Need[] => { const d = MORTAR[mix] ?? MORTAR['1:4']; return [{ material: 'cemento', qty: m3 * d.cement }, { material: 'arena', qty: m3 * d.sand }] }
function steel(kg38: number, kg12: number, kg14: number): Need[] {
  const total = kg38 + kg12 + kg14
  return [
    ...(kg38 ? [{ material: 'var38', qty: kg38 / 6.68 }] : []),
    ...(kg12 ? [{ material: 'var12', qty: kg12 / 11.93 }] : []),
    ...(kg14 ? [{ material: 'alambron', qty: kg14 }] : []),
    ...(total ? [{ material: 'alambre', qty: total * 0.025 }] : []),
  ]
}
const steelWork = (kg: number): Activity => ({ name: 'Habilitado y armado de acero', crewDays: kg / 180, official: 1, helper: 1 })
const formWork = (m2: number): Activity => ({ name: 'Cimbrado y descimbrado', crewDays: m2 / 10, official: 1, helper: 1 })

/** Reinforced member (chain beam, column, strip footing) measured by linear metre. */
function member(ml: number, b: number, h: number, p: P, formPerMl: number): Computed {
  const fc = str(p, 'fc', '200'), mix = str(p, 'mezcla', 'obra'), rebar = str(p, 'armado', 'armex')
  const materials = concrete(ml * b * h, fc, mix), labor: Activity[] = [concreteWork(ml * b * h, mix)]
  let armado = 'armado prefabricado tipo Armex'
  if (rebar === 'armex') { materials.push({ material: 'armex', qty: ml * 1.05 / 6 }); labor.push({ name: 'Colocación de armado prefabricado', crewDays: ml / 60, official: 1, helper: 1 }) }
  else {
    const bar = rebar === '4v12' ? '1/2' : '3/8', sep = num(p, 'separacion', 0.2)
    const longitudinal = ml * 4 * BAR[bar] * 1.1, stirrup = (2 * (b - 0.05) + 2 * (h - 0.05) + 0.1) * (ml / sep) * BAR['1/4'] * 1.05
    materials.push(...steel(bar === '3/8' ? longitudinal : 0, bar === '1/2' ? longitudinal : 0, stirrup))
    labor.push(steelWork(longitudinal + stirrup))
    armado = `4 varillas de ${bar}" y estribos de 1/4" @ ${fmt(sep * 100, 0)} cm`
  }
  if (formPerMl > 0) { materials.push({ material: 'cimbra', qty: ml * formPerMl }); labor.push(formWork(ml * formPerMl)) }
  return { spec: `sección ${fmt(b * 100, 0)} × ${fmt(h * 100, 0)} cm, concreto ${FC.find(f => f[0] === fc)?.[1] ?? fc} ${mix === 'premezclado' ? 'premezclado' : 'hecho en obra'}, ${armado}`, materials, labor }
}

const memberParams = (b: number, h: number): ParamDef[] => [
  { key: 'ancho', label: 'Ancho (m)', default: b, min: 0.1, max: 1, step: 0.05 },
  { key: 'peralte', label: 'Peralte (m)', default: h, min: 0.1, max: 1.2, step: 0.05 },
  { key: 'fc', label: 'Resistencia', default: '200', options: FC },
  { key: 'mezcla', label: 'Concreto', default: 'obra', options: MIX },
  { key: 'armado', label: 'Armado', default: 'armex', options: [['armex', 'Prefabricado tipo Armex'], ['4v38', '4 var. 3/8" + estribos'], ['4v12', '4 var. 1/2" + estribos']] },
  { key: 'separacion', label: 'Estribos @ (m)', default: 0.2, min: 0.1, max: 0.3, step: 0.05 },
]

const MASONRY: Record<string, { name: string; material: string; pieces: number; mortar: number; rate: number }> = {
  block12: { name: 'block hueco de concreto 12x20x40', material: 'block12', pieces: 12.5, mortar: 0.01, rate: 11 },
  block15: { name: 'block hueco de concreto 15x20x40', material: 'block15', pieces: 12.5, mortar: 0.012, rate: 10 },
  block20: { name: 'block hueco de concreto 20x20x40', material: 'block20', pieces: 12.5, mortar: 0.015, rate: 9 },
  tabique: { name: 'tabique rojo recocido 7x14x28 (muro de 14 cm)', material: 'tabique', pieces: 43, mortar: 0.028, rate: 7 },
  tabicon: { name: 'tabicón 10x14x28 (muro de 14 cm)', material: 'tabicon', pieces: 31.3, mortar: 0.022, rate: 9 },
}
const TILE_FORMATS: Record<string, { box: number; adhesive: number; joint: number; depth: number; rate: number; waste: number }> = {
  '33x33': { box: 1.96, adhesive: 5, joint: 3, depth: 8, rate: 11, waste: 0.05 },
  '45x45': { box: 2.03, adhesive: 5.5, joint: 3, depth: 8, rate: 10, waste: 0.06 },
  '60x60': { box: 1.44, adhesive: 6.5, joint: 2, depth: 10, rate: 8, waste: 0.07 },
  '60x120': { box: 1.44, adhesive: 8, joint: 2, depth: 10, rate: 6, waste: 0.08 },
  '30x45': { box: 1.5, adhesive: 5, joint: 2, depth: 7, rate: 8, waste: 0.07 },
}
const TILE_TYPES: Array<[string, string]> = [['ceramico', 'Cerámico'], ['vitropiso', 'Vitropiso'], ['porcelanato', 'Porcelanato']]
/** Grout kg/m² = (L+W)/(L·W) · joint · depth · 1.6, dimensions in mm, plus 10 % waste. */
function grout(format: string, f = TILE_FORMATS[format]) {
  const [a, b] = format.split('x').map(v => Number(v) * 10)
  return (a + b) / (a * b) * f.joint * f.depth * 1.6 * 1.1
}
function tiles(q: number, p: P, material: string, rateFactor = 1): Computed {
  const format = TILE_FORMATS[str(p, 'formato', '33x33')] ? str(p, 'formato', '33x33') : '33x33', f = TILE_FORMATS[format]
  const diagonal = str(p, 'colocacion', 'recta') === 'diagonal', waste = f.waste + (diagonal ? 0.05 : 0)
  const glue = material === 'porcelanato' || format === '60x120' ? 'pegaporcelanato' : 'pegazulejo'
  const area = q * (1 + waste)
  return {
    spec: `${MATERIALS[material].name.toLowerCase()} de ${format.replace('x', ' × ')} cm, colocación ${diagonal ? 'diagonal' : 'recta'}, desperdicio ${fmt(waste * 100, 0)} %, junta ${f.joint} mm con boquilla`,
    materials: [{ material, qty: area }, { material: glue, qty: q * f.adhesive / 20 }, { material: 'boquilla', qty: q * grout(format) }],
    labor: [{ name: 'Colocación de recubrimiento', crewDays: q / (f.rate * (diagonal ? 0.8 : 1) * rateFactor), official: 1, helper: 1 }],
    detail: `≈ ${Math.ceil(area / f.box)} cajas de ${fmt(f.box)} m²`,
  }
}
const tileParams = (format = '33x33', type = 'ceramico'): ParamDef[] => [
  { key: 'tipo', label: 'Material', default: type, options: TILE_TYPES },
  { key: 'formato', label: 'Formato (cm)', default: format, options: Object.keys(TILE_FORMATS).map(k => [k, k.replace('x', ' × ')]) },
  { key: 'colocacion', label: 'Colocación', default: 'recta', options: [['recta', 'Recta'], ['diagonal', 'Diagonal']] },
]

const PAINT: Record<string, { material: string; name: string; yield: number }> = {
  eco: { material: 'pinturaEco', name: 'económica', yield: 7 },
  std: { material: 'pinturaStd', name: 'estándar', yield: 9 },
  pre: { material: 'pinturaPre', name: 'premium', yield: 11 },
}
const IMPER: Record<string, { material: string; litres: number }> = { '3': { material: 'imper3', litres: 0.8 }, '5': { material: 'imper5', litres: 1 }, '7': { material: 'imper7', litres: 1.2 }, '10': { material: 'imper10', litres: 1.5 } }
const FIXTURES: Record<string, string> = { wc: 'WC', lavabo: 'Lavabo', regadera: 'Regadera', fregadero: 'Fregadero', lavadero: 'Lavadero' }

const CONCEPT_LIST: ConceptDef[] = [
  { id: 'trazo', name: 'Limpieza, trazo y nivelación', unit: 'm²', stage: 'preliminares', params: [],
    compute: q => ({ spec: 'del terreno con cal, hilo y nivel', materials: [{ material: 'cal', qty: q / 100 }], labor: [{ name: 'Limpieza, trazo y nivelación', crewDays: q / 100, official: 1, helper: 1 }] }) },
  { id: 'excavacion', name: 'Excavación a mano para cimentación', unit: 'm³', stage: 'cimentacion', params: [],
    compute: q => ({ spec: 'en terreno tipo II, hasta 1 m de profundidad', materials: [], labor: [{ name: 'Excavación a mano', crewDays: q / 3, official: 0, helper: 1 }] }) },
  { id: 'plantilla', name: 'Plantilla de concreto pobre', unit: 'm²', stage: 'cimentacion', params: [{ key: 'espesor', label: 'Espesor (cm)', default: 5, min: 3, max: 10, step: 1 }],
    compute: (q, p) => ({ spec: `de ${fmt(num(p, 'espesor', 5), 1)} cm, f'c 100 kg/cm² hecho en obra`, materials: concrete(q * num(p, 'espesor', 5) / 100, '100', 'obra'), labor: [{ name: 'Plantilla de concreto', crewDays: q / 25, official: 1, helper: 2 }] }) },
  { id: 'zapata', name: 'Zapata corrida de concreto armado', unit: 'ml', stage: 'cimentacion', params: [
    { key: 'ancho', label: 'Ancho (m)', default: 0.6, min: 0.3, max: 2, step: 0.05 }, { key: 'peralte', label: 'Peralte (m)', default: 0.2, min: 0.15, max: 0.6, step: 0.05 },
    { key: 'fc', label: 'Resistencia', default: '200', options: FC }, { key: 'mezcla', label: 'Concreto', default: 'obra', options: MIX },
    { key: 'separacion', label: 'Varillas transversales @ (m)', default: 0.2, min: 0.1, max: 0.4, step: 0.05 }],
    compute: (q, p) => {
      const b = num(p, 'ancho', 0.6), h = num(p, 'peralte', 0.2), sep = num(p, 'separacion', 0.2), fc = str(p, 'fc', '200'), mix = str(p, 'mezcla', 'obra')
      const transversal = (q / sep) * (b - 0.1 + 0.2) * BAR['3/8'] * 1.05, longitudinal = q * 4 * BAR['3/8'] * 1.1
      return { spec: `de ${fmt(b * 100, 0)} × ${fmt(h * 100, 0)} cm, concreto f'c ${fc} kg/cm² ${mix === 'premezclado' ? 'premezclado' : 'hecho en obra'}, parrilla de 3/8" @ ${fmt(sep * 100, 0)} cm y 4 varillas longitudinales de 3/8"`,
        materials: [...concrete(q * b * h, fc, mix), ...steel(transversal + longitudinal, 0, 0)], labor: [steelWork(transversal + longitudinal), concreteWork(q * b * h, mix)] }
    } },
  { id: 'cimientoMamposteria', name: 'Cimiento de mampostería de piedra braza', unit: 'm³', stage: 'cimentacion', params: [],
    compute: q => ({ spec: 'junteada con mortero cemento-arena 1:5', materials: [{ material: 'piedra', qty: q * 1.25 }, ...mortar(q * 0.33, '1:5')], labor: [{ name: 'Mampostería de piedra', crewDays: q / 2, official: 1, helper: 1 }] }) },
  { id: 'relleno', name: 'Relleno compactado', unit: 'm³', stage: 'cimentacion', params: [{ key: 'material', label: 'Material', default: 'producto', options: [['producto', 'Producto de la excavación'], ['banco', 'Material de banco']] }],
    compute: (q, p) => ({ spec: `con ${str(p, 'material', 'producto') === 'banco' ? 'material de banco (abundamiento 30 %)' : 'producto de la excavación'}, en capas de 20 cm con pisón`, materials: str(p, 'material', 'producto') === 'banco' ? [{ material: 'banco', qty: q * 1.3 }] : [], labor: [{ name: 'Relleno y compactación', crewDays: q / 4, official: 0, helper: 1 }] }) },
  { id: 'cadena', name: 'Cadena o dala de concreto armado', unit: 'ml', stage: 'estructura', params: memberParams(0.15, 0.2),
    compute: (q, p) => member(q, num(p, 'ancho', 0.15), num(p, 'peralte', 0.2), p, 2 * num(p, 'peralte', 0.2)) },
  { id: 'castillo', name: 'Castillo de concreto armado', unit: 'ml', stage: 'estructura', params: memberParams(0.15, 0.15),
    compute: (q, p) => member(q, num(p, 'ancho', 0.15), num(p, 'peralte', 0.15), p, 2 * num(p, 'ancho', 0.15)) },
  { id: 'muro', name: 'Muro de mampostería', unit: 'm²', stage: 'estructura', params: [
    { key: 'pieza', label: 'Pieza', default: 'block15', options: Object.entries(MASONRY).map(([k, v]) => [k, v.name[0].toUpperCase() + v.name.slice(1)]) },
    { key: 'mortero', label: 'Mortero', default: '1:4', options: [['1:4', 'Cemento-arena 1:4'], ['1:5', 'Cemento-arena 1:5']] }],
    compute: (q, p) => {
      const t = MASONRY[str(p, 'pieza', 'block15')] ?? MASONRY.block15, mix = str(p, 'mortero', '1:4'), waste = t.material === 'tabique' ? 1.05 : 1.03
      return { spec: `de ${t.name}, junteado con mortero cemento-arena ${mix}, junta de 1 cm`, materials: [{ material: t.material, qty: q * t.pieces * waste }, ...mortar(q * t.mortar, mix)], labor: [{ name: 'Levantamiento de muro', crewDays: q / t.rate, official: 1, helper: 1 }] }
    } },
  { id: 'tablaroca', name: 'Muro de panel de yeso (tablaroca) a dos caras', unit: 'm²', stage: 'estructura', params: [],
    compute: q => ({ spec: 'bastidor metálico cal. 26 con postes @ 61 cm, juntas con cinta y compuesto', materials: [{ material: 'panelyeso', qty: q * 2 * 1.08 / 2.977 }, { material: 'poste', qty: q * 0.54 }, { material: 'canal', qty: q * 0.25 }, { material: 'tornillo', qty: q * 30 / 1000 }, { material: 'redimix', qty: q * 0.6 / 21.8 }, { material: 'cinta', qty: q * 1.5 / 75 }], labor: [{ name: 'Muro de panel de yeso', crewDays: q / 12, official: 1, helper: 1 }] }) },
  { id: 'losaMaciza', name: 'Losa maciza de concreto armado', unit: 'm²', stage: 'losas', params: [
    { key: 'espesor', label: 'Espesor (cm)', default: 10, min: 8, max: 25, step: 1 }, { key: 'fc', label: 'Resistencia', default: '200', options: FC }, { key: 'mezcla', label: 'Concreto', default: 'obra', options: MIX },
    { key: 'separacion', label: 'Varilla 3/8" @ (m)', default: 0.2, min: 0.1, max: 0.4, step: 0.05 }],
    compute: (q, p) => {
      const e = num(p, 'espesor', 10) / 100, sep = num(p, 'separacion', 0.2), fc = str(p, 'fc', '200'), mix = str(p, 'mezcla', 'obra')
      const kg = q * (2 / sep) * BAR['3/8'] * 1.25
      return { spec: `de ${fmt(e * 100, 0)} cm, concreto f'c ${fc} kg/cm² ${mix === 'premezclado' ? 'premezclado' : 'hecho en obra'}, varilla de 3/8" @ ${fmt(sep * 100, 0)} cm en ambos sentidos (incluye bastones y traslapes)`,
        materials: [...concrete(q * e, fc, mix), ...steel(kg, 0, 0), { material: 'cimbra', qty: q * 1.05 }], labor: [formWork(q * 1.05), steelWork(kg), concreteWork(q * e, mix)], waitDays: 7, waitReason: 'curado y descimbrado de losa' }
    } },
  { id: 'losaVigueta', name: 'Losa de vigueta y bovedilla', unit: 'm²', stage: 'losas', params: [
    { key: 'bovedilla', label: 'Bovedilla', default: 'concreto', options: [['concreto', 'De concreto'], ['poliestireno', 'De poliestireno']] }, { key: 'mezcla', label: 'Concreto', default: 'obra', options: MIX }],
    compute: (q, p) => {
      const eps = str(p, 'bovedilla', 'concreto') === 'poliestireno', mix = str(p, 'mezcla', 'obra')
      return { spec: `vigueta pretensada @ 70 cm, bovedilla ${eps ? 'de poliestireno' : 'de concreto 15x25x56'}, capa de compresión de 5 cm f'c 200 kg/cm² con malla 6x6-10/10 y apuntalamiento`,
        materials: [{ material: 'vigueta', qty: q / 0.7 * 1.05 }, { material: eps ? 'bovedillaEps' : 'bovedillaConcreto', qty: q * (eps ? 1.17 : 5.7) * 1.03 }, ...concrete(q * 0.07, '200', mix), { material: 'malla6610', qty: q * 1.1 }, { material: 'cimbra', qty: q * 0.3 }],
        labor: [{ name: 'Apuntalamiento y colocación de vigueta y bovedilla', crewDays: q / 12, official: 1, helper: 2 }, concreteWork(q * 0.07, mix)], waitDays: 7, waitReason: 'curado y retiro de puntales' }
    } },
  { id: 'firme', name: 'Firme de concreto', unit: 'm²', stage: 'firmes', params: [
    { key: 'espesor', label: 'Espesor (cm)', default: 10, min: 5, max: 20, step: 1 }, { key: 'fc', label: 'Resistencia', default: '150', options: FC },
    { key: 'refuerzo', label: 'Refuerzo', default: 'malla6610', options: [['malla6610', 'Malla 6x6-10/10'], ['malla6666', 'Malla 6x6-6/6'], ['ninguno', 'Sin refuerzo']] },
    { key: 'mezcla', label: 'Concreto', default: 'obra', options: MIX },
    { key: 'acabado', label: 'Acabado', default: 'comun', options: [['comun', 'Común (para recibir piso)'], ['pulido', 'Pulido'], ['escobillado', 'Escobillado']] }],
    compute: (q, p) => {
      const e = num(p, 'espesor', 10) / 100, fc = str(p, 'fc', '150'), mix = str(p, 'mezcla', 'obra'), mesh = str(p, 'refuerzo', 'malla6610'), finish = str(p, 'acabado', 'comun')
      const rate = (mix === 'premezclado' ? 30 : 18) * (finish === 'pulido' ? 0.85 : 1)
      return { spec: `de ${fmt(e * 100, 0)} cm, concreto f'c ${fc} kg/cm² ${mix === 'premezclado' ? 'premezclado' : 'hecho en obra'}, ${mesh === 'ninguno' ? 'sin refuerzo' : `reforzado con malla electrosoldada ${mesh === 'malla6666' ? '6x6-6/6' : '6x6-10/10'} (traslape 10 %)`}, acabado ${finish === 'comun' ? 'común' : finish}, sobre terreno compactado`,
        materials: [...concrete(q * e, fc, mix), ...(mesh === 'ninguno' ? [] : [{ material: mesh, qty: q * 1.1 }])],
        labor: [{ name: 'Compactación, malla, colado y acabado de firme', crewDays: q / rate, official: 1, helper: 2 }], waitDays: 3, waitReason: 'curado de firme' }
    } },
  { id: 'aplanado', name: 'Aplanado', unit: 'm²', stage: 'acabados', params: [
    { key: 'material', label: 'Material', default: '1:4', options: [['1:4', 'Mortero cemento-arena 1:4'], ['1:5', 'Mortero cemento-arena 1:5'], ['yeso', 'Yeso']] },
    { key: 'espesor', label: 'Espesor (cm)', default: 1.5, min: 0.5, max: 4, step: 0.5 },
    { key: 'acabado', label: 'Acabado', default: 'fino', options: [['fino', 'Fino'], ['rustico', 'Rústico'], ['repellado', 'Solo repellado']] }],
    compute: (q, p) => {
      const material = str(p, 'material', '1:4'), e = num(p, 'espesor', 1.5), finish = str(p, 'acabado', 'fino')
      const plaster = material === 'yeso'
      const rate = plaster ? 12 : finish === 'repellado' ? 15 : finish === 'rustico' ? 12 : 9
      return { spec: `${plaster ? 'de yeso' : `con mortero cemento-arena ${material}`} de ${fmt(e, 1)} cm, acabado ${finish === 'rustico' ? 'rústico' : finish}, a plomo y regla`,
        materials: plaster ? [{ material: 'yeso', qty: q * e * 8.5 / 40 }] : mortar(q * e / 100 * 1.15, material),
        labor: [{ name: 'Aplanado', crewDays: q / rate, official: 1, helper: 1 }], waitDays: plaster ? 2 : 5, waitReason: 'secado del aplanado antes de pintar' }
    } },
  { id: 'pintura', name: 'Pintura vinílica', unit: 'm²', stage: 'acabados', params: [
    { key: 'manos', label: 'Manos', default: 2, min: 1, max: 5, step: 1 },
    { key: 'calidad', label: 'Calidad', default: 'std', options: [['eco', 'Económica (7 m²/L)'], ['std', 'Estándar (9 m²/L)'], ['pre', 'Premium (11 m²/L)']] },
    { key: 'sellador', label: 'Incluye sellador', default: true }],
    compute: (q, p) => {
      const coats = Math.max(1, Math.round(num(p, 'manos', 2))), paint = PAINT[str(p, 'calidad', 'std')] ?? PAINT.std, primer = yes(p, 'sellador', true)
      const litres = q * coats / paint.yield
      return { spec: `${paint.name} a ${coats} ${coats === 1 ? 'mano' : 'manos'}${primer ? ', con una mano de sellador vinílico 5x1' : ', sin sellador'} (rendimiento ${paint.yield} m²/L por mano)`,
        materials: [{ material: paint.material, qty: litres }, ...(primer ? [{ material: 'sellador', qty: q / 30 }] : [])],
        labor: [{ name: 'Pintura', crewDays: q * coats / 50 + (primer ? q / 100 : 0), official: 1, helper: 0 }], detail: `${fmt(litres, 1)} L de pintura ≈ ${fmt(litres / 19, 2)} cubetas de 19 L` }
    } },
  { id: 'piso', name: 'Piso cerámico / vitropiso / porcelanato', unit: 'm²', stage: 'acabados', params: tileParams(),
    compute: (q, p) => tiles(q, p, TILE_TYPES.some(t => t[0] === p.tipo) ? str(p, 'tipo', 'ceramico') : 'ceramico') },
  { id: 'zoclo', name: 'Zoclo del mismo material', unit: 'ml', stage: 'acabados', params: tileParams(),
    compute: (q, p) => {
      const c = tiles(q * 0.1 * 1.07, p, TILE_TYPES.some(t => t[0] === p.tipo) ? str(p, 'tipo', 'ceramico') : 'ceramico')
      return { ...c, spec: `de 10 cm de altura, cortado de ${c.spec}`, labor: [{ name: 'Colocación de zoclo', crewDays: q / 20, official: 1, helper: 1 }], detail: undefined }
    } },
  { id: 'azulejo', name: 'Azulejo en muros', unit: 'm²', stage: 'acabados', params: [{ key: 'formato', label: 'Formato (cm)', default: '30x45', options: Object.keys(TILE_FORMATS).map(k => [k, k.replace('x', ' × ')]) }],
    compute: (q, p) => { const c = tiles(q, p, 'azulejo', 0.8); return { ...c, spec: c.spec.replace('azulejo para muro', 'azulejo') } } },
  { id: 'impermeabilizacion', name: 'Impermeabilización de azotea', unit: 'm²', stage: 'acabados', params: [
    { key: 'anos', label: 'Garantía', default: '5', options: [['3', '3 años'], ['5', '5 años'], ['7', '7 años'], ['10', '10 años']] }, { key: 'malla', label: 'Malla de refuerzo', default: true }],
    compute: (q, p) => {
      const years = IMPER[str(p, 'anos', '5')] ? str(p, 'anos', '5') : '5', t = IMPER[years], mesh = yes(p, 'malla', true)
      return { spec: `con impermeabilizante acrílico de ${years} años en dos manos (${fmt(t.litres, 1)} L/m²), sellador${mesh ? ' y malla de refuerzo de poliéster' : ''}`,
        materials: [{ material: t.material, qty: q * t.litres }, { material: 'selladorImper', qty: q * 0.2 }, ...(mesh ? [{ material: 'mallaImper', qty: q * 1.1 }] : [])],
        labor: [{ name: 'Impermeabilización', crewDays: q / 50, official: 1, helper: 1 }] }
    } },
  { id: 'puerta', name: 'Puerta', unit: 'pza', stage: 'canceleria', params: [{ key: 'tipo', label: 'Tipo', default: 'interior', options: [['interior', 'Interior de tambor'], ['exterior', 'Exterior metálica']] }],
    compute: (q, p) => { const ext = str(p, 'tipo', 'interior') === 'exterior'; return { spec: ext ? 'exterior metálica con marco, chapa y bisagras' : 'interior de tambor 0.90 × 2.10 m con marco, chapa y bisagras', materials: [{ material: ext ? 'puertaExt' : 'puertaInt', qty: q }], labor: [{ name: 'Colocación de puertas', crewDays: q / 3, official: 1, helper: 0 }] } } },
  { id: 'ventana', name: 'Ventana de aluminio', unit: 'm²', stage: 'canceleria', params: [],
    compute: q => ({ spec: 'corrediza de aluminio con vidrio de 6 mm, incluye sellado perimetral', materials: [{ material: 'ventana', qty: q }], labor: [{ name: 'Colocación de ventanas', crewDays: q / 4, official: 1, helper: 1 }] }) },
  { id: 'salidaElectrica', name: 'Salida eléctrica', unit: 'salida', stage: 'instalaciones', params: [{ key: 'tipo', label: 'Tipo', default: 'contacto', options: [['contacto', 'Contacto'], ['apagador', 'Apagador'], ['luminaria', 'Centro de luz']] }],
    compute: (q, p) => { const t = str(p, 'tipo', 'contacto'); return { spec: `para ${t === 'luminaria' ? 'centro de luz' : t}, con tubo conduit de 1/2", cable THW cal. 12, chalupa y ${t === 'luminaria' ? 'portalámpara' : 'accesorio con placa'}`,
      materials: [{ material: 'conduit', qty: q * 2.5 }, { material: 'cable12', qty: q * 16 }, { material: 'chalupa', qty: q }, { material: t === 'luminaria' ? 'socket' : 'accesorio', qty: q }], labor: [{ name: 'Instalación eléctrica', crewDays: q / 4, official: 1, helper: 1 }] } } },
  { id: 'centroCarga', name: 'Centro de carga', unit: 'pza', stage: 'instalaciones', params: [{ key: 'circuitos', label: 'Circuitos', default: 4, min: 1, max: 24, step: 1 }],
    compute: (q, p) => { const n = Math.round(num(p, 'circuitos', 4)); return { spec: `con ${n} interruptores termomagnéticos de 1 polo`, materials: [{ material: 'centroCarga', qty: q }, { material: 'pastilla', qty: q * n }], labor: [{ name: 'Centro de carga', crewDays: q / 2, official: 1, helper: 0 }] } } },
  { id: 'salidaHidro', name: 'Salida hidrosanitaria', unit: 'salida', stage: 'instalaciones', params: [{ key: 'tipo', label: 'Mueble', default: 'otro', options: [['wc', 'WC (descarga de 4")'], ['otro', 'Lavabo, regadera o fregadero (2")']] }],
    compute: (q, p) => { const wc = str(p, 'tipo', 'otro') === 'wc'; return { spec: `alimentación de agua de 1/2" y descarga de PVC sanitario de ${wc ? '4' : '2'}", con conexiones`,
      materials: [{ material: 'tuboHidra', qty: q }, { material: wc ? 'pvc4' : 'pvc2', qty: q * 0.5 }, { material: 'conexiones', qty: q }], labor: [{ name: 'Instalación hidrosanitaria', crewDays: q / 1.5, official: 1, helper: 1 }] } } },
  { id: 'mueble', name: 'Mueble sanitario', unit: 'pza', stage: 'muebles', params: [{ key: 'tipo', label: 'Mueble', default: 'wc', options: Object.entries(FIXTURES) }],
    compute: (q, p) => { const t = FIXTURES[str(p, 'tipo', 'wc')] ? str(p, 'tipo', 'wc') : 'wc'; return { spec: `${FIXTURES[t]} con accesorios de conexión`, materials: [{ material: t, qty: q }], labor: [{ name: 'Colocación de muebles', crewDays: q / 3, official: 1, helper: 0 }] } } },
  { id: 'libre', name: 'Concepto libre', unit: 'unidad', stage: 'otros', params: [{ key: 'jornadas', label: 'Jornadas de cuadrilla por unidad', default: 0, min: 0, max: 100, step: 0.05 }],
    compute: (q, p) => ({ spec: '', materials: [], labor: num(p, 'jornadas', 0) > 0 ? [{ name: 'Mano de obra del concepto', crewDays: q * num(p, 'jornadas', 0), official: 1, helper: 1 }] : [] }) },
]
export const CONCEPTS: Record<string, ConceptDef> = Object.fromEntries(CONCEPT_LIST.map(c => [c.id, c]))
export const CONCEPT_ORDER = CONCEPT_LIST.map(c => c.id)

export function defaultParams(concept: string): Record<string, BudgetParam> {
  return Object.fromEntries((CONCEPTS[concept]?.params ?? []).map(p => [p.key, p.default]))
}
export function newLine(concept: string, quantity: number, params: Record<string, BudgetParam> = {}, origin: BudgetLine['origin'] = 'manual', note?: string): BudgetLine {
  // Same bounds as parseBudget, so a long request can never make the saved project unreadable.
  const clean = (v: number) => Number(Math.min(1e7, Math.max(0, v)).toFixed(3))
  const text = note && note.length > 300 ? `${note.slice(0, 299)}…` : note
  return { id: uid(), concept, quantity: clean(quantity), params: { ...defaultParams(concept), ...params }, origin, ...(text ? { note: text } : {}) }
}

// ---------------------------------------------------------------- evaluation

export interface MaterialUse extends Need { name: string; unit: string; price: number; cost: number }
export interface LineResult {
  line: BudgetLine; name: string; spec: string; unit: string; stage: Stage; known: boolean
  materials: MaterialUse[]; materialCost: number; directCost: number
  labor: Activity[]; crewDays: number; officialDays: number; helperDays: number; laborCost: number
  waitDays: number; waitReason?: string; detail?: string
}
export interface ExplosionRow { material: Material; exact: number; purchase: number; price: number; cost: number; overridden: boolean }
export interface StageResult { id: Stage; name: string; lines: LineResult[]; materialCost: number; laborCost: number; crewDays: number; workDays: number; waitDays: number; waitReason?: string }
export interface BudgetResult {
  lines: LineResult[]; stages: StageResult[]; explosion: ExplosionRow[]
  materialsExact: number; materialsPurchase: number; rounding: number; freeCost: number
  officialDays: number; helperDays: number; crewDays: number; laborCost: number
  workDays: number; waitDays: number; totalDays: number; weeks: number
  direct: number; indirect: number; vat: number; total: number
}

export const priceOf = (budget: Budget, id: string) => budget.prices[id] ?? MATERIALS[id]?.price ?? 0
const roundUp = (value: number, step: number) => (value <= 1e-9 ? 0 : Math.ceil(value / step - 1e-9) * step)
const halfDay = (v: number) => Math.ceil(v * 2 - 1e-9) / 2

export function evaluateLine(budget: Budget, line: BudgetLine): LineResult {
  const def = CONCEPTS[line.concept], s = budget.settings
  const c: Computed = def ? def.compute(line.quantity, line.params) : { spec: 'Concepto no disponible en esta versión', materials: [], labor: [] }
  const materials = c.materials.filter(n => MATERIALS[n.material] && n.qty > 1e-9).map(n => {
    const mat = MATERIALS[n.material], price = priceOf(budget, n.material)
    return { ...n, name: mat.name, unit: mat.unit, price, cost: n.qty * price }
  })
  const free = def?.id === 'libre' ? line.quantity * (line.customUnitPrice ?? 0) : 0
  const crewDays = c.labor.reduce((t, a) => t + a.crewDays, 0)
  const officialDays = c.labor.reduce((t, a) => t + a.crewDays * a.official, 0), helperDays = c.labor.reduce((t, a) => t + a.crewDays * a.helper, 0)
  const materialCost = materials.reduce((t, x) => t + x.cost, 0)
  return {
    line, known: Boolean(def), name: def?.id === 'libre' ? line.customName?.trim() || 'Concepto libre' : def?.name ?? line.concept,
    spec: c.spec, unit: def?.id === 'libre' ? line.customUnit?.trim() || 'unidad' : def?.unit ?? '', stage: def?.stage ?? 'otros',
    materials, materialCost, directCost: free, labor: c.labor, crewDays, officialDays, helperDays,
    laborCost: officialDays * s.wageOfficial + helperDays * s.wageHelper, waitDays: line.quantity > 0 ? c.waitDays ?? 0 : 0, waitReason: c.waitReason, detail: c.detail,
  }
}

export function evaluateBudget(budget: Budget): BudgetResult {
  const s = budget.settings, lines = budget.lines.map(l => evaluateLine(budget, l))
  const totals = new Map<string, number>()
  for (const l of lines) for (const x of l.materials) totals.set(x.material, (totals.get(x.material) ?? 0) + x.qty)
  const explosion = [...totals].map(([id, exact]) => {
    const material = MATERIALS[id], purchase = Number(roundUp(exact, material.step).toFixed(2)), price = priceOf(budget, id)
    return { material, exact, purchase, price, cost: purchase * price, overridden: budget.prices[id] !== undefined }
  }).sort((a, b) => b.cost - a.cost)
  const stages = STAGES.map(([id, name]) => {
    const own = lines.filter(l => l.stage === id), crewDays = own.reduce((t, l) => t + l.crewDays, 0)
    const wait = own.reduce<LineResult | undefined>((best, l) => (l.waitDays > (best?.waitDays ?? 0) ? l : best), undefined)
    return { id, name, lines: own, materialCost: own.reduce((t, l) => t + l.materialCost + l.directCost, 0), laborCost: own.reduce((t, l) => t + l.laborCost, 0), crewDays, workDays: halfDay(crewDays / s.crews), waitDays: wait?.waitDays ?? 0, waitReason: wait?.waitReason }
  }).filter(st => st.lines.length)
  const materialsExact = lines.reduce((t, l) => t + l.materialCost, 0), materialsPurchase = explosion.reduce((t, r) => t + r.cost, 0)
  const freeCost = lines.reduce((t, l) => t + l.directCost, 0), laborCost = lines.reduce((t, l) => t + l.laborCost, 0)
  const workDays = stages.reduce((t, st) => t + st.workDays, 0), waitDays = stages.reduce((t, st) => t + st.waitDays, 0)
  const direct = materialsPurchase + freeCost + (s.includeLabor ? laborCost : 0), indirect = direct * s.indirectPct / 100, vat = s.addVat ? (direct + indirect) * 0.16 : 0
  return {
    lines, stages, explosion, materialsExact, materialsPurchase, rounding: materialsPurchase - materialsExact, freeCost,
    officialDays: lines.reduce((t, l) => t + l.officialDays, 0), helperDays: lines.reduce((t, l) => t + l.helperDays, 0), crewDays: lines.reduce((t, l) => t + l.crewDays, 0), laborCost,
    workDays, waitDays, totalDays: workDays + waitDays, weeks: (workDays + waitDays) / s.workdaysPerWeek,
    direct, indirect, vat, total: direct + indirect + vat,
  }
}

/**
 * Crews a contractor would typically put on site for this amount of work: about 100 crew-days
 * each (≈ 4 months of work per crew), between 1 and 8. Small jobs stay with one crew.
 */
export const suggestedCrews = (crewDays: number) => Math.min(8, Math.max(1, Math.ceil(crewDays / 100)))

// ---------------------------------------------------------------- takeoff from the model

const EXTERIOR = /patio|jard[ií]n|estacionamiento|cochera abierta|terraza|andador|exterior|abiert[oa]|banqueta|rampa|maniobra|caj[oó]n|alberca|azotea/i
const BATH = /ba[ñn]o|sanitario|wc|medio ba/i, KITCHEN = /cocina|cocineta/i, LAUNDRY = /lavander|lavadero|cuarto de servicio|patio de servicio/i
const UNIT = /depto|departamento|unidad|local|vivienda|suite/i
export const isExteriorSpace = (room: Pick<Room, 'name'>) => EXTERIOR.test(room.name)

const key = (p: Point) => `${p.x.toFixed(2)},${p.y.toFixed(2)}`
const angle = (from: Point, to: Point) => ((Math.round(Math.atan2(to.y - from.y, to.x - from.x) * 180 / Math.PI) % 360) + 360) % 360
function onBoundary(point: Point, polygon: Point[], tolerance = 0.06) {
  return polygon.some((a, i) => {
    const b = polygon[(i + 1) % polygon.length], dx = b.x - a.x, dy = b.y - a.y, len2 = dx * dx + dy * dy
    const t = len2 ? Math.max(0, Math.min(1, ((point.x - a.x) * dx + (point.y - a.y) * dy) / len2)) : 0
    return Math.hypot(point.x - (a.x + t * dx), point.y - (a.y + t * dy)) <= tolerance
  })
}
function perimeter(room: Room) { return roomPolygon(room).reduce((t, p, i, all) => t + Math.hypot(all[(i + 1) % all.length].x - p.x, all[(i + 1) % all.length].y - p.y), 0) }

export interface WallMeasure { level: number; netArea: number; length: number; height: number; castillos: number }
/** Net wall area (openings removed), wall centerline length and column (castillo) count per level. */
export function measureWalls(project: Project): WallMeasure[] {
  const segments = getWallSegments(project)
  return project.levels.map(level => {
    const own = segments.filter(s => s.level === level.id)
    const unique = new Map<string, { a: Point; b: Point }>()
    let netArea = 0, height = 0
    for (const s of own) {
      const a = { x: s.x1, y: s.y1 }, b = { x: s.x2, y: s.y2 }, len = Math.hypot(b.x - a.x, b.y - a.y)
      if (len < 0.01) continue
      netArea += len * s.height
      height = Math.max(height, s.bottom + s.height)
      const k = [key(a), key(b)].sort().join('|')
      if (!unique.has(k)) unique.set(k, { a, b })
    }
    const pieces = [...unique.values()]
    const length = pieces.reduce((t, s) => t + Math.hypot(s.b.x - s.a.x, s.b.y - s.a.y), 0)
    // A node needs a castillo unless it only continues a straight wall (two opposite directions).
    const directions = new Map<string, Set<number>>()
    for (const s of pieces) {
      directions.set(key(s.a), (directions.get(key(s.a)) ?? new Set()).add(angle(s.a, s.b)))
      directions.set(key(s.b), (directions.get(key(s.b)) ?? new Set()).add(angle(s.b, s.a)))
    }
    const nodes = new Set([...directions].filter(([, d]) => !(d.size === 2 && Math.abs(Math.abs([...d][0] - [...d][1]) - 180) <= 1)).map(([k]) => k))
    // Intermediate castillos every 3 m along straight runs between nodes.
    const lines = new Map<string, Array<{ from: number; to: number; dir: Point; origin: Point }>>()
    for (const s of pieces) {
      let dx = s.b.x - s.a.x, dy = s.b.y - s.a.y
      const len = Math.hypot(dx, dy); dx /= len; dy /= len
      if (dx < -1e-6 || (Math.abs(dx) <= 1e-6 && dy < 0)) { dx = -dx; dy = -dy }
      const offset = -dy * s.a.x + dx * s.a.y, k = `${dx.toFixed(3)}:${dy.toFixed(3)}:${offset.toFixed(2)}`
      const t1 = s.a.x * dx + s.a.y * dy, t2 = s.b.x * dx + s.b.y * dy
      lines.set(k, [...(lines.get(k) ?? []), { from: Math.min(t1, t2), to: Math.max(t1, t2), dir: { x: dx, y: dy }, origin: s.a }])
    }
    let intermediate = 0
    for (const group of lines.values()) {
      group.sort((a, b) => a.from - b.from)
      const runs: Array<{ from: number; to: number }> = []
      for (const g of group) { const last = runs.at(-1); if (last && g.from <= last.to + 0.01) last.to = Math.max(last.to, g.to); else runs.push({ from: g.from, to: g.to }) }
      const { dir } = group[0], offsetPoint = group[0].origin
      const offset = -dir.y * offsetPoint.x + dir.x * offsetPoint.y
      for (const run of runs) {
        const stops = [run.from, run.to]
        for (const k of nodes) {
          const [x, y] = k.split(',').map(Number), t = x * dir.x + y * dir.y
          if (Math.abs(-dir.y * x + dir.x * y - offset) < 0.02 && t > run.from + 0.01 && t < run.to - 0.01) stops.push(t)
        }
        stops.sort((a, b) => a - b)
        for (let i = 1; i < stops.length; i++) intermediate += Math.max(0, Math.ceil((stops[i] - stops[i - 1]) / 3 - 1e-6) - 1)
      }
    }
    return { level: level.id, netArea, length, height, castillos: nodes.size + intermediate }
  })
}

interface OpeningCount { interiorDoors: number; exteriorDoors: number; doorWidthByRoom: Map<string, number>; windowArea: number; windows: number }
function countOpenings(project: Project): OpeningCount {
  const seenDoors = new Set<string>(), seenWindows = new Set<string>(), doorWidthByRoom = new Map<string, number>()
  let interiorDoors = 0, exteriorDoors = 0, windowArea = 0, windows = 0
  for (const room of project.rooms) {
    for (const door of room.doors) {
      const seg = openingSegment(room, door)
      doorWidthByRoom.set(room.id, (doorWidthByRoom.get(room.id) ?? 0) + door.width)
      if (!seg) continue
      const mid = { x: (seg.start.x + seg.end.x) / 2, y: (seg.start.y + seg.end.y) / 2 }, k = `${room.level}:${key(mid)}`
      if (seenDoors.has(k)) continue
      seenDoors.add(k)
      const shared = project.rooms.some(other => other.id !== room.id && other.level === room.level && !isExteriorSpace(other) && onBoundary(mid, roomPolygon(other)))
      if (shared && !isExteriorSpace(room)) interiorDoors++; else exteriorDoors++
    }
    for (const w of room.windows) {
      const seg = openingSegment(room, w), k = seg ? `${room.level}:${key({ x: (seg.start.x + seg.end.x) / 2, y: (seg.start.y + seg.end.y) / 2 })}` : `${room.id}:${w.id}`
      if (seenWindows.has(k)) continue
      seenWindows.add(k); windows++; windowArea += w.width * w.height
    }
  }
  for (const wall of project.freeWalls ?? []) {
    for (const door of wall.doors) { if (freeWallOpeningSegment(wall, door)) interiorDoors++ }
    for (const w of wall.windows) { windows++; windowArea += w.width * w.height }
  }
  return { interiorDoors, exteriorDoors, doorWidthByRoom, windowArea, windows }
}

export interface TakeoffFacts { groundArea: number; coveredArea: number; roofArea: number; wallArea: number; wallLength: number; foundationLength: number; castillos: number; interiorDoors: number; exteriorDoors: number; windowArea: number; bathrooms: number; kitchens: number }
export interface Takeoff { lines: BudgetLine[]; facts: TakeoffFacts; notes: string[] }

/**
 * Quantity takeoff of a complete work (obra negra and finishes) from the editable model.
 * Uses the same wall mesh as 2D/3D, so heights and openings are already discounted.
 */
export function takeoffFromProject(project: Project, label = ''): Takeoff {
  const levels = [...project.levels].sort((a, b) => a.elevation - b.elevation), ground = levels[0]?.id ?? 0
  const walls = measureWalls(project), wallsOf = (id: number) => walls.find(w => w.level === id)
  const rooms = project.rooms.filter(r => roomArea(r) > 0.01), interior = rooms.filter(r => !isExteriorSpace(r))
  const areaOn = (id: number, list: Room[]) => list.filter(r => r.level === id).reduce((t, r) => t + roomArea(r), 0)
  const groundArea = areaOn(ground, rooms), covered = levels.map(l => areaOn(l.id, interior))
  const coveredArea = covered.reduce((t, a) => t + a, 0)
  const roofArea = covered.reduce((t, a, i) => t + Math.max(0, a - (covered[i + 1] ?? 0)), 0) * 1.08
  const slabArea = coveredArea * 1.08
  const foundationLength = wallsOf(ground)?.length ?? 0
  const wallArea = walls.reduce((t, w) => t + w.netArea, 0), wallLength = walls.reduce((t, w) => t + w.length, 0), castilloMl = walls.reduce((t, w) => t + w.castillos * w.height, 0)
  const castillos = walls.reduce((t, w) => t + w.castillos, 0)
  const o = countOpenings(project)
  const baths = interior.filter(r => BATH.test(r.name)), kitchens = interior.filter(r => KITCHEN.test(r.name) && !/integral/i.test(r.name)), laundries = interior.filter(r => LAUNDRY.test(r.name))
  const tileWall = baths.reduce((t, r) => t + Math.max(0, perimeter(r) - (o.doorWidthByRoom.get(r.id) ?? 0)) * 1.8, 0)
  const skirting = interior.filter(r => !BATH.test(r.name)).reduce((t, r) => t + Math.max(0, perimeter(r) - (o.doorWidthByRoom.get(r.id) ?? 0)), 0)
  // Electrical outlets by use; the generic rule scales with the area of each space.
  let lights = 0, sockets = 0, switches = 0
  for (const r of interior) {
    const a = roomArea(r)
    if (BATH.test(r.name)) { lights += 1; sockets += 1; switches += 1 }
    else if (KITCHEN.test(r.name)) { lights += 1; sockets += 4; switches += 1 }
    else { const l = Math.max(1, Math.ceil(a / 12)); lights += l; sockets += Math.max(2, Math.ceil(a / 6)); switches += l }
  }
  const units = Math.max(1, interior.filter(r => UNIT.test(r.name)).length)
  const circuits = Math.min(24, Math.ceil((lights + sockets) / Math.max(1, units) / 10) + 1)
  const tag = (text: string) => (label ? `${label} · ${text}` : text)
  const lines: BudgetLine[] = []
  const add = (concept: string, q: number, note: string, params: Record<string, BudgetParam> = {}) => { if (q > 1e-6) lines.push(newLine(concept, q, params, 'proyecto', tag(note))) }
  const excavationWidth = 0.8, excavationDepth = 0.8
  add('trazo', groundArea * 1.15, 'superficie de planta baja + 15 % de holgura perimetral')
  add('excavacion', foundationLength * excavationWidth * excavationDepth, `${fmt(foundationLength)} ml de cimentación × ${excavationWidth} × ${excavationDepth} m`)
  add('plantilla', foundationLength * 0.6, 'bajo zapata corrida de 60 cm')
  add('zapata', foundationLength, 'bajo todos los muros de planta baja')
  add('relleno', foundationLength * excavationWidth * excavationDepth * 0.65, 'volumen excavado menos cimentación (≈ 65 %)')
  add('cadena', foundationLength, 'cadena de desplante sobre la zapata')
  add('muro', foundationLength * 0.4, 'muro de enrase de 40 cm entre zapata y cadena')
  add('muro', wallArea, `muros de ${levels.length} ${levels.length === 1 ? 'nivel' : 'niveles'}, descontando puertas y ventanas`)
  add('castillo', castilloMl, `${castillos} castillos: esquinas, cruces y a cada 3 m como máximo`)
  add('cadena', wallLength, 'dala de cerramiento en todos los muros')
  add('losaVigueta', slabArea, 'espacios cubiertos + 8 % por apoyos sobre muros')
  add('salidaElectrica', lights, 'centros de luz según uso y superficie', { tipo: 'luminaria' })
  add('salidaElectrica', sockets, 'contactos según uso y superficie', { tipo: 'contacto' })
  add('salidaElectrica', switches, 'un apagador por centro de luz', { tipo: 'apagador' })
  add('centroCarga', units, units === 1 ? 'un tablero' : `un tablero por unidad (${units})`, { circuitos: circuits })
  add('salidaHidro', baths.length, 'WC de cada baño', { tipo: 'wc' })
  add('salidaHidro', baths.length * 2 + kitchens.length + laundries.length, 'lavabos, regaderas, fregaderos y lavaderos', { tipo: 'otro' })
  add('firme', groundArea, 'todos los espacios de planta baja')
  add('aplanado', wallArea * 2 - tileWall, 'muros por ambas caras, sin la zona de azulejo')
  add('aplanado', coveredArea, 'plafones bajo losa', { material: 'yeso' })
  add('piso', interior.reduce((t, r) => t + roomArea(r), 0), 'espacios interiores de todos los niveles')
  add('zoclo', skirting, 'perímetro de espacios interiores sin baños, descontando puertas')
  add('azulejo', tileWall, 'baños hasta 1.80 m de altura')
  add('pintura', wallArea * 2 - tileWall, 'muros por ambas caras, sin azulejo')
  add('pintura', coveredArea, 'plafones')
  add('impermeabilizacion', roofArea, 'azotea: losa sin nivel superior')
  add('puerta', o.interiorDoors, 'puertas entre espacios interiores', { tipo: 'interior' })
  add('puerta', o.exteriorDoors, 'accesos desde el exterior o áreas comunes', { tipo: 'exterior' })
  add('ventana', o.windowArea, `${o.windows} ${o.windows === 1 ? 'ventana' : 'ventanas'} del modelo`)
  add('mueble', baths.length, 'un WC por baño', { tipo: 'wc' })
  add('mueble', baths.length, 'un lavabo por baño', { tipo: 'lavabo' })
  add('mueble', baths.length, 'una regadera por baño', { tipo: 'regadera' })
  add('mueble', kitchens.length, 'un fregadero por cocina', { tipo: 'fregadero' })
  add('mueble', laundries.length, 'un lavadero por área de lavado', { tipo: 'lavadero' })
  const notes = [
    'Cuantificación automática desde el modelo: revisa cada cantidad antes de comprar o cotizar.',
    'La cimentación propuesta (zapata corrida de 60 × 20 cm) es un supuesto para presupuesto; la definitiva depende del estudio de suelo y del cálculo estructural.',
  ]
  if (!rooms.length) notes.push('El proyecto no tiene espacios: dibuja habitaciones para cuantificar.')
  if (interior.length < rooms.length) notes.push(`${rooms.length - interior.length} espacios se consideran exteriores (sin losa, piso cerámico ni plafón) por su nombre.`)
  return { lines, facts: { groundArea, coveredArea, roofArea, wallArea, wallLength, foundationLength, castillos, interiorDoors: o.interiorDoors, exteriorDoors: o.exteriorDoors, windowArea: o.windowArea, bathrooms: baths.length, kitchens: kitchens.length }, notes }
}

// ---------------------------------------------------------------- text interpretation

export interface SpaceSpec { name: string; width: number; depth: number; height: number; doors?: number; windows?: number; description?: string }
export const SPACE_DOOR = { width: 0.9, height: 2.1 }
/** Window width used for a measured space wall of the given length. */
export const spaceWindowWidth = (wallLength: number) => Math.max(0.6, Math.min(1.2, wallLength - 0.4))
/**
 * A single measured space as a one-room project, so a text request ("cuarto de 4x4") is quantified by
 * the same takeoff as a drawn project. Up to 2 doors (south, west) and 2 windows (north, east).
 */
export function spaceProject(spec: SpaceSpec): Project {
  const { name, width: w, depth: d, height } = spec
  const doors = Math.max(0, Math.min(2, spec.doors ?? 1)), windows = Math.max(0, Math.min(2, spec.windows ?? 1))
  const sill = Math.min(1.1, height - 1.2)
  const r: Room = { id: uid(), name, x: 1, y: 1, width: w, depth: d, height, level: 0, color: '#b4c8bd',
    doors: (['south', 'west'] as const).slice(0, doors).map(wall => ({ id: uid(), wall, offset: Math.min(0.5, (wall === 'south' ? w : d) - 1.0), width: SPACE_DOOR.width, height: SPACE_DOOR.height, sill: 0 })),
    windows: (['north', 'east'] as const).slice(0, windows).map(wall => { const side = wall === 'north' ? w : d, width = spaceWindowWidth(side); return { id: uid(), wall, offset: (side - width) / 2, width, height: 1, sill } }) }
  const now = new Date().toISOString()
  return { id: 'texto', name, category: 'Presupuesto', createdAt: now, updatedAt: now, plot: { width: w + 2, depth: d + 2 }, rooms: [r], furniture: [], levels: [{ id: 0, name: 'Planta baja', elevation: 0 }], notes: [], description: spec.description ?? name }
}

export interface TextResult { lines: BudgetLine[]; unrecognized: string[]; missing: string[]; adjusted: string[] }

const WORD_NUMBERS: Record<string, number> = { un: 1, una: 1, uno: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7, ocho: 8, nueve: 9, diez: 10, doce: 12, quince: 15, veinte: 20 }
const KEYWORDS: Array<[string, RegExp]> = [
  ['firme', /\bfirmes?\b|piso de concreto|plancha de concreto/],
  ['losaVigueta', /vigueta|bovedilla/],
  ['impermeabilizacion', /impermeabiliz/],
  ['pintura', /\bpintura|\bpintar|vinilic/],
  ['aplanado', /aplanad|enjarre|repell|zarpeo|\byeso\b/],
  ['zoclo', /zoclo/],
  ['azulejo', /azulejo|lambrin/],
  ['piso', /vitropiso|porcelanato|ceramic|loseta|\bpisos?\b/],
  ['tablaroca', /tablaroca|panel de yeso|drywall|durock/],
  ['losaMaciza', /\blosas?\b|techo de concreto|colado de techo/],
  ['castillo', /castillo/],
  ['cadena', /\bcadena|\bdala|\btrabe/],
  ['zapata', /zapata|cimentacion corrida/],
  ['cimientoMamposteria', /mamposteria|piedra braza|cimiento de piedra/],
  ['plantilla', /plantilla/],
  ['excavacion', /excava/],
  ['relleno', /relleno/],
  ['trazo', /\btrazo|limpieza/],
  ['centroCarga', /centro de carga|tablero electrico/],
  ['salidaElectrica', /contacto|apagador|salidas? electric|luminaria|centros? de luz|\bfoco/],
  ['mueble', /\bwc\b|inodoro|excusado|lavabo|regadera|fregadero|tarja|lavadero/],
  ['puerta', /\bpuertas?\b/],
  ['ventana', /ventana|cancel/],
  ['muro', /\bmuros?\b|\bbarda|\bpared|\bblock|\bbloque|tabique|tabicon|ladrillo/],
]
const ROOM_NAMES: Record<string, string> = { cuarto: 'Cuarto', recamara: 'Recámara', habitacion: 'Habitación', bodega: 'Bodega', oficina: 'Oficina', estudio: 'Estudio', local: 'Local', cochera: 'Cochera', bano: 'Baño', cocina: 'Cocina', sala: 'Sala', comedor: 'Comedor', ampliacion: 'Ampliación', construccion: 'Construcción' }
const ROOM_WORDS = new RegExp(`\\b(${Object.keys(ROOM_NAMES).join('|')})\\b`)
const CONCEPT_START = '(?:firme|losa|vigueta|impermeab|pintura|pintar|aplanad|enjarre|repell|zoclo|azulejo|vitropiso|porcelanato|piso|ceramic|tablaroca|castillo|cadena|dala|zapata|mamposteria|plantilla|excava|relleno|contacto|apagador|centro de|wc|lavabo|regadera|fregadero|lavadero|puerta|ventana|muro|barda|block|tabique|cuarto|recamara|bano|cocina)'
const AREA_UNITS = new Set(['trazo', 'plantilla', 'firme', 'losaMaciza', 'losaVigueta', 'aplanado', 'pintura', 'piso', 'azulejo', 'impermeabilizacion', 'muro', 'tablaroca', 'ventana'])
const LINEAR_UNITS = new Set(['zapata', 'cadena', 'castillo', 'zoclo'])
const VOLUME_UNITS = new Set(['excavacion', 'relleno', 'cimientoMamposteria'])
/** Concepts a room takeoff already contains; a later mention without quantity adjusts them. */
const WALL_FINISHES = new Set(['pintura', 'aplanado', 'azulejo', 'tablaroca'])
const NUMBER = '(\\d+(?:\\.\\d+)?)'
const HEIGHT = new RegExp(`\\b(?:altura|alto)\\s*(?:de\\s*)?${NUMBER}|${NUMBER}\\s*(?:m|mts|metros)?\\s*de\\s*alt(?:o|ura)\\b`)

const normalize = (text: string) => text.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
  .replace(/[×*]/g, 'x').replace(/m²/g, 'm2').replace(/m³/g, 'm3').replace(/(\d),(\d)/g, '$1.$2').replace(/[^\S\n]+/g, ' ')

function splitChunks(text: string): string[] {
  const split = new RegExp(`\\s*(?:,|\\by\\b|\\bcon\\b|\\bmas\\b|\\+)\\s*(?=(?:el |la |los |las |un |una |\\d+ )?${CONCEPT_START})`, 'g')
  return normalize(text).split(/\n|;|\.(?!\d)/).flatMap(part => part.split(split)).map(s => s.trim()).filter(s => s.length > 1)
}

/** Removes specification tokens that look like dimensions: mesh 6x6-10/10, block 15x20x40, tile formats, sections, heights. */
function measurementText(chunk: string, concept?: string): string {
  let s = chunk.replace(/\b6\s*x\s*6\s*[- ]?\s*\d+\s*\/\s*\d+/g, ' ').replace(/\b\d+\s*x\s*20\s*x\s*40\b/g, ' ').replace(HEIGHT, ' ')
  if (concept === 'piso' || concept === 'zoclo' || concept === 'azulejo') s = s.replace(/\b(30|33|45|60)\s*x\s*(33|45|60|120)\b(?!\s*(?:m\b|mts|metros))/g, ' ')
  if (concept === 'cadena' || concept === 'castillo') s = s.replace(/\b(1\d|2\d|30)\s*x\s*(1\d|2\d|30|40)\b(?!\s*(?:m\b|mts|metros))/g, ' ')
  return s
}

function paramsFor(concept: string, chunk: string): Record<string, BudgetParam> {
  const params: Record<string, BudgetParam> = {}
  const cm = chunk.match(/(\d+(?:\.\d+)?)\s*(?:cm|cms|centimetros)\b/), fc = chunk.match(/f\s*'?\s*c\s*=?\s*(\d{3})/)
  if (cm && ['firme', 'losaMaciza', 'aplanado', 'plantilla'].includes(concept)) params.espesor = Number(cm[1])
  if (fc) params.fc = ['150', '200', '250'].reduce((best, v) => (Math.abs(Number(v) - Number(fc[1])) < Math.abs(Number(best) - Number(fc[1])) ? v : best), '200')
  if (/premezclad|\bolla\b|bombead/.test(chunk)) params.mezcla = 'premezclado'
  if (concept === 'firme') {
    if (/sin malla|sin refuerzo/.test(chunk)) params.refuerzo = 'ninguno'
    else if (/6\s*x\s*6\s*[- ]?\s*6\s*\/\s*6|calibre 6/.test(chunk)) params.refuerzo = 'malla6666'
    else if (/malla|electrosoldada/.test(chunk)) params.refuerzo = 'malla6610'
    if (/pulid/.test(chunk)) params.acabado = 'pulido'
    if (/escobill/.test(chunk)) params.acabado = 'escobillado'
  }
  if (concept === 'pintura') {
    const coats = chunk.match(/(\d+|una|dos|tres|cuatro|cinco)\s*manos?\b/)
    if (coats) params.manos = Math.min(5, Number(coats[1]) || WORD_NUMBERS[coats[1]] || 2)
    if (/premium|alta calidad|lavable/.test(chunk)) params.calidad = 'pre'
    if (/economic|barata/.test(chunk)) params.calidad = 'eco'
    if (/sin sellador/.test(chunk)) params.sellador = false
  }
  if (concept === 'piso' || concept === 'zoclo') {
    params.tipo = /porcelanato/.test(chunk) ? 'porcelanato' : /vitropiso/.test(chunk) ? 'vitropiso' : 'ceramico'
    const format = chunk.match(/\b(33|45|60)\s*x\s*(33|45|60|120)\b/)
    if (format && TILE_FORMATS[`${format[1]}x${format[2]}`]) params.formato = `${format[1]}x${format[2]}`
    else if (params.tipo === 'porcelanato') params.formato = '60x60'
    if (/diagonal/.test(chunk)) params.colocacion = 'diagonal'
  }
  if (concept === 'azulejo') { const format = chunk.match(/\b(30|33|45|60)\s*x\s*(33|45|60|120)\b/); if (format && TILE_FORMATS[`${format[1]}x${format[2]}`]) params.formato = `${format[1]}x${format[2]}` }
  if (concept === 'muro') {
    const block = chunk.match(/(?:block|bloque)[^\d]{0,12}(12|15|20)\b/) ?? chunk.match(/\b(12|15|20)\s*x\s*20\s*x\s*40/)
    params.pieza = /tabicon/.test(chunk) ? 'tabicon' : /tabique|ladrillo/.test(chunk) ? 'tabique' : block ? `block${block[1]}` : 'block15'
    const mix = chunk.match(/1\s*:\s*([45])/)
    if (mix) params.mortero = `1:${mix[1]}`
  }
  if (concept === 'aplanado') {
    if (/\byeso\b/.test(chunk)) params.material = 'yeso'
    const mix = chunk.match(/1\s*:\s*([45])/)
    if (mix) params.material = `1:${mix[1]}`
    if (/rustic/.test(chunk)) params.acabado = 'rustico'
    if (/repell|zarpeo/.test(chunk) && !/fino/.test(chunk)) params.acabado = 'repellado'
  }
  if (concept === 'impermeabilizacion') { const y = chunk.match(/\b(3|5|7|10)\s*anos/); if (y) params.anos = y[1]; if (/sin malla/.test(chunk)) params.malla = false }
  if (concept === 'puerta' && /exterior|principal|metalica|entrada|acceso/.test(chunk)) params.tipo = 'exterior'
  if (concept === 'salidaElectrica') params.tipo = /apagador/.test(chunk) ? 'apagador' : /luminaria|centros? de luz|foco/.test(chunk) ? 'luminaria' : 'contacto'
  if (concept === 'losaVigueta' && /poliestireno|unicel/.test(chunk)) params.bovedilla = 'poliestireno'
  if (concept === 'cadena' || concept === 'castillo') {
    const section = chunk.match(/\b(1\d|2\d|30)\s*x\s*(1\d|2\d|30|40)\b(?!\s*(?:m\b|mts|metros))/)
    if (section) { params.ancho = Number(section[1]) / 100; params.peralte = Number(section[2]) / 100 }
    if (/varilla|3\/8|1\/2/.test(chunk) && !/armex/.test(chunk)) params.armado = /1\/2/.test(chunk) ? '4v12' : '4v38'
  }
  return params
}

/** Interprets short Spanish construction requests into budget lines. Unknown text is reported, never guessed. */
export function parseBudgetText(text: string): TextResult {
  const lines: BudgetLine[] = [], unrecognized: string[] = [], missing: string[] = [], adjusted: string[] = []
  let lastArea = 0, roomLines: BudgetLine[] = []
  let room: { name: string; w: number; d: number; height: number } | undefined
  for (const chunk of splitChunks(text)) {
    const found = KEYWORDS.find(([, re]) => re.test(chunk))?.[0]
    const heightMatch = chunk.match(HEIGHT)
    const s = measurementText(chunk, found)
    const dims = [...s.matchAll(new RegExp(`${NUMBER}\\s*(?:m|mts|metros)?\\s*x\\s*${NUMBER}(?:\\s*(?:m|mts|metros)?\\s*x\\s*${NUMBER})?`, 'g'))].map(d => [Number(d[1]), Number(d[2]), d[3] === undefined ? undefined : Number(d[3])] as const)
    const roomWord = chunk.match(ROOM_WORDS)
    const height = heightMatch ? Math.min(6, Math.max(2, Number(heightMatch[1] ?? heightMatch[2]))) : room?.height ?? 2.6
    const chunkRoom = roomWord && dims.length ? { name: ROOM_NAMES[roomWord[1]], w: dims[0][0], d: dims[0][1], height } : undefined
    // A room with dimensions and no finish-specific concept becomes a complete takeoff.
    if (chunkRoom && (!found || found === 'muro' || found === 'mueble')) {
      const { name, w, d } = chunkRoom
      if (w < 1.5 || d < 1.5 || w > 30 || d > 30) { unrecognized.push(`${chunk} (cada lado debe medir entre 1.5 y 30 m)`); continue }
      roomLines = takeoffFromProject(spaceProject({ name, width: w, depth: d, height, description: chunk }), `${name} de ${fmt(w)} × ${fmt(d)} m, altura ${fmt(height)} m`).lines.map(l => ({ ...l, origin: 'texto' as const }))
      if (found === 'muro') { const pieza = paramsFor('muro', chunk).pieza; for (const l of roomLines) if (l.concept === 'muro') l.params = { ...l.params, pieza } }
      lines.push(...roomLines)
      room = chunkRoom; lastArea = w * d
      continue
    }
    if (!found) { unrecognized.push(chunk); continue }
    const params = paramsFor(found, chunk)
    const area = s.match(/(\d+(?:\.\d+)?)\s*(?:m2|mts2|mt2|metros cuadrados|m\^2)/), volume = s.match(/(\d+(?:\.\d+)?)\s*(?:m3|metros cubicos)/)
    const linear = s.match(/(\d+(?:\.\d+)?)\s*(?:ml|metros lineales|m lineales)\b/), length = s.match(/(\d+(?:\.\d+)?)\s*(?:m|mts|metros)?\s*de largo/)
    const plainMetres = s.match(/(\d+(?:\.\d+)?)\s*(?:m|mts|metros)\b(?!\s*x)/)
    const countMatch = s.match(/^(?:(?:el|la|los|las)\s+)?(\d+|un|una|uno|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez|doce|quince|veinte)\b/) ?? s.match(/(\d+)\s*(?:pzas?|piezas?|unidades|salidas?|juegos?)\b/)
    const n = countMatch ? Number(countMatch[1]) || WORD_NUMBERS[countMatch[1]] || 0 : 0
    const explicit = Boolean(area || volume || linear || length || plainMetres || dims.length || n)
    // "cuarto de 4x4 con piso de porcelanato y pintura a 3 manos": adjust the room lines instead of duplicating them.
    const sameInRoom = roomLines.filter(l => l.concept === found && (found !== 'aplanado' || params.material !== 'yeso' || l.params.material === 'yeso'))
    if (!explicit && sameInRoom.length && found !== 'mueble') {
      for (const l of sameInRoom) l.params = { ...l.params, ...params }
      adjusted.push(`${CONCEPTS[found].name}: ${chunk}`)
      continue
    }
    if (found === 'mueble') {
      const types = Object.keys(FIXTURES).filter(t => new RegExp(t === 'wc' ? '\\bwc\\b|inodoro|excusado' : t === 'fregadero' ? 'fregadero|tarja' : t).test(chunk))
      const inRoom = new Set(roomLines.filter(l => l.concept === 'mueble').map(l => l.params.tipo))
      for (const t of types) {
        if (!n && inRoom.has(t)) { adjusted.push(`${FIXTURES[t]}: ya incluido en el espacio`); continue }
        lines.push(newLine('mueble', n || 1, { tipo: t }, 'texto', chunk))
        lines.push(newLine('salidaHidro', n || 1, { tipo: t === 'wc' ? 'wc' : 'otro' }, 'texto', chunk))
      }
      continue
    }
    const near = chunkRoom ?? (roomWord ? room : undefined)
    let quantity = 0, assumption = ''
    if (AREA_UNITS.has(found)) {
      if (area) quantity = Number(area[1])
      else if (near && WALL_FINISHES.has(found)) {
        quantity = 2 * (near.w + near.d) * near.height - 0.9 * 2.1 - Math.min(1.2, near.w - 0.4) + (/techo|plafon/.test(chunk) ? near.w * near.d : 0)
        assumption = `muros interiores de ${near.name.toLowerCase()} de ${fmt(near.w)} × ${fmt(near.d)} m${/techo|plafon/.test(chunk) ? ' y plafón' : ''}, sin puerta ni ventana`
      } else if (dims.length) quantity = found === 'ventana' ? dims[0][0] * dims[0][1] * (n || 1) : dims[0][0] * dims[0][1]
      else if (length && (found === 'muro' || found === 'tablaroca')) { quantity = Number(length[1]) * height; assumption = `${fmt(Number(length[1]))} m de largo × ${fmt(height)} m de alto` }
      else if (plainMetres && found !== 'ventana') quantity = Number(plainMetres[1])
      else if (found === 'ventana' && n) { quantity = n * 1.2; assumption = 'se suponen ventanas de 1.20 × 1.00 m' }
      else if (lastArea && ['aplanado', 'pintura', 'piso', 'firme', 'impermeabilizacion', 'azulejo', 'losaMaciza', 'losaVigueta'].includes(found)) { quantity = lastArea; assumption = 'misma superficie que el concepto anterior' }
    } else if (LINEAR_UNITS.has(found)) {
      if (linear) quantity = Number(linear[1])
      else if (near && found === 'zoclo') { quantity = 2 * (near.w + near.d) - 0.9; assumption = `perímetro de ${near.name.toLowerCase()} sin la puerta` }
      else if (plainMetres) quantity = Number(plainMetres[1])
      else if (n && found === 'castillo') { quantity = n * height; assumption = `${n} castillos de ${fmt(height)} m` }
    } else if (VOLUME_UNITS.has(found)) {
      if (volume) quantity = Number(volume[1]); else if (dims.length && dims[0][2] !== undefined) quantity = dims[0][0] * dims[0][1] * dims[0][2]
    } else quantity = n || (found === 'centroCarga' ? 1 : 0)
    if (quantity <= 0) missing.push(`${CONCEPTS[found].name}: indica la cantidad en ${CONCEPTS[found].unit}`)
    else if (AREA_UNITS.has(found)) lastArea = quantity
    lines.push(newLine(found, quantity, params, 'texto', assumption ? `${chunk} · ${assumption}` : chunk))
  }
  return { lines, unrecognized, missing, adjusted }
}

// ---------------------------------------------------------------- budget helpers

export function replaceProjectLines(budget: Budget, lines: BudgetLine[]): Budget {
  return { ...budget, lines: [...budget.lines.filter(l => l.origin !== 'proyecto'), ...lines], updatedAt: new Date().toISOString() }
}
export function sortLinesByStage(lines: BudgetLine[]): BudgetLine[] {
  const order = new Map(STAGES.map(([id], i) => [id, i]))
  return [...lines].sort((a, b) => (order.get(CONCEPTS[a.concept]?.stage ?? 'otros') ?? 99) - (order.get(CONCEPTS[b.concept]?.stage ?? 'otros') ?? 99))
}
export const ensureBudget = (budget?: Budget) => budget ?? emptyBudget()
export const money = (n: number) => n.toLocaleString('es-MX', { style: 'currency', currency: 'MXN', maximumFractionDigits: 2 })
export const quantity = (n: number, digits = 2) => fmt(n, digits)
