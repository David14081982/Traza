import {publicUrl} from './urls';
import { useEffect, useRef, useState } from 'react';
import { Download, Share, X } from 'lucide-react';

interface InstallEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}
const snoozeKey = 'traza-install-dismissed-until';
const week = 7 * 24 * 60 * 60 * 1000;
const standalone = () => window.matchMedia('(display-mode: standalone)').matches
  || window.matchMedia('(display-mode: minimal-ui)').matches
  || Boolean((navigator as Navigator & { standalone?: boolean }).standalone);

export function useAppInstallation() {
  const [installed, setInstalled] = useState(standalone);
  const [available, setAvailable] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [snoozed, setSnoozed] = useState(() => {
    try { return Number(localStorage.getItem(snoozeKey)) > Date.now(); } catch { return false; }
  });
  const deferred = useRef<InstallEvent | null>(null);
  const locked = useRef(false);
  const ios = /iPad|iPhone|iPod/.test(navigator.userAgent)
    || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const android = /Android/i.test(navigator.userAgent);
  const secure = window.isSecureContext;

  function dismiss() {
    setSnoozed(true);
    try { localStorage.setItem(snoozeKey, String(Date.now() + week)); } catch { /* Works for this visit when storage is unavailable. */ }
  }
  useEffect(() => {
    const media = window.matchMedia('(display-mode: standalone)');
    const minimal = window.matchMedia('(display-mode: minimal-ui)');
    const completed = () => {
      deferred.current = null;
      setAvailable(false); setInstalled(true); setHelpOpen(false); setMessage('');
    };
    const displayChanged = () => { if (standalone()) completed(); };
    const offered = (event: Event) => {
      const candidate = event as InstallEvent;
      if (typeof candidate.prompt !== 'function' || !candidate.userChoice) return;
      event.preventDefault();
      if (standalone()) return;
      deferred.current = candidate; setAvailable(true); setMessage('');
    };
    window.addEventListener('beforeinstallprompt', offered);
    window.addEventListener('appinstalled', completed);
    media.addEventListener('change', displayChanged);
    minimal.addEventListener('change', displayChanged);
    return () => {
      window.removeEventListener('beforeinstallprompt', offered);
      window.removeEventListener('appinstalled', completed);
      media.removeEventListener('change', displayChanged);
      minimal.removeEventListener('change', displayChanged);
    };
  }, []);

  async function request() {
    if (installed || locked.current) return;
    const event = deferred.current;
    if (!event || !secure) { setMessage(''); setHelpOpen(true); return; }
    locked.current = true; setBusy(true); setMessage('');
    deferred.current = null; setAvailable(false);
    try {
      // Must run directly from the user's click, before any asynchronous work.
      await event.prompt();
      const choice = await event.userChoice;
      dismiss();
      // Only appinstalled / standalone confirms installation; accepting is not completion.
      if (choice.outcome === 'accepted') setHelpOpen(false);
    } catch {
      setMessage('El navegador no pudo abrir la instalación. Puedes usar su menú para agregar TRAZA.');
      setHelpOpen(true);
    } finally { locked.current = false; setBusy(false); }
  }
  return { installed, available, helpOpen, busy, message, ios, android, secure,
    canOffer: !installed && !snoozed && secure && (available || ios || android),
    request, dismiss, closeHelp: () => { setHelpOpen(false); dismiss(); } };
}
type Installation = ReturnType<typeof useAppInstallation>;

export default function InstallApp({ installation }: { installation: Installation }) {
  if (!installation.canOffer) return null;
  return <aside className="install-banner" aria-label="Instalar la app de TRAZA">
    <img src={publicUrl('icon-192.png')} width="52" height="52" alt=""/>
    <div className="install-copy"><strong>TRAZA, a un toque</strong><p>Agrega el ícono a tu pantalla de inicio y vuelve directo a tus proyectos.</p></div>
    <div className="install-actions"><button className="button compact" disabled={installation.busy} onClick={() => void installation.request()}><Download size={17}/>{installation.busy ? 'Abriendo…' : 'Instalar TRAZA'}</button><button className="text-button" disabled={installation.busy} onClick={installation.dismiss}>Ahora no</button></div>
  </aside>;
}

export function InstallHelp({ installation }: { installation: Installation }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const element = dialog.current;
    if (installation.helpOpen && !installation.installed) element?.showModal();
    else element?.close();
  }, [installation.helpOpen, installation.installed]);
  return <dialog ref={dialog} className="install-dialog" aria-labelledby="install-title" onCancel={installation.closeHelp}>
    <button className="icon-button install-close" aria-label="Cerrar instrucciones de instalación" onClick={installation.closeHelp}><X size={20}/></button>
    <img className="install-app-icon" src={publicUrl('icon-192.png')} width="64" height="64" alt="Ícono de TRAZA"/>
    <span className="eyebrow">TU ESPACIO, SIEMPRE A MANO</span>
    <h2 id="install-title">Instala TRAZA</h2>
    {!installation.secure ? <p>Para instalar la app, abre TRAZA desde una dirección HTTPS con conexión segura. La dirección actual permite usar el editor, pero no instalar la PWA.</p>
      : installation.ios ? <><p>Agrega TRAZA a Inicio desde Safari:</p><ol><li>Abre esta misma dirección en <strong>Safari</strong>.</li><li>Toca <Share size={16} aria-hidden="true"/> <strong>Compartir</strong> en el menú del navegador.</li><li>Elige <strong>Agregar a Inicio</strong> o <strong>Añadir a pantalla de inicio</strong>. Si aparece, activa <strong>Abrir como app web</strong>.</li><li>Confirma <strong>Agregar</strong>. Verás el ícono de TRAZA en tu pantalla.</li></ol></>
      : installation.android ? <><p>Agrega TRAZA desde el menú de tu navegador:</p><ol><li>Abre esta misma dirección en <strong>Chrome</strong>.</li><li>Toca el menú <strong>⋮</strong> y elige <strong>Instalar app</strong> o <strong>Agregar a pantalla principal</strong>.</li><li>Confirma la instalación para agregar el ícono de TRAZA.</li></ol><p className="muted">Si abriste el enlace dentro de otra app, usa primero “Abrir en el navegador”. Si la opción no aparece, vuelve a cargar TRAZA con conexión.</p></>
      : <><p>Abre el menú de Chrome o Edge y busca <strong>Instalar TRAZA</strong> o <strong>Instalar esta página como una aplicación</strong>. También puede aparecer un ícono de instalación en la barra de direcciones.</p><p className="muted">En Safari para Mac, usa Archivo → Agregar al Dock. Las opciones dependen del navegador.</p></>}
    {installation.message && <p role="alert" className="notice">{installation.message}</p>}
    <p className="install-footnote">Puedes seguir usando TRAZA sin instalarla.</p>
    <button className="button full" onClick={installation.closeHelp}>Entendido</button>
  </dialog>;
}
