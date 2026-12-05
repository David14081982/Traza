import { useEffect, useMemo, useState } from 'react'
import { Copy, FileDown, Mail, MapPin, MessageCircle, Trash2, UserPlus } from 'lucide-react'
import type { Project } from './engine'
import type { Budget } from './budgetSchema'
import { quantity } from './budget'
import { emailLink, mapsLink, parseSuppliers, quoteGroups, quoteMessage, quoteSubject, validEmail, whatsappLink, whatsappNumber, type QuoteGroup, type QuoteProfile, type Supplier } from './quotes'
import { getSetting, setSetting } from './storage'
import { downloadExport, exportFilename } from './exports'

const PROFILE_KEY = 'quote-profile', SUPPLIERS_KEY = 'suppliers'
const newId = () => globalThis.crypto?.randomUUID?.() ?? `prov-${Date.now()}-${Math.random().toString(36).slice(2)}`

function SupplierForm({ onSave }: { onSave: (s: Omit<Supplier, 'id' | 'trades'>) => void }) {
  const [name, setName] = useState(''), [phone, setPhone] = useState(''), [email, setEmail] = useState('')
  const phoneOk = !phone.trim() || whatsappNumber(phone) !== null, emailOk = !email.trim() || validEmail(email)
  const ready = name.trim() && (phone.trim() || email.trim()) && phoneOk && emailOk
  return <div className="quote-form">
    <label>Nombre del proveedor<input value={name} maxLength={120} onChange={e => setName(e.target.value)} placeholder="Ej.: Materiales El Pino" /></label>
    <div className="field-grid">
      <label>WhatsApp<input value={phone} inputMode="tel" maxLength={30} className={phoneOk ? '' : 'needs-value'} onChange={e => setPhone(e.target.value)} placeholder="10 dígitos" /></label>
      <label>Correo<input value={email} type="email" maxLength={160} className={emailOk ? '' : 'needs-value'} onChange={e => setEmail(e.target.value)} placeholder="ventas@…" /></label>
    </div>
    <button className="secondary small" disabled={!ready} onClick={() => { onSave({ name: name.trim(), phone: phone.trim(), email: email.trim() }); setName(''); setPhone(''); setEmail('') }}><UserPlus size={16} />Guardar proveedor</button>
  </div>
}

function TradeCard({ project, group, profile, suppliers, onSuppliers, onNotice }: { project: Project; group: QuoteGroup; profile: QuoteProfile; suppliers: Supplier[]; onSuppliers: (next: Supplier[]) => void; onNotice: (text: string, error?: boolean) => void }) {
  const message = useMemo(() => quoteMessage(project.name, group, profile), [project.name, group, profile])
  const subject = quoteSubject(project.name, group), own = suppliers.filter(s => s.trades.includes(group.trade.id))
  const [busy, setBusy] = useState(false)
  async function pdf() {
    setBusy(true)
    try {
      const { quoteRequestPDF } = await import('./budgetExport')
      const data = await quoteRequestPDF(project, group, profile), name = `${exportFilename(project)}-cotizacion-${group.trade.id}.pdf`
      const file = new File([data], name, { type: 'application/pdf' })
      // On phones the share sheet sends the PDF straight to WhatsApp or e-mail; elsewhere it downloads.
      if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [file] })) { try { await navigator.share({ files: [file], title: subject, text: message }); return } catch (e) { if (e instanceof DOMException && e.name === 'AbortError') return } }
      downloadExport(data, 'application/pdf', name)
      onNotice('Solicitud en PDF descargada: adjúntala en WhatsApp o en tu correo.')
    } catch (e) { onNotice(e instanceof Error ? e.message : String(e), true) } finally { setBusy(false) }
  }
  async function copy() {
    try { await navigator.clipboard.writeText(message); onNotice('Mensaje copiado: pégalo en el chat o correo del proveedor.') }
    catch { onNotice('Este navegador no permite copiar; usa WhatsApp o correo.', true) }
  }
  return <section className="quote-trade">
    <div className="budget-stage-head"><h3>{group.trade.name}</h3><span>{group.items.length} {group.items.length === 1 ? 'concepto' : 'conceptos'}</span></div>
    <details><summary>Ver lista y mensaje</summary>
      <ul className="budget-materials">{group.items.map(i => <li key={i.name}><span>{i.name}</span><span>{quantity(i.quantity)} {i.unit}</span></li>)}</ul>
      <pre className="quote-message">{message}</pre>
    </details>
    {own.map(s => <div className="quote-supplier" key={s.id}>
      <strong>{s.name}</strong>
      <div className="quote-actions">
        {s.phone && whatsappNumber(s.phone) && <a className="secondary small" href={whatsappLink(message, s.phone)} target="_blank" rel="noopener noreferrer"><MessageCircle size={16} />WhatsApp</a>}
        {s.email && validEmail(s.email) && <a className="secondary small" href={emailLink(message, subject, s.email)}><Mail size={16} />Correo</a>}
        <button className="icon-button danger" aria-label={`Quitar ${s.name}`} onClick={() => onSuppliers(suppliers.map(x => (x.id === s.id ? { ...x, trades: x.trades.filter(t => t !== group.trade.id) } : x)).filter(x => x.trades.length))}><Trash2 size={15} /></button>
      </div>
    </div>)}
    {own.length > 0 && <span className="muted quote-caption">Para cualquier proveedor</span>}
    <div className="quote-actions">
      <a className="secondary small" href={mapsLink(group, profile.location)} target="_blank" rel="noopener noreferrer"><MapPin size={16} />Buscar cerca</a>
      <a className="secondary small" href={whatsappLink(message)} target="_blank" rel="noopener noreferrer"><MessageCircle size={16} />WhatsApp</a>
      <a className="secondary small" href={emailLink(message, subject)}><Mail size={16} />Correo</a>
      <button className="secondary small" onClick={() => void copy()}><Copy size={16} />Copiar</button>
      <button className="secondary small" disabled={busy} onClick={() => void pdf()}><FileDown size={16} />{busy ? 'Preparando…' : 'PDF'}</button>
    </div>
    <details><summary>Agregar proveedor de {group.trade.name.toLowerCase()}</summary>
      <SupplierForm onSave={s => onSuppliers([...suppliers, { ...s, id: newId(), trades: [group.trade.id] }])} />
    </details>
  </section>
}

