import { useEffect, useState } from 'react';
import {freeAccess} from './access';
import { getServiceConnections, verifyServiceConnections, type ServiceConnectionsStatus, type ConnectionProvider } from './services';

const names:Record<ConnectionProvider,string>={supabase:'Supabase · cuenta y nube',openai:'OpenAI · interpretación',stripe:'Stripe · pruebas',higgsfield:'Higgsfield · imágenes y video opcionales'};
const states={not_configured:'Falta configurar',not_checked:'Sin comprobar',verified:'Conexión comprobada',partial:'Comprobación parcial',failed:'Requiere atención'};
const checks:Record<string,string>={auth_health:'Servicio de acceso',database_metadata:'Tablas y funciones expuestas',private_sketch_bucket:'Almacenamiento privado',image_model_access:'Acceso al modelo de imagen',model_access:'Acceso al modelo',test_credentials:'Credencial de pruebas'};
const errors:Record<string,string>={unreachable:'No hubo respuesta; revisa la red y la URL.',credentials_rejected:'La credencial fue rechazada o no tiene permiso.',not_found:'El recurso no está disponible.',provider_error:'El proveedor devolvió un error.',unexpected_response:'La respuesta no coincide con el servicio esperado.',unsafe_storage:'El bucket sketches falta o no es privado.'};

export default function ServiceConnections({onNotice}:{onNotice?:(message:string)=>void}) {
  const [status,setStatus]=useState<ServiceConnectionsStatus|null>(null);
  const [error,setError]=useState('');const [busy,setBusy]=useState(false);
  useEffect(()=>{let active=true;getServiceConnections().then(value=>{if(active)setStatus(value);}).catch(reason=>{if(active)setError(reason instanceof Error?reason.message:'No se pudo consultar el servidor.');});return()=>{active=false;};},[]);
  const verify=async(provider:ConnectionProvider|'all')=>{
    setBusy(true);setError('');
    try{setStatus(await verifyServiceConnections(provider));onNotice?.('Comprobaciones de conexión terminadas; no se generó contenido ni se hicieron cobros.');}
    catch(reason){setError(reason instanceof Error?reason.message:'No se pudo comprobar la conexión.');}finally{setBusy(false);}
  };
  return <section className="form-card" aria-label="Conexiones externas">
    <h2>Conexiones</h2>
    <p>Consulta el acceso a tus servicios mediante lecturas. Comprobar una clave no activa generación ni pagos.</p>
    <p>Las credenciales se guardan en el archivo <code>.env</code> del servidor o en su gestor de secretos. No las pegues en el chat ni en este formulario. Reinicia el servidor después de configurarlas.</p>
    {error&&<p className="error" role="alert">{error} La edición local sigue disponible.</p>}
    <button type="button" className="button secondary" disabled={busy} onClick={()=>void verify('all')}>{busy?'Comprobando…':'Comprobar conexiones sin generar contenido'}</button>
    {status?.providers.filter(provider=>!freeAccess||provider.provider!=='stripe').map(provider=><article className="form-card" key={provider.provider}>
      <div className="settings-row"><strong>{names[provider.provider]}</strong><span>{states[provider.state]}</span></div>
      {provider.checkedAt&&<p>Última comprobación: {new Date(provider.checkedAt).toLocaleString('es-MX')}{provider.stale?' · caducó, vuelve a comprobarla':''}.</p>}
      {provider.missingVariables.length>0&&<p>Falta configurar: {provider.missingVariables.map((name,index)=><span key={name}>{index>0?', ':''}<code>{name}</code></span>)}.</p>}
      {provider.checks.length>0&&<ul>{provider.checks.map(check=><li key={check.id}>{checks[check.id]||check.id}: {check.state==='verified'?'comprobado':errors[check.code||'']||'no comprobado'}</li>)}</ul>}
      {provider.migrations.length>0&&<ul>{provider.migrations.map(migration=><li key={migration.id}><code>{migration.id}</code>: {migration.state==='present'?'objetos encontrados':migration.state==='missing'?`faltan objetos o permisos (${migration.missingObjects.join(', ')})`:'sin verificar'}</li>)}</ul>}
      {provider.notes.map(note=><p key={note}>{note}</p>)}
      <button type="button" className="button secondary" disabled={busy} onClick={()=>void verify(provider.provider)}>Comprobar {provider.provider==='stripe'?'Stripe TEST':provider.provider}</button>
    </article>)}
    <p>En producción solo una cuenta administradora puede consultar y ejecutar estas comprobaciones. No prueban generación, entregas de webhook ni aislamiento RLS real.</p>
  </section>;
}
