import {useEffect,useRef,useState} from 'react';
import {cloudConfigured,getCloudClient,getSession} from './services';
import {getSetting} from './storage';
import {createCloudSync} from './cloudSync';
import type {Project} from './engine';
export const autosaveKey=(accountId:string)=>`cloud-autosave:${accountId}`;
export default function CloudAutosave({project}:{project:Project|null}){
 const [account,setAccount]=useState(''),[enabled,setEnabled]=useState(false),[status,setStatus]=useState(''),[stopped,setStopped]=useState(false);
 const queue=useRef(Promise.resolve()),last=useRef('');
 useEffect(()=>{if(!cloudConfigured)return;let alive=true,unsubscribe:(()=>void)|undefined;
  const update=async()=>{try{const session=await getSession();const id=session?.user.id??'';const preference=id?await getSetting(autosaveKey(id),false):false;if(alive){setAccount(id);setEnabled(preference);setStopped(false);setStatus('');}}catch{if(alive)setStatus('No se pudo comprobar la sesión de nube.');}};
  void getCloudClient().then(client=>{if(!alive)return;const {data}=client.auth.onAuthStateChange(()=>{setTimeout(()=>void update(),0);});unsubscribe=()=>data.subscription.unsubscribe();void update();});
  window.addEventListener('traza-sync-preferences',update);window.addEventListener('online',update);
  return()=>{alive=false;unsubscribe?.();window.removeEventListener('traza-sync-preferences',update);window.removeEventListener('online',update);};
 },[]);
 useEffect(()=>{if(!project||!enabled||!account||stopped)return;let cancelled=false;const key=account+':'+project.id+':'+project.updatedAt;if(last.current===key)return;
  const timer=setTimeout(()=>{queue.current=queue.current.catch(()=>{}).then(async()=>{if(cancelled)return;if(!navigator.onLine){setStatus('Sin conexión · copia local disponible');return;}setStatus('Sincronizando copia en tu cuenta…');try{await createCloudSync(account).upload(project);last.current=key;if(!cancelled)setStatus('Copia en la nube guardada');}catch(error){if(!cancelled){setStopped(true);setStatus('Sincronización pausada: '+(error instanceof Error?error.message:String(error)));}}});},1600);
  return()=>{cancelled=true;clearTimeout(timer);};
 },[project,account,enabled,stopped]);
 if(!enabled||!status)return null;
 return <div className={'cloud-autosave '+(stopped?'error-text':'')} role="status">{status}</div>;
}
