import { useCallback, useEffect, useRef, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import { Cloud, Download, LogOut, RefreshCw, Upload } from 'lucide-react';
import {getSetting,setSetting,getLocalProjectLimit,resetProjectAllowance,syncAllowanceAccount} from './storage';
import {autosaveKey} from './CloudAutosave';
import CloudHistory from './CloudHistory';
import type { Project } from './engine';
import { createCloudSync, type CloudSnapshot } from './cloudSync';
import { cloudConfigured, getCloudClient, getSession, listCloudProjects, resetPassword, signIn, signOut, signUp, updatePassword, type CloudProject } from './services';

export interface CloudAccountProps {
  projects: Project[];
  onImport: (project: Project) => Promise<void>;
  onNotice?: (message: string) => void;
}
type AccountMode = 'signin' | 'signup' | 'recover';
function messageOf(error: unknown) {
  const text = error && typeof error === 'object' && 'message' in error ? String(error.message) : String(error);
  if (text === 'Invalid login credentials') return 'Correo o contraseña incorrectos.';
  if (text === 'Email not confirmed') return 'Confirma tu correo antes de iniciar sesión.';
  if (/fetch|network/i.test(text)) return 'No se pudo conectar con la nube. Revisa tu conexión; la copia local sigue disponible.';
  return text;
}
const dateLabel = (date: string) => Number.isFinite(Date.parse(date)) ? new Date(date).toLocaleString('es-MX') : 'Fecha no disponible';

export default function CloudAccount({ projects, onImport, onNotice }: CloudAccountProps) {
  const [projectLimit,setProjectLimit]=useState(1);
  useEffect(()=>{const refresh=()=>{void getLocalProjectLimit().then(setProjectLimit);};refresh();window.addEventListener('traza-entitlement',refresh);return()=>window.removeEventListener('traza-entitlement',refresh);},[]);
  const [autoSync,setAutoSync]=useState(false);
  const [session, setSession] = useState<Session | null>(null);
  const [checking, setChecking] = useState(cloudConfigured);
  const [mode, setMode] = useState<AccountMode>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [passwordAgain, setPasswordAgain] = useState('');
  const [recovery, setRecovery] = useState(() => new URLSearchParams(window.location.search).has('recovery'));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [remote, setRemote] = useState<Omit<CloudProject, 'payload'>[]>([]);
  const [listing, setListing] = useState(false);
  const [listError, setListError] = useState('');
  const [pending, setPending] = useState<CloudSnapshot | null>(null);
  const [replace, setReplace] = useState(false);
  const busyRef = useRef(false);
  const accountRef = useRef('');
  const accountId = session?.user.id ?? '';
  accountRef.current = accountId;
  useEffect(()=>{let alive=true;if(accountId)void getSetting(autosaveKey(accountId),false).then(v=>{if(alive)setAutoSync(v);});else setAutoSync(false);return()=>{alive=false;};},[accountId]);

  useEffect(() => {
    if (!cloudConfigured) return;
    let alive = true;
    let unsubscribe: (() => void) | undefined;
    void getCloudClient().then(async client => {
      if (!alive) return;
      const { data } = client.auth.onAuthStateChange((event, current) => {
        if (!alive) return;
        setSession(current);
        void syncAllowanceAccount(current?.user.id??'');
        if (event === 'PASSWORD_RECOVERY') setRecovery(true);
        if (event === 'SIGNED_OUT') { setRecovery(false); setPending(null); }
      });
      unsubscribe = () => data.subscription.unsubscribe();
      const current = await getSession();
      if (alive) { setSession(current); setChecking(false); }
    }).catch(failure => { if (alive) { setError(messageOf(failure)); setChecking(false); } });
    return () => { alive = false; unsubscribe?.(); };
  }, []);

  const refresh = useCallback(async () => {
    if (!accountId) return;
    setListing(true); setListError('');
    try {
      const rows = await listCloudProjects();
      if (accountRef.current === accountId) setRemote(rows);
    } catch (failure) {
      if (accountRef.current === accountId) setListError(messageOf(failure));
    } finally { if (accountRef.current === accountId) setListing(false); }
  }, [accountId]);
  useEffect(() => {
    setRemote([]); setPending(null); setReplace(false); setListError(''); setListing(false);
    if (accountId) void refresh();
  }, [accountId, refresh]);

  const inform = (text: string) => { setNotice(text); onNotice?.(text); };
  async function run(operation: () => Promise<void>) {
    if (busyRef.current) return;
    busyRef.current = true; setBusy(true); setError(''); setNotice('');
    try { await operation(); } catch (failure) { setError(messageOf(failure)); }
    finally { busyRef.current = false; setBusy(false); }
  }
  const existing = pending ? projects.some(project => project.id === pending.project.id) : false;
  const slotOccupied = pending ? !projects.some(project=>project.id===pending.project.id)&&projects.length>=projectLimit : false;

  if (!cloudConfigured) return <div className="form-card"><Cloud aria-hidden="true"/><h2>Sincronización en la nube</h2><p>Tu proyecto se guarda en este dispositivo y puedes exportarlo como copia de seguridad.</p><div className="notice"><strong>Nube aún no conectada</strong><p>El registro, la recuperación de cuenta y la sincronización estarán disponibles cuando se configure el servicio. Puedes seguir diseñando sin cuenta.</p></div><button className="secondary full" disabled>Iniciar sesión · no disponible</button></div>;

  return <div className="form-card cloud-account" aria-busy={busy || checking} style={{ minWidth: 0, overflowWrap: 'anywhere' }}>
    <h2>Sincronización en la nube</h2>
    <p className="muted">El guardado local siempre está activo. Puedes subir y cargar versiones o activar una copia automática en tu cuenta.</p>
    {checking && <p role="status">Comprobando sesión…</p>}
    {error && <div role="alert" className="notice error-text">{error}</div>}
    {notice && <div role="status" className="notice">{notice}</div>}
    {!checking && !session && <form onSubmit={event => {
      event.preventDefault();
      void run(async () => {
        if (mode === 'recover') { await resetPassword(email.trim()); inform('Si el correo pertenece a una cuenta, recibirás un enlace para recuperar el acceso.'); return; }
        if (mode === 'signup') {
          const result = await signUp(email.trim(), password, name.trim() || 'Usuario Traza');
          setSession(result.session); inform(result.session ? 'Cuenta creada y sesión iniciada.' : 'Revisa tu correo para confirmar la cuenta antes de iniciar sesión.');
        } else { const result = await signIn(email.trim(), password); setSession(result.session); inform('Sesión iniciada. Tu proyecto local permanece en este dispositivo.'); }
        setPassword('');
      });
    }} style={{ display: 'grid', gap: 18 }}>
      <h3>{mode === 'signup' ? 'Crea tu cuenta' : mode === 'recover' ? 'Recupera tu acceso' : 'Entra a tu cuenta'}</h3>
      {recovery && <p className="notice">Abre el enlace de recuperación más reciente en este navegador. Si ha vencido, solicita uno nuevo.</p>}
      {mode === 'signup' && <label>Tu nombre<input value={name} onChange={event => setName(event.target.value)} autoComplete="name" maxLength={100}/></label>}
      <label>Correo electrónico<input required type="email" autoComplete="email" value={email} maxLength={254} onChange={event => setEmail(event.target.value)} disabled={busy}/></label>
      {mode !== 'recover' && <label>Contraseña<input required type="password" minLength={mode === 'signup' ? 8 : undefined} maxLength={128} autoComplete={mode === 'signup' ? 'new-password' : 'current-password'} value={password} onChange={event => setPassword(event.target.value)} disabled={busy}/></label>}
      <button className="button full" disabled={busy}>{busy ? 'Procesando…' : mode === 'signup' ? 'Crear cuenta' : mode === 'recover' ? 'Enviar enlace de recuperación' : 'Iniciar sesión'}</button>
      <div className="inline-actions"><button className="text-button" type="button" disabled={busy} onClick={() => { setMode(mode === 'signin' ? 'signup' : 'signin'); setError(''); }}>{mode === 'signin' ? 'Crear una cuenta' : 'Ya tengo una cuenta'}</button>{mode !== 'recover' && <button className="text-button" type="button" disabled={busy} onClick={() => { setMode('recover'); setError(''); }}>Olvidé mi contraseña</button>}</div>
    </form>}
    {session && <>
      <label className="checkbox-row"><input type="checkbox" checked={autoSync} onChange={event=>{const value=event.target.checked;void setSetting(autosaveKey(accountId),value).then(()=>{setAutoSync(value);window.dispatchEvent(new Event('traza-sync-preferences'));}).catch(e=>setError(messageOf(e)));}}/>Guardar automáticamente una copia en mi cuenta</label>
      <div className="settings-row"><div><strong>Sesión iniciada</strong><span style={{ overflowWrap: 'anywhere' }}>{session.user.email}</span></div><button className="secondary small" disabled={busy} onClick={() => void run(async () => { await signOut(); await resetProjectAllowance(); setSession(null); setPending(null); inform('Sesión cerrada. Tu proyecto local sigue guardado.'); })}><LogOut size={16}/>Salir</button></div>
      {recovery && <form onSubmit={event => { event.preventDefault(); void run(async () => {
        if (newPassword !== passwordAgain) throw new Error('Las contraseñas no coinciden.');
        await updatePassword(newPassword); setRecovery(false); setNewPassword(''); setPasswordAgain('');
        const location = new URL(window.location.href); location.searchParams.delete('recovery'); window.history.replaceState(window.history.state, '', location);
        inform('Contraseña actualizada.');
      }); }} style={{ display: 'grid', gap: 18 }}><h3>Elige una nueva contraseña</h3><label>Nueva contraseña<input required type="password" minLength={8} maxLength={128} autoComplete="new-password" value={newPassword} onChange={event => setNewPassword(event.target.value)} disabled={busy}/></label><label>Repite la contraseña<input required type="password" minLength={8} maxLength={128} autoComplete="new-password" value={passwordAgain} onChange={event => setPasswordAgain(event.target.value)} disabled={busy}/></label><button className="button" disabled={busy}>Actualizar contraseña</button></form>}
      <section aria-label="Proyecto local" style={{ display: 'grid', gap: 12 }}><h3>En este dispositivo</h3>{projects.length === 0 ? <p>Todavía no tienes un proyecto local. Crea uno o carga una copia de tu cuenta.</p> : projects.map(project => <div className="settings-row" key={project.id}><div><strong>{project.name}</strong><span>{project.plot.width} × {project.plot.depth} m · {project.rooms.length} espacios</span></div><button className="secondary small" disabled={busy || Boolean(pending)} onClick={() => void run(async () => {
        const result = await createCloudSync(accountId).upload(project);
        inform(`Proyecto guardado en tu cuenta · versión ${result.revision}.`); await refresh();
      })}><Upload size={16}/>Subir</button></div>)}</section>
      <section aria-label="Proyectos en la nube" style={{ display: 'grid', gap: 12 }}><div className="section-heading"><h3>En tu cuenta</h3><button className="icon-button" aria-label="Actualizar proyectos en la nube" disabled={busy || listing} onClick={() => void refresh()}><RefreshCw size={18}/></button></div>
        {listing && <p role="status">Consultando tus proyectos…</p>}{listError && <div className="notice error-text" role="alert">{listError}</div>}
        {!listing && !listError && remote.length === 0 && <p>Aún no hay proyectos guardados en tu cuenta.</p>}
        {remote.map(row => <div className="settings-row" key={row.id}><div><strong>{row.name}</strong><span>Versión {row.revision} · {dateLabel(row.updated_at)}</span></div><button className="secondary small" disabled={busy} onClick={() => void run(async () => { const snapshot = await createCloudSync(accountId).preview(row.id); setPending(snapshot); setReplace(false); })}><Download size={16}/>Cargar</button><CloudHistory projectId={row.id} onImport={onImport}/></div>)}
      </section>
      {pending && <section className="notice" aria-label="Confirmar versión de la nube" style={{ display: 'grid', gap: 12 }}><h3>Revisa antes de guardar</h3><p><strong>{pending.project.name}</strong> · versión {pending.revision}<br/>{pending.project.plot.width} × {pending.project.plot.depth} m · {pending.project.rooms.length} espacios · {pending.project.levels.length} niveles<br/>{dateLabel(pending.updatedAt)}</p>
        {slotOccupied ? <p>Ya tienes otro proyecto local. Exporta y elimina el anterior para liberar el espacio del plan Gratis. Esta descarga todavía no ha cambiado nada.</p> : existing ? <><p>Esta acción sustituirá el contenido actual de tu copia local. Exporta primero los cambios que quieras conservar.</p><label style={{ flexDirection: 'row', alignItems: 'center' }}><input type="checkbox" style={{ width: 18, minWidth: 18 }} checked={replace} onChange={event => setReplace(event.target.checked)} disabled={busy}/>Confirmo que quiero sustituir mi copia local.</label></> : <p>Se guardará esta versión en el dispositivo para abrirla y editarla.</p>}
        <div className="inline-actions"><button className="button small" disabled={busy || slotOccupied || (existing && !replace)} onClick={() => void run(async () => { await createCloudSync(accountId,undefined,projectLimit).importSnapshot(pending, projects, replace, onImport); setPending(null); inform('Versión de la nube guardada en este dispositivo.'); })}>Guardar esta versión</button><button className="secondary small" disabled={busy} onClick={() => setPending(null)}>Cancelar</button></div>
      </section>}
    </>}
  </div>;
}
