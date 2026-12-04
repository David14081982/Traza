import {useEffect,useState} from 'react';
import {getCommercialAccount,getServiceStatus,getSession,type CommercialAccount} from './services';
import AdminUsers from './AdminUsers';

export default function FreeAccessPanel({admin=false}:{admin?:boolean}) {
 const [account,setAccount]=useState<CommercialAccount|null>(null),[message,setMessage]=useState(''),[busy,setBusy]=useState(false);
 useEffect(()=>{
  let active=true;
  const refresh=async()=>{setBusy(true);setAccount(null);setMessage('');try{
   const status=await getServiceStatus();
   if(!status.freeAccess)throw new Error('No se pudo confirmar el acceso gratuito en el servidor. Tus proyectos locales siguen disponibles.');
   if(!await getSession()){if(active)setMessage('Inicia sesión para consultar tus operaciones de IA y guardar proyectos privados en la nube.');return;}
   const result=await getCommercialAccount();if(active)setAccount(result);
  }catch(error){if(active)setMessage(error instanceof Error?error.message:'No se pudo consultar el servicio.');}finally{if(active)setBusy(false);}};
  void refresh();window.addEventListener('traza-auth-change',refresh);
  return()=>{active=false;window.removeEventListener('traza-auth-change',refresh);};
 },[]);
 return <section className="form-card"><span className="eyebrow">ACCESO GRATUITO</span><h2>{admin?'Administración de cuentas':'Diseña sin suscripción'}</h2>
  <p>Crear, editar, visualizar y exportar proyectos es gratuito. El guardado local funciona sin cuenta; la nube mantiene tus proyectos privados.</p>
  <p className="muted">La IA estará disponible cuando el servicio esté habilitado y tenga presupuesto. No necesitas comprar créditos ni contratar un plan.</p>
  {busy&&<p role="status">Consultando…</p>}{message&&<p role="status">{message}</p>}
  {admin?<AdminUsers/>:account&&<><h3>Operaciones de IA</h3>{account.operations.length?account.operations.map(op=><div className="settings-row" key={op.id}><div><strong>{op.kind==='sketch'?'Reconocimiento de plano':op.kind==='render'?'Visualización con IA':'Interpretación'}</strong><span>{new Date(op.created_at).toLocaleString('es-MX')}</span></div><span>{op.status==='captured'?'Completada':op.status==='held'?'En proceso':'Liberada'}</span></div>):<p className="muted">Todavía no hay operaciones registradas.</p>}</>}
 </section>;
}
