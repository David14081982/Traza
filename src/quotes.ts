// Quote requests to local suppliers: the shopping list grouped by trade, a ready-to-send message and
// links the user opens on their own device (WhatsApp click-to-chat, e-mail, Google Maps search).
// Nothing is sent automatically: each message goes out from the user's own WhatsApp or e-mail.
import type { Budget } from './budgetSchema'
import { evaluateBudget, quantity } from './budget'

export interface Trade { id: string; name: string; search: string }
export const TRADES: Trade[] = [
  { id: 'obra', name: 'Materiales para construcción', search: 'materiales para construcción' },
  { id: 'concreto', name: 'Concreto premezclado', search: 'concreto premezclado' },
  { id: 'tablaroca', name: 'Tablaroca y sistemas en seco', search: 'tablaroca' },
  { id: 'pisos', name: 'Pisos y azulejos', search: 'pisos y azulejos' },
  { id: 'pinturas', name: 'Pinturas e impermeabilizantes', search: 'tienda de pinturas e impermeabilizantes' },
  { id: 'electrico', name: 'Material eléctrico', search: 'material eléctrico' },
  { id: 'plomeria', name: 'Plomería y muebles de baño', search: 'plomería y muebles de baño' },
  { id: 'puertas', name: 'Puertas y herrería', search: 'puertas y herrería' },
  { id: 'aluminio', name: 'Aluminio y vidrio', search: 'aluminio y vidrio ventanas' },
  { id: 'otros', name: 'Otros conceptos', search: '' },
]
/** Trade of every catalog material; src/quotes.test.ts checks that none is missing. */
export const MATERIAL_TRADE: Record<string, string> = {
  cemento: 'obra', cal: 'obra', arena: 'obra', grava: 'obra', piedra: 'obra', banco: 'obra', var38: 'obra', var12: 'obra', alambron: 'obra', alambre: 'obra', armex: 'obra',
  malla6610: 'obra', malla6666: 'obra', cimbra: 'obra', block12: 'obra', block15: 'obra', block20: 'obra', tabique: 'obra', tabicon: 'obra', yeso: 'obra', vigueta: 'obra', bovedillaConcreto: 'obra', bovedillaEps: 'obra',
  premezclado150: 'concreto', premezclado200: 'concreto', premezclado250: 'concreto',
  panelyeso: 'tablaroca', poste: 'tablaroca', canal: 'tablaroca', tornillo: 'tablaroca', redimix: 'tablaroca', cinta: 'tablaroca',
  pegazulejo: 'pisos', pegaporcelanato: 'pisos', boquilla: 'pisos', ceramico: 'pisos', vitropiso: 'pisos', porcelanato: 'pisos', azulejo: 'pisos',
  pinturaEco: 'pinturas', pinturaStd: 'pinturas', pinturaPre: 'pinturas', sellador: 'pinturas', imper3: 'pinturas', imper5: 'pinturas', imper7: 'pinturas', imper10: 'pinturas', selladorImper: 'pinturas', mallaImper: 'pinturas',
  cable12: 'electrico', conduit: 'electrico', chalupa: 'electrico', accesorio: 'electrico', socket: 'electrico', centroCarga: 'electrico', pastilla: 'electrico',
  tuboHidra: 'plomeria', pvc2: 'plomeria', pvc4: 'plomeria', conexiones: 'plomeria', wc: 'plomeria', lavabo: 'plomeria', regadera: 'plomeria', fregadero: 'plomeria', lavadero: 'plomeria',
  puertaInt: 'puertas', puertaExt: 'puertas', ventana: 'aluminio',
}

export interface QuoteItem { name: string; quantity: number; unit: string }
export interface QuoteGroup { trade: Trade; items: QuoteItem[] }
export interface QuoteProfile { location: string; signature: string }
export interface Supplier { id: string; name: string; phone: string; email: string; trades: string[] }

