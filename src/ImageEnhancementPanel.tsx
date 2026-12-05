import {useEffect,useRef,useState} from 'react'
import type {Project} from './engine'
import {enhanceProjectImage,getCommercialAccount,getServiceStatus,operationUuid,type ServiceStatus} from './services'
import {geometrySignature,validateEnhancedImage,type EnhancedImage} from './imageEnhancement'

export default function ImageEnhancementPanel({project,imageDataUrl,onClose}:{project:Project;imageDataUrl:string;onClose:()=>void}) {
 const [status,setStatus]=useState<ServiceStatus|null>(null),[balance,setBalance]=useState<number|null>(null)
 const [prompt,setPrompt]=useState('Luz natural suave, materiales realistas y acabado arquitectónico sobrio. Conserva todos los elementos y la cámara.')
 const [confirmed,setConfirmed]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(''),[result,setResult]=useState<EnhancedImage|null>(null),[changed,setChanged]=useState(false)
 const [captured]=useState(()=>({project:structuredClone(project),imageDataUrl}));const latest=useRef(project),alive=useRef(true)
 latest.current=project
 useEffect(()=>{alive.current=true;let active=true
  void getServiceStatus().then(async data=>{if(!active)return;setStatus(data);if(data.imageEnhancement?.enabled){try{const account=await getCommercialAccount();if(active)setBalance(account.balances.available)}catch(e){if(active)setError(e instanceof Error?e.message:'Inicia sesión para consultar tus créditos.')}}})
  return()=>{active=false;alive.current=false}
 },[])
 useEffect(()=>{let active=true;void Promise.all([geometrySignature(captured.project),geometrySignature(project)]).then(([a,b])=>{if(active)setChanged(a!==b||imageDataUrl!==captured.imageDataUrl)}).catch(()=>{if(active)setChanged(true)});return()=>{active=false}},[project,imageDataUrl])
 const capability=status?.imageEnhancement;const creditCost=capability?.credits??15
 async function generate() {
  if(!capability?.enabled||!confirmed||balance===null||balance<creditCost||changed||busy)return
  setBusy(true);setError('');setResult(null)
  try {
   const signature=await geometrySignature(captured.project)
   if(signature!==await geometrySignature(latest.current))throw new Error('El proyecto cambió. Cierra y captura nuevamente la vista 3D.')
   const response=await enhanceProjectImage({imageDataUrl:captured.imageDataUrl,sourceSignature:signature,prompt,operationId:operationUuid(),confirmCost:true})
   if(signature!==await geometrySignature(latest.current))throw new Error('La imagen pertenece a una versión anterior. El proyecto actual permanece intacto.')
   const image=validateEnhancedImage(response,signature)
   if(alive.current){setResult(image);setBalance(current=>current===null?null:Math.max(0,current-creditCost));setConfirmed(false)}
  }catch(e){if(alive.current)setError(e instanceof Error?e.message:'No se completó la imagen. El proyecto sigue intacto.')}
  finally{if(alive.current){setBusy(false);void getCommercialAccount().then(account=>{if(alive.current)setBalance(account.balances.available)}).catch(()=>{})}}
 }
 return <div className="modal-overlay"><section role="dialog" aria-modal="true" aria-labelledby="image-enhancement-title" className="form-card" style={{width:'min(960px,94vw)',maxHeight:'92vh',overflow:'auto'}}>
  <div className="settings-row"><h2 id="image-enhancement-title">Mejorar imagen 3D</h2><button type="button" className="secondary" onClick={onClose} disabled={busy}>Cerrar</button></div>
  <p>{status?.freeAccess?'Visualización con IA · acceso gratuito.':'Render avanzado · 15 créditos.'} El resultado es una imagen ilustrativa independiente. Compara muros, aberturas y proporciones con la captura original antes de compartirla.</p>
  <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(min(260px,100%),1fr))',gap:16}}><figure style={{margin:0}}><figcaption>Captura original del modelo</figcaption><img src={captured.imageDataUrl} alt="Vista 3D original del proyecto" style={{width:'100%',borderRadius:12}}/></figure>{result&&!changed&&<figure style={{margin:0}}><figcaption>Imagen generada · geometría visual sin verificar</figcaption><img src={result.imageDataUrl} alt="Imagen ilustrativa generada" style={{width:'100%',borderRadius:12}}/><a className="secondary" href={result.imageDataUrl} download="traza-render-ilustrativo.png">Descargar PNG ilustrativo</a></figure>}</div>
  {!status?<p>Consultando disponibilidad…</p>:!capability?.enabled?<p role="status">La mejora de imagen está desactivada. Requiere conexión OpenAI, sesión Supabase, presupuesto y autorización de gasto configurados por el administrador. La vista 3D local sigue disponible.</p>:<>
   <p>{status.freeAccess?'Disponible sin comprar créditos, sujeto al presupuesto del servicio.':'Los créditos pertenecen al entorno TEST. La generación habilitada puede generar un gasto real en la cuenta OpenAI del servicio.'}</p>
   <label>Materiales e iluminación<textarea value={prompt} onChange={e=>{setPrompt(e.target.value);setConfirmed(false)}} maxLength={2000} rows={3} disabled={busy}/></label>
   {!status.freeAccess&&<p>Saldo: {balance===null?'pendiente':balance} créditos · Después: {balance===null?'pendiente':Math.max(0,balance-creditCost)}.</p>}
   <label className="settings-row"><input type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)} disabled={busy||balance===null||balance<creditCost}/>{status.freeAccess?'Confirmo enviar esta captura a OpenAI para generar una visualización interpretativa.':'Confirmo enviar esta captura a OpenAI y consumir 15 créditos al completar la imagen.'}</label>
   <button type="button" onClick={()=>void generate()} disabled={busy||!confirmed||balance===null||balance<creditCost||changed||prompt.trim().length<3}>{busy?'Generando imagen…':status.freeAccess?'Generar visualización':'Generar imagen · 15 créditos'}</button>
  </>}
  {changed&&<p role="alert">El proyecto o la captura cambió. Cierra este panel y toma una nueva captura.</p>}
  {error&&<p role="alert">{error}</p>}
  <p className="muted">La firma vincula el resultado a la versión original; no certifica que la IA conserve todos los detalles visuales. La geometría editable del proyecto permanece intacta.</p>
 </section></div>
}
