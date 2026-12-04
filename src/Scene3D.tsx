import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { type Project } from './engine'
import {buildArchitecturalModel,disposeModel,createWalkability} from './model3d'

import {buildTour} from './tour'
import {loadStudioEnvironment} from './environment3d'

const ImageEnhancementPanel=lazy(()=>import('./ImageEnhancementPanel'))
interface Props { project: Project; selectedId?: string; onSelect?: (id: string) => void }

/** The editor keeps the level catalogue but filters objects before rendering. */
export function visibleLevelRange(project: Project) {
  const ids = [...new Set([...project.rooms, ...project.furniture, ...(project.siteFeatures ?? []),...(project.freeWalls??[])].map(item => item.level).concat((project.stairs??[]).flatMap(s=>[s.fromLevel,s.toLevel])))].sort((a, b) => a - b)
  const levels = ids.map(id => ({ id, elevation: project.levels.find(level => level.id === id)?.elevation ?? 0 }))
  const elevations = levels.map(level => level.elevation)
  return { lowest: elevations.length ? Math.min(...elevations) : 0, highest: elevations.length ? Math.max(...elevations) : 0, key: JSON.stringify(levels) }
}

/** Bounded search: every accepted location passes the same collision test as movement. */
export function findWalkStart(project: Project, selectedId?: string) {
  const rooms = [...project.rooms].sort((a, b) => Number(b.id === selectedId) - Number(a.id === selectedId))
  const walkable=createWalkability(project)
  let checked = 0
  for (const room of rooms) {
    const elevation = project.levels.find(level => level.id === room.level)?.elevation ?? 0
    const eye = elevation + Math.min(1.6, room.height * .7)
    const candidates = [{ x: room.x + room.width / 2, z: room.y + room.depth / 2 }]
    const margin = .22
    if (room.width > margin * 2 && room.depth > margin * 2) {
      const columns = Math.min(12, Math.max(2, Math.ceil(room.width / .5))), rows = Math.min(12, Math.max(2, Math.ceil(room.depth / .5)))
      for (let row = 0; row < rows; row++) for (let col = 0; col < columns; col++) candidates.push({ x: room.x + margin + (room.width - 2 * margin) * col / (columns - 1), z: room.y + margin + (room.depth - 2 * margin) * row / (rows - 1) })
    }
    for (const candidate of candidates) {
      if (++checked > 1024) return undefined
      if (walkable(candidate.x, candidate.z, eye)) return { ...candidate, eye, roomId: room.id }
    }
  }
  return undefined
}

