import {useEffect,useRef,useState} from 'react';

/** Activate a waiting release only after the open editor has been persisted. */
export default function UpdateNotice({beforeUpdate}:{beforeUpdate:()=>Promise<void>}){
 const [waiting,setWaiting]=useState<ServiceWorker|null>(null);
 const [busy,setBusy]=useState(false),[error,setError]=useState('');
 const requested=useRef(false),saving=useRef(false),prepare=useRef(beforeUpdate);
 prepare.current=beforeUpdate;
 useEffect(()=>{
  if(!('serviceWorker' in navigator))return;
  let disposed=false,registration:ServiceWorkerRegistration|undefined;
  const watched=new Set<ServiceWorker>();
  const inspect=()=>{if(!disposed)setWaiting(navigator.serviceWorker.controller&&registration?.waiting?.state==='installed'?registration.waiting:null);};
  const watch=()=>{
   const worker=registration?.installing;
   if(worker&&!watched.has(worker)){watched.add(worker);worker.addEventListener('statechange',inspect);}
   inspect();
  };
  const changed=()=>{if(requested.current)window.location.reload();else inspect();};
  navigator.serviceWorker.addEventListener('controllerchange',changed);
  void navigator.serviceWorker.ready.then(value=>{
   if(disposed)return;
   registration=value;registration.addEventListener('updatefound',watch);watch();
  }).catch(()=>{});
  return()=>{disposed=true;registration?.removeEventListener('updatefound',watch);watched.forEach(worker=>worker.removeEventListener('statechange',inspect));navigator.serviceWorker.removeEventListener('controllerchange',changed);};
 },[]);
 async function update(){
  if(!waiting||saving.current)return;
  saving.current=true;setBusy(true);setError('');
  try{
   await prepare.current();
   if(waiting.state!=='installed')throw Error('La actualización cambió. Vuelve a intentarlo.');
   requested.current=true;
   waiting.postMessage({type:'SKIP_WAITING'});
  }catch(cause){requested.current=false;saving.current=false;setBusy(false);setError('No se actualizó TRAZA. '+(cause instanceof Error?cause.message:String(cause)));}
 }
 if(!waiting)return null;
 return <aside className="update-notice" aria-label="Actualización de TRAZA"><div><strong>Hay una nueva versión</strong><p>Guarda tu trabajo y continúa con TRAZA actualizado.</p></div><button className="button compact" disabled={busy} onClick={()=>void update()}>{busy?'Guardando y actualizando…':'Actualizar TRAZA'}</button>{error&&<p role="alert">{error}</p>}</aside>;
}