/** Purchase quantities (already rounded to sale units) grouped by supplier trade, plus free concepts. */
export function quoteGroups(budget: Budget): QuoteGroup[] {
  const result = evaluateBudget(budget), byTrade = new Map<string, QuoteItem[]>()
  const push = (trade: string, item: QuoteItem) => byTrade.set(trade, [...(byTrade.get(trade) ?? []), item])
  for (const row of result.explosion) if (row.purchase > 0) push(MATERIAL_TRADE[row.material.id] ?? 'otros', { name: row.material.name, quantity: row.purchase, unit: row.material.unit })
  for (const line of budget.lines) if (line.concept === 'libre' && line.quantity > 0 && line.customName?.trim()) push('otros', { name: line.customName.trim(), quantity: line.quantity, unit: line.customUnit || 'pza' })
  return TRADES.filter(t => byTrade.has(t.id)).map(trade => ({ trade, items: byTrade.get(trade.id)! }))
}

const MAX_MESSAGE = 3500
/** Message a supplier receives; long lists are cut and point to the PDF so links stay usable. */
export function quoteMessage(projectName: string, group: QuoteGroup, profile: QuoteProfile): string {
  const head = `Hola, buen día. Solicito cotización de ${group.trade.id === 'otros' ? 'los siguientes conceptos' : 'los siguientes materiales'} para la obra «${projectName}»${profile.location.trim() ? `, con entrega en ${profile.location.trim()}` : ''}:`
  const tail = ['', 'Por favor indíquenme precio unitario con IVA, disponibilidad, tiempo y costo de entrega, y vigencia de la cotización. Gracias.', profile.signature.trim()].filter((l, i) => i < 2 || l).join('\n')
  const lines: string[] = []
  let length = head.length + tail.length + 40
  for (const [i, item] of group.items.entries()) {
    const line = `• ${quantity(item.quantity)} ${item.unit} — ${item.name}`
    if (length + line.length + 1 > MAX_MESSAGE) { lines.push(`… y ${group.items.length - i} conceptos más (ver PDF de la solicitud).`); break }
    lines.push(line); length += line.length + 1
  }
  return [head, '', ...lines, tail].join('\n')
}

/** International number for WhatsApp: 10-digit Mexican numbers get the 52 country code. */
export function whatsappNumber(raw: string): string | null {
  const digits = raw.replace(/\D/g, '')
  if (digits.length === 10) return `52${digits}`
  if ((digits.length === 12 && digits.startsWith('52')) || (digits.length === 13 && digits.startsWith('521'))) return digits
  return digits.length >= 11 && digits.length <= 15 && raw.trim().startsWith('+') ? digits : null
}
export const validEmail = (value: string) => /^[^\s@<>()[\]\\,;:"]+@[^\s@<>()[\]\\,;:"]+\.[a-z]{2,}$/i.test(value.trim())

export const whatsappLink = (message: string, phone?: string) => `https://wa.me/${phone ? whatsappNumber(phone) ?? '' : ''}?text=${encodeURIComponent(message)}`
export const emailLink = (message: string, subject: string, email = '') => `mailto:${validEmail(email) ? encodeURIComponent(email.trim()) : ''}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(message)}`
export function mapsLink(group: QuoteGroup, location: string) {
  const what = group.trade.search || `proveedor de ${group.items[0]?.name ?? 'materiales'}`
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(location.trim() ? `${what} en ${location.trim()}` : `${what} cerca de mí`)}`
}
export const quoteSubject = (projectName: string, group: QuoteGroup) => `Solicitud de cotización · ${group.trade.name} · ${projectName}`

/** Sanitizes the user's supplier book read from device storage. */
export function parseSuppliers(value: unknown): Supplier[] {
  if (!Array.isArray(value)) return []
  const trades = new Set(TRADES.map(t => t.id))
  return value.slice(0, 200).flatMap(s => {
    if (!s || typeof s !== 'object') return []
    const { id, name, phone, email, trades: list } = s as Record<string, unknown>
    if (typeof id !== 'string' || typeof name !== 'string' || !name.trim()) return []
    return [{ id: id.slice(0, 80), name: name.slice(0, 120), phone: typeof phone === 'string' ? phone.slice(0, 30) : '', email: typeof email === 'string' ? email.slice(0, 160) : '', trades: Array.isArray(list) ? list.filter((t): t is string => typeof t === 'string' && trades.has(t)) : [] }]
  })
}