export default function Scene3D({ project, selectedId, onSelect }: Props) {
  const host = useRef<HTMLDivElement>(null)
  const sceneRef = useRef<THREE.Scene | null>(null)
  const dirty = useRef(true)
  const selection = useRef(selectedId)
  const select = useRef(onSelect)
  const view = useRef<{ projectId: string; levelsKey: string; position: THREE.Vector3; target: THREE.Vector3 } | null>(null)
  const [tourNote,setTourNote]=useState('')
  const [enhanceImage,setEnhanceImage]=useState('')
  const [recording,setRecording]=useState(false)
  const [preparingVideo,setPreparingVideo]=useState(false)
  const [captureNote,setCaptureNote]=useState('')
  const captureAction=useRef<(kind:'image'|'video'|'enhance')=>void>(()=>{})
  const [error, setError] = useState('')
  const [walkUnavailable, setWalkUnavailable] = useState(false)
  const [roofs, setRoofs] = useState(false)
  const [quality,setQuality]=useState<'eco'|'detail'>(()=>window.innerWidth<700?'eco':'detail')
  const [section,setSection]=useState(false)
  const [viewMode,setViewMode]=useState<'orbit'|'aerial'|'front'|'walk'|'tour'>('orbit')
  const walkAction=useRef<(action:string)=>void>(()=>{})
  select.current = onSelect
  selection.current = selectedId

  useEffect(() => {
    dirty.current = true
    sceneRef.current?.traverse(object => {
      if (object instanceof THREE.Mesh && object.material instanceof THREE.MeshStandardMaterial && object.userData.selectable) object.material.emissive.set(object.userData.id === selectedId ? '#615438' : '#000000')
    })
  }, [selectedId])

  useEffect(() => {
    const element = host.current
    if (!element) return
    setError('')
    setWalkUnavailable(false)
    setTourNote('')
    let renderer: THREE.WebGLRenderer | undefined
    let controls: OrbitControls | undefined
    let observer: ResizeObserver | undefined
    let frame = 0
    let destroyed = false
    let disposeEnvironment:(()=>void)|undefined
    let recorder:MediaRecorder|undefined,recordingTimer:ReturnType<typeof setTimeout>|undefined,startupTimer:ReturnType<typeof setTimeout>|undefined;let stream:MediaStream|undefined,recordingCanvas:HTMLCanvasElement|undefined,recordingContext:CanvasRenderingContext2D|null=null;
    const download=(blob:Blob,ext:string)=>{const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=`traza-${project.id}.${ext}`;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)}
    const scene = new THREE.Scene()
    scene.background = new THREE.Color('#eeeae2')
    sceneRef.current = scene
    const camera = new THREE.PerspectiveCamera(42, 1, .05, 5000)
    const span = Math.max(project.plot.width, project.plot.depth, 4)
    const { highest, lowest, key: levelsKey } = visibleLevelRange(project)
    const dispose = () => {
      destroyed = true
      cancelAnimationFrame(frame)
      captureAction.current=()=>{};if(recordingTimer)clearTimeout(recordingTimer);if(startupTimer)clearTimeout(startupTimer);setPreparingVideo(false);if(recorder?.state==='recording')recorder.stop();stream?.getTracks().forEach(t=>t.stop());setRecording(false)
      observer?.disconnect()
      if (controls && viewMode === 'orbit') view.current = { projectId: project.id, levelsKey, position: camera.position.clone(), target: controls.target.clone() }
      walkAction.current = () => {}
      controls?.dispose()
      disposeEnvironment?.()
      disposeModel(scene)
      renderer?.dispose()
      renderer?.forceContextLoss()
      if (renderer?.domElement.parentNode === element) element.removeChild(renderer.domElement)
      if (sceneRef.current === scene) sceneRef.current = null
    }
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false, powerPreference: 'low-power' })
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, quality==='detail'?(window.innerWidth<700?1.5:2):1.25))
      renderer.outputColorSpace = THREE.SRGBColorSpace
      renderer.toneMapping=THREE.ACESFilmicToneMapping
      renderer.toneMappingExposure=1.15
      renderer.shadowMap.enabled=quality==='detail'
      renderer.shadowMap.type=THREE.PCFSoftShadowMap
      renderer.shadowMap.autoUpdate=false
      renderer.shadowMap.needsUpdate=true
      renderer.clippingPlanes=section?[new THREE.Plane(new THREE.Vector3(0,-1,0),highest+1.2)]:[]
      renderer.domElement.setAttribute('aria-label', 'Modelo arquitectónico 3D. Arrastra para girar; usa dos dedos o la rueda para acercar.')
      renderer.domElement.style.width = '100%'
      renderer.domElement.style.height = '100%'
      renderer.domElement.style.display = 'block'
      renderer.domElement.style.touchAction = 'none'
      element.appendChild(renderer.domElement)
      controls = new OrbitControls(camera, renderer.domElement)
      controls.enableDamping = true
      controls.dampingFactor = .09
      controls.maxPolarAngle = Math.PI / 2 - .025
      controls.minDistance = .7
      controls.maxDistance = span * 5
      controls.target.set(project.plot.width / 2, (lowest + highest) / 2, project.plot.depth / 2)
      camera.position.set(project.plot.width / 2 + span * .85, span * .95 + highest, project.plot.depth / 2 + span * 1.1)
      if (viewMode==='orbit'&&view.current?.projectId === project.id && view.current.levelsKey === levelsKey) { camera.position.copy(view.current.position); controls.target.copy(view.current.target) }
      if(viewMode==='aerial')camera.position.set(project.plot.width/2,span*1.7+highest,project.plot.depth/2+.01)
      if(viewMode==='front'){camera.position.set(project.plot.width/2,highest+2.5,project.plot.depth+span);controls.target.set(project.plot.width/2,highest+1.4,project.plot.depth/2)}
      let walkReady = false
      const walkable=createWalkability(project)
      let route:ReturnType<typeof buildTour>|undefined,tourIndex=0,tourProgress=0,lastTime=0,lastRendered=0,tourFinished=false
      if(viewMode==='tour'){const activeLevel=project.rooms.find(r=>r.id===selection.current)?.level??project.rooms[0]?.level??0;route=buildTour(project,activeLevel);setTourNote(route.note);if(route.points.length){const p=route.points[0],next=route.points[1]??{...p,z:p.z-1};camera.position.set(p.x,p.eye,p.z);controls.target.set(next.x,next.eye,next.z);controls.enabled=false;walkReady=true;}else setWalkUnavailable(true);}
      if (viewMode === 'walk') {
        const start = findWalkStart(project, selection.current)
        if (start) {
          camera.position.set(start.x, start.eye, start.z)
          controls.target.copy(camera.position).add(new THREE.Vector3(0, 0, -1))
          controls.enabled = false
          walkReady = true
        } else setWalkUnavailable(true)
      }
      if (walkReady) camera.lookAt(controls.target)
      else controls.update()
      const ambient=new THREE.HemisphereLight('#fffdf2', '#6c706d', 2.2)
      scene.add(ambient)
      renderer.domElement.dataset.environment='local'
      if(quality==='detail')disposeEnvironment=loadStudioEnvironment(renderer,scene,()=>{if(destroyed||!renderer)return;ambient.intensity=.6;sun.intensity=1.8;renderer.toneMappingExposure=.95;renderer.domElement.dataset.environment='hdri';dirty.current=true;})
      const sun = new THREE.DirectionalLight('#ffffff', 2.7)
      sun.target.position.set(project.plot.width/2,(lowest+highest)/2,project.plot.depth/2)
      sun.position.copy(sun.target.position).add(new THREE.Vector3(span*.6,span*1.8,span*.5))
      sun.castShadow=quality==='detail';sun.shadow.mapSize.set(window.innerWidth<700?1024:2048,window.innerWidth<700?1024:2048);sun.shadow.camera.left=-span;sun.shadow.camera.right=span;sun.shadow.camera.top=span;sun.shadow.camera.bottom=-span;sun.shadow.camera.far=span*6+highest;sun.shadow.bias=-.0005;sun.shadow.normalBias=.02
      scene.add(sun)
      scene.add(sun.target)
      scene.add(buildArchitecturalModel(project,{roofs,textures:quality==='detail'}))
      const grid=new THREE.GridHelper(span,Math.min(100,Math.max(4,Math.ceil(span))),'#aeb6a5','#c9cebd');grid.position.set(project.plot.width/2,-.03,project.plot.depth/2);scene.add(grid)
      walkAction.current=(action)=>{if(viewMode!=='walk'||!walkReady)return;const direction=new THREE.Vector3();camera.getWorldDirection(direction);direction.y=0;direction.normalize();if(action==='left'||action==='right'){direction.applyAxisAngle(new THREE.Vector3(0,1,0),action==='left'?.18:-.18);camera.lookAt(camera.position.clone().add(direction));}else{const step=direction.clone().multiplyScalar(action==='back'?-.18:.18);const next=camera.position.clone().add(step);if(walkable(next.x,next.z,next.y)){camera.position.copy(next);camera.lookAt(next.clone().add(direction.normalize()));}}dirty.current=true;}
      const resize = () => {
        dirty.current = true
        if (!renderer || destroyed) return
        const width = Math.max(1, element.clientWidth), height = Math.max(1, element.clientHeight)
        renderer.setSize(width, height, false)
        camera.aspect = width / height
        camera.updateProjectionMatrix()
      }
      observer = new ResizeObserver(resize)
      observer.observe(element)
      resize()
      captureAction.current=(kind)=>{if(!renderer)return;if(kind==='enhance'){renderer.render(scene,camera);setEnhanceImage(renderer.domElement.toDataURL('image/png'));return;}if(kind==='image'){renderer.render(scene,camera);renderer.domElement.toBlob(blob=>{if(blob){download(blob,'png');setCaptureNote('Imagen PNG del modelo actual exportada.');}else setCaptureNote('No se pudo capturar la imagen.');},'image/png');return;}
       if(recorder?.state==='recording'){setPreparingVideo(true);setRecording(false);setCaptureNote('Finalizando video…');recorder.stop();return;}
       if(typeof MediaRecorder==='undefined'||!renderer.domElement.captureStream){setCaptureNote('Este navegador no permite exportar video del visor. Puedes exportar una imagen PNG.');return;}
       try{
        const mime=['video/webm;codecs=vp8','video/webm;codecs=vp9','video/mp4'].find(type=>MediaRecorder.isTypeSupported(type));
        if(!mime)throw new Error('Formato de video no disponible.');
        recordingCanvas=document.createElement('canvas');
        const ratio=Math.min(1,1280/renderer.domElement.width,1280/renderer.domElement.height);
        recordingCanvas.width=Math.max(2,Math.floor(renderer.domElement.width*ratio/2)*2);
        recordingCanvas.height=Math.max(2,Math.floor(renderer.domElement.height*ratio/2)*2);
        recordingContext=recordingCanvas.getContext('2d',{alpha:false});
        if(!recordingContext)throw new Error('No se pudo preparar la captura de video.');
        stream=recordingCanvas.captureStream(0);
        const activeRecorder=new MediaRecorder(stream,{mimeType:mime,videoBitsPerSecond:window.innerWidth<700?2500000:5000000});
        recorder=activeRecorder;
        const chunks:BlobPart[]=[];let bytes=0,began=false,failure='';
        // state=recording is synchronous, but the first encoder can initialize slowly.
        // Keep the control in preparation until encoded data arrives, not just start().
        activeRecorder.ondataavailable=e=>{
         if(e.data.size){chunks.push(e.data);bytes+=e.data.size;}
         if(!began&&bytes>1024&&!failure&&!destroyed&&activeRecorder.state==='recording'){
          began=true;if(startupTimer)clearTimeout(startupTimer);setPreparingVideo(false);setRecording(true);setCaptureNote('Grabando el visor, hasta 90 segundos.');
          recordingTimer=setTimeout(()=>{if(activeRecorder.state==='recording')activeRecorder.stop()},90000);
         }
        };
        activeRecorder.onstop=()=>{
         if(recordingTimer)clearTimeout(recordingTimer);if(startupTimer)clearTimeout(startupTimer);
         stream?.getTracks().forEach(t=>t.stop());recordingCanvas=undefined;recordingContext=null;
         if(destroyed)return;
         setPreparingVideo(false);setRecording(false);
         if(failure)setCaptureNote(failure);
         else if(bytes>1024){download(new Blob(chunks,{type:mime}),mime.includes('mp4')?'mp4':'webm');setCaptureNote('Video del modelo exportado.');}
         else setCaptureNote('No se recibieron fotogramas. Prueba de nuevo en modo Ligera.');
        };
        activeRecorder.onerror=event=>{
         const cause=(event as Event&{error?:DOMException}).error;
         failure='No se pudo grabar el visor.'+(cause?.message?' '+cause.message:'');
         if(startupTimer)clearTimeout(startupTimer);setCaptureNote(failure);setPreparingVideo(false);setRecording(false);
         if(activeRecorder.state!=='inactive')activeRecorder.stop();
        };
        if(viewMode==='tour'&&route?.points.length){tourIndex=0;tourProgress=0;tourFinished=false;const p=route.points[0];camera.position.set(p.x,p.eye,p.z);}
        setPreparingVideo(true);setRecording(false);setCaptureNote('Preparando el codificador de video…');
        activeRecorder.start(250);
        renderer.render(scene,camera);recordingContext.drawImage(renderer.domElement,0,0,recordingCanvas.width,recordingCanvas.height);
        (stream.getVideoTracks()[0] as CanvasCaptureMediaStreamTrack).requestFrame();
        startupTimer=setTimeout(()=>{if(!began&&activeRecorder.state==='recording'){failure='El navegador no entregó fotogramas a tiempo. Prueba de nuevo en modo Ligera.';activeRecorder.stop();}},15000);
       }catch(e){setCaptureNote(String(e));setPreparingVideo(false);setRecording(false);stream?.getTracks().forEach(t=>t.stop());}

      };
      const raycaster = new THREE.Raycaster()
      let start: { x: number; y: number } | undefined
      const down = (event: PointerEvent) => { start = { x: event.clientX, y: event.clientY } }
      const up = (event: PointerEvent) => {
        if (!start || Math.hypot(start.x - event.clientX, start.y - event.clientY) > 5) return
        const rect = renderer!.domElement.getBoundingClientRect()
        raycaster.setFromCamera(new THREE.Vector2((event.clientX - rect.left) / rect.width * 2 - 1, -(event.clientY - rect.top) / rect.height * 2 + 1), camera)
        const hit = raycaster.intersectObjects(scene.children,true).find(hit => hit.object.userData.selectable)
        if (hit) select.current?.(String(hit.object.userData.id))
        start = undefined
      }
      const key=(event:KeyboardEvent)=>{if((event.target as HTMLElement)?.matches('input,textarea,select'))return;const action=({ArrowUp:'forward',w:'forward',ArrowDown:'back',s:'back',ArrowLeft:'left',a:'left',ArrowRight:'right',d:'right'}as Record<string,string>)[event.key];if(action&&viewMode==='walk'&&walkReady){event.preventDefault();walkAction.current(action);}}
      window.addEventListener('keydown',key)
      const lost = (event: Event) => { event.preventDefault(); if (!destroyed) setError('Se perdió el contexto gráfico. Vuelve a 2D y abre 3D para reintentar.') }
      renderer.domElement.addEventListener('pointerdown', down)
      renderer.domElement.addEventListener('pointerup', up)
      renderer.domElement.addEventListener('webglcontextlost', lost)
      const animate = (now=performance.now()) => {
       if(destroyed)return;const dt=Math.max(0,Math.min(.05,lastTime?(now-lastTime)/1000:0));lastTime=now;
       if(!document.hidden){
        if(viewMode==='tour'&&route&&route.points.length>1&&!tourFinished){
         const a=route.points[tourIndex],b=route.points[tourIndex+1];const length=Math.hypot(b.x-a.x,b.z-a.z);tourProgress+=dt*.8;const t=length?Math.min(1,tourProgress/length):1;
         const x=a.x+(b.x-a.x)*t,z=a.z+(b.z-a.z)*t;if(walkable(x,z,a.eye)){camera.position.set(x,a.eye,z);const target=new THREE.Vector3(b.x-a.x,0,b.z-a.z).normalize();const desired=new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().lookAt(new THREE.Vector3(),target,new THREE.Vector3(0,1,0)));camera.quaternion.slerp(desired,Math.min(1,dt*6));dirty.current=true;}else{tourFinished=true;setTourNote('Recorrido detenido ante un obstáculo. Revisa la geometría.');}
         if(t>=1){tourIndex++;tourProgress=0;if(tourIndex>=route.points.length-1){tourFinished=true;setTourNote(route.note+' Recorrido terminado.');if(recorder?.state==='recording')recorder.stop();}}
        }
        const changed=walkReady?false:controls!.update();if((changed||dirty.current||recorder?.state==='recording')&&now-lastRendered>=1000/(window.innerWidth<700?20:30)){renderer!.render(scene,camera);if(recorder?.state==='recording'&&recordingCanvas&&recordingContext){recordingContext.drawImage(renderer!.domElement,0,0,recordingCanvas.width,recordingCanvas.height);(stream?.getVideoTracks()[0] as CanvasCaptureMediaStreamTrack)?.requestFrame();}renderer!.domElement.dataset.drawCalls=String(renderer!.info.render.calls);renderer!.domElement.dataset.triangles=String(renderer!.info.render.triangles);dirty.current=false;lastRendered=now}
       }frame=requestAnimationFrame(animate)
      }
      animate()
      return () => {
        window.removeEventListener('keydown',key)
        renderer?.domElement.removeEventListener('pointerdown', down)
        renderer?.domElement.removeEventListener('pointerup', up)
        renderer?.domElement.removeEventListener('webglcontextlost', lost)
        dispose()
      }
    } catch (cause) {
      dispose()
      setError(`No se pudo iniciar la vista 3D. Tu proyecto sigue disponible en 2D. ${cause instanceof Error ? cause.message : ''}`)
    }
  }, [project, roofs,quality,section,viewMode])

  return <div data-testid="scene-3d" data-room-count={project.rooms.length} style={{ position: 'relative', width: '100%', height: '100%', minHeight: 280 }}>
    {enhanceImage&&<Suspense fallback={<div className="tour-notice">Cargando mejora de imagen…</div>}><ImageEnhancementPanel project={project} imageDataUrl={enhanceImage} onClose={()=>setEnhanceImage('')}/></Suspense>}
    <div ref={host} style={{ position: 'absolute', inset: 0 }} />
    {error ? <div role="alert" style={{ position: 'absolute', inset: 20, display: 'grid', placeContent: 'center', textAlign: 'center', background: '#f5f1e9', padding: 24, borderRadius: 16 }}>{error}</div> : <>

      <div className="scene-controls"><select aria-label="Vista de cámara" value={viewMode} onChange={e=>setViewMode(e.target.value as typeof viewMode)}><option value="orbit">Perspectiva</option><option value="aerial">Vista aérea</option><option value="front">Fachada</option><option value="walk">Recorrido interior</option><option value="tour">Recorrido automático</option></select><select aria-label="Calidad 3D" value={quality} onChange={e=>setQuality(e.target.value as typeof quality)}><option value="eco">Ligera</option><option value="detail">Render avanzado</option></select><button type="button" aria-pressed={roofs} onClick={()=>setRoofs(v=>!v)}>{roofs?'Ocultar cubiertas':'Mostrar cubiertas'}</button><button type="button" aria-pressed={section} onClick={()=>setSection(v=>!v)}>{section?'Quitar corte':'Corte a 1.20 m'}</button><button onClick={()=>captureAction.current('image')}>Exportar vista PNG</button><button onClick={()=>captureAction.current('enhance')}>Imagen con IA</button><button aria-pressed={recording} disabled={preparingVideo} onClick={()=>captureAction.current('video')}>{preparingVideo?'Preparando video…':recording?'Terminar video':'Grabar video'}</button></div>{(tourNote||captureNote)&&<div className="tour-notice" role="status">{tourNote}<br/>{captureNote}</div>}
      {viewMode==='walk'&&(walkUnavailable ? <div role="status" style={{ position: 'absolute', left: 12, right: 12, bottom: 12, padding: 12, borderRadius: 12, background: '#fffaf2', fontSize: 12 }}>No se encontró un inicio libre para el recorrido. Revisa muros y muebles, o selecciona otra vista de cámara.</div> : <div className="walk-controls" aria-label="Controles del recorrido"><button aria-label="Girar izquierda" onClick={()=>walkAction.current('left')}>↶</button><button aria-label="Avanzar" onClick={()=>walkAction.current('forward')}>↑</button><button aria-label="Retroceder" onClick={()=>walkAction.current('back')}>↓</button><button aria-label="Girar derecha" onClick={()=>walkAction.current('right')}>↷</button><span>Flechas / WASD · paso de 18 cm</span></div>)}
    </>}
  </div>
}
