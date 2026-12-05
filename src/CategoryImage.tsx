import {publicUrl} from './urls';
import {useEffect,useRef,useState} from 'react';

/** Catalog illustrations only: the project editor renders its own metric geometry. */
export default function CategoryImage({id,image,title}:{id:string;image:string;title:string}) {
 const container=useRef<HTMLDivElement>(null);
 const [requested,setRequested]=useState(false);
 const [active,setActive]=useState(false);
 const [ready,setReady]=useState(false);
 const [failed,setFailed]=useState(false);
 useEffect(()=>{
  const element=container.current;
  if(!element)return;
  const motion=window.matchMedia('(prefers-reduced-motion: reduce)');
  let visible=false;
  const update=()=>{
   const playing=visible&&!document.hidden&&!motion.matches;
   if(playing)setRequested(true);
   setActive(playing);
  };
  const observer=new IntersectionObserver(([entry])=>{visible=entry.isIntersecting;update();},{threshold:0});
  observer.observe(element);
  motion.addEventListener('change',update);
  document.addEventListener('visibilitychange',update);
  return()=>{observer.disconnect();motion.removeEventListener('change',update);document.removeEventListener('visibilitychange',update);};
 },[]);
 return <div ref={container} className="category-image">
  <img loading="lazy" decoding="async" src={publicUrl('assets/')+image} alt={`Maqueta de ${title.toLowerCase()}`}/>
  {requested&&!failed&&<img className="real-sweep" src={publicUrl(`assets/${id}-real.webp`)} decoding="async" alt="" aria-hidden="true" onLoad={()=>setReady(true)} onError={()=>setFailed(true)} style={{visibility:ready?'visible':'hidden',animationPlayState:active&&ready?'running':'paused'}}/>}
 </div>;
}