export default function QuotePanel({ project, budget }: { project: Project; budget: Budget }) {
  const groups = useMemo(() => quoteGroups(budget), [budget])
  const [profile, setProfile] = useState<QuoteProfile>({ location: '', signature: '' })
  const [suppliers, setSuppliers] = useState<Supplier[]>([])
  const [notice, setNotice] = useState<{ text: string; error?: boolean } | null>(null)
  useEffect(() => {
    let active = true
    void Promise.all([getSetting<unknown>(PROFILE_KEY, null), getSetting<unknown>(SUPPLIERS_KEY, [])]).then(([p, s]) => {
      if (!active) return
      const raw = (p && typeof p === 'object' ? p : {}) as Record<string, unknown>
      setProfile({ location: typeof raw.location === 'string' ? raw.location.slice(0, 160) : '', signature: typeof raw.signature === 'string' ? raw.signature.slice(0, 160) : '' })
      setSuppliers(parseSuppliers(s))
    }).catch(() => undefined)
    return () => { active = false }
  }, [])
  const saveProfile = (patch: Partial<QuoteProfile>) => { const next = { ...profile, ...patch }; setProfile(next); void setSetting(PROFILE_KEY, next).catch(() => undefined) }
  const saveSuppliers = (next: Supplier[]) => { setSuppliers(next); void setSetting(SUPPLIERS_KEY, next).then(() => setNotice({ text: 'Directorio de proveedores actualizado en este dispositivo.' })).catch(e => setNotice({ text: String(e), error: true })) }

  if (!groups.length) return <p className="muted">Agrega conceptos con materiales para preparar solicitudes de cotización.</p>
  return <div className="quote-panel">
    <p className="muted">TRAZA agrupa tu lista de compra por giro. Busca proveedores cerca, guárdalos y envía la solicitud desde tu propio WhatsApp o correo con un toque; nada se envía sin que tú lo confirmes.</p>
    <div className="field-grid">
      <label>Entrega en (colonia, ciudad)<input value={profile.location} maxLength={160} placeholder="Ej.: Col. Centro, Hermosillo" onChange={e => saveProfile({ location: e.target.value })} /></label>
      <label>Tu nombre o empresa<input value={profile.signature} maxLength={160} placeholder="Firma del mensaje" onChange={e => saveProfile({ signature: e.target.value })} /></label>
    </div>
    {notice && <p role="status" className={'notice' + (notice.error ? ' error-text' : '')}>{notice.text}</p>}
    {groups.map(g => <TradeCard key={g.trade.id} project={project} group={g} profile={profile} suppliers={suppliers} onSuppliers={saveSuppliers} onNotice={(text, error) => setNotice({ text, error })} />)}
  </div>
}
