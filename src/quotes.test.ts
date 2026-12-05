import { describe, expect, it } from 'vitest'
import { MATERIALS, newLine } from './budget'
import { emptyBudget } from './budgetSchema'
import { MATERIAL_TRADE, TRADES, emailLink, mapsLink, parseSuppliers, quoteGroups, quoteMessage, whatsappLink, whatsappNumber } from './quotes'

const budget = { ...emptyBudget(), lines: [newLine('firme', 20), newLine('pintura', 60), newLine('salidaElectrica', 4), { ...newLine('libre', 2), customName: 'Minisplit inverter 1 ton', customUnit: 'pza', customUnitPrice: 0 }] }
const profile = { location: 'Col. Centro, Hermosillo', signature: 'Arq. Ana López' }

describe('solicitudes de cotización', () => {
  it('cada material del catálogo pertenece a un giro de proveedor', () => {
    const trades = new Set(TRADES.map(t => t.id))
    for (const id of Object.keys(MATERIALS)) expect(trades.has(MATERIAL_TRADE[id]), id).toBe(true)
  })

  it('agrupa la lista de compra por giro con cantidades de compra', () => {
    const groups = quoteGroups(budget)
    expect(groups.map(g => g.trade.id)).toEqual(['obra', 'pinturas', 'electrico', 'otros'])
    const obra = groups[0].items
    expect(obra.find(i => i.name.startsWith('Cemento'))!.quantity).toBe(15)
    expect(groups.at(-1)!.items).toEqual([{ name: 'Minisplit inverter 1 ton', quantity: 2, unit: 'pza' }])
  })

  it('el mensaje lista materiales, lugar de entrega y firma, sin precios', () => {
    const message = quoteMessage('Casa Centro', quoteGroups(budget)[0], profile)
    expect(message).toContain('«Casa Centro», con entrega en Col. Centro, Hermosillo')
    expect(message).toContain('• 15 bulto 50 kg — Cemento gris CPC 30R')
    expect(message).toContain('precio unitario con IVA')
    expect(message.trim().endsWith('Arq. Ana López')).toBe(true)
    expect(message).not.toMatch(/\$/)
  })

  it('listas largas se recortan y remiten al PDF', () => {
    const long = { trade: TRADES[0], items: Array.from({ length: 300 }, (_, i) => ({ name: `Material número ${i}`, quantity: i + 1, unit: 'pza' })) }
    const message = quoteMessage('Obra', long, { location: '', signature: '' })
    expect(message.length).toBeLessThan(3700)
    expect(message).toMatch(/conceptos más \(ver PDF/)
  })

  it('números de WhatsApp de México y enlaces que abre el usuario', () => {
    expect(whatsappNumber('662 123 4567')).toBe('526621234567')
    expect(whatsappNumber('+52 1 662 123 4567')).toBe('5216621234567')
    expect(whatsappNumber('+1 (602) 555-0100')).toBe('16025550100')
    expect(whatsappNumber('12345')).toBeNull()
    expect(whatsappLink('Hola & bien', '6621234567')).toBe('https://wa.me/526621234567?text=Hola%20%26%20bien')
    expect(whatsappLink('Hola')).toBe('https://wa.me/?text=Hola')
    expect(emailLink('Lista', 'Asunto', 'ventas@pino.mx')).toBe('mailto:ventas%40pino.mx?subject=Asunto&body=Lista')
    expect(emailLink('Lista', 'Asunto', 'no es correo')).toBe('mailto:?subject=Asunto&body=Lista')
    const group = quoteGroups(budget)[0]
    expect(mapsLink(group, '')).toBe('https://www.google.com/maps/search/?api=1&query=materiales%20para%20construcci%C3%B3n%20cerca%20de%20m%C3%AD')
    expect(decodeURIComponent(mapsLink(group, 'Hermosillo'))).toContain('materiales para construcción en Hermosillo')
  })

  it('el directorio guardado se sanea al leerlo', () => {
    expect(parseSuppliers('x')).toEqual([])
    expect(parseSuppliers([{ id: 'a', name: 'Pino', phone: '6621234567', email: 3, trades: ['obra', 'inventado'] }, { id: 'b', name: ' ' }]))
      .toEqual([{ id: 'a', name: 'Pino', phone: '6621234567', email: '', trades: ['obra'] }])
  })
})
