import {useState} from 'react';
import {Download} from 'lucide-react';
import type {Project} from './engine';
import {downloadExport,exportFilename,projectDXF,projectPDF,projectPNG,projectSVG,surfaceCSV,surfaceSchedule,validationReport} from './exports';

export default function ExportPanel({project,onError}:{project:Project;onError?:(message:string)=>void}){
 const [level,setLevel]=useState(project.levels[0]?.id??0),[busy,setBusy]=useState(''),[notice,setNotice]=useState(''),[error,setError]=useState('');
 const currentLevel=project.levels.some(l=>l.id===level)?level:project.levels[0]?.id??0;
 const base=exportFilename(project),schedule=surfaceSchedule(project);
 async function run(label:string,action:()=>Promise<void>|void){if(busy)return;setBusy(label);setError('');setNotice('');try{await action();setNotice('Archivo preparado con el estado actual del proyecto.');}catch(cause){const message=cause instanceof Error?cause.message:String(cause);setError(message);onError?.(message);}finally{setBusy('');}}
 const button=(label:string,action:()=>Promise<void>|void,primary=false)=><button className={(primary?'button':'secondary')+' full'} disabled={Boolean(busy)} onClick={()=>void run(label,action)} style={{justifyContent:'center',minHeight:44}}>{primary&&<Download size={18}/>} {busy===label?'Preparando archivo…':label}</button>;
 return <div className="inspector-body" style={{display:'grid',gap:13}}><h2>Exportar tu proyecto</h2><p className="muted">Archivos del modelo actual, incluidos los elementos que requieren corrección. Revisa el reporte antes de compartir.</p>
  {button('Descargar proyecto JSON',()=>downloadExport(JSON.stringify(project,null,2),'application/json',base+'.json'),true)}
  <p className="muted">Copia editable completa. Puedes importarla desde Proyectos.</p>
  {button('Descargar planos PDF',async()=>downloadExport(await projectPDF(project),'application/pdf',base+'-planos.pdf'))}
  <p className="muted">Plantas vectoriales A3 por nivel, escala de impresión, cotas del terreno, cuadro de lados y superficies, incidencias y fuentes normativas. No es un proyecto ejecutivo autorizado.</p>
  {button('Descargar plano DXF',()=>downloadExport(projectDXF(project),'application/dxf',base+'.dxf'))}
  <p className="muted">Capas por nivel y elemento, en metros. Eje Y invertido para CAD; elevaciones conservadas. Planos 2D del corte a 1.20 m.</p>
  <label>Nivel para imágenes<select aria-label="Nivel para exportar imágenes" value={currentLevel} onChange={e=>setLevel(Number(e.target.value))}>{project.levels.map(l=><option key={l.id} value={l.id}>{l.name}</option>)}</select></label>
  {button('Descargar plano SVG',()=>downloadExport(projectSVG(project,currentLevel),'image/svg+xml',`${base}-nivel-${currentLevel}.svg`))}
  {button('Descargar imagen PNG',async()=>downloadExport(await projectPNG(project,currentLevel),'image/png',`${base}-nivel-${currentLevel}.png`))}
  {button('Descargar modelo GLB',async()=>{const {projectGLB}=await import('./exports3d');downloadExport(await projectGLB(project),'model/gltf-binary',base+'.glb');})}
  <p className="muted">GLB incluye geometría 3D y materiales de todos los niveles, en metros.</p>
  <details><summary style={{minHeight:40,cursor:'pointer',fontWeight:700}}>Superficies y revisión</summary><div style={{display:'grid',gap:12,paddingTop:8}}><p className="muted">Terreno: {schedule.plotArea.toFixed(2)} m² · Suma de espacios: {schedule.totalSpaceArea.toFixed(2)} m².</p><p className="muted">{schedule.basis}</p>
   {button('Descargar superficies CSV',()=>downloadExport(surfaceCSV(project),'text/csv;charset=utf-8',base+'-superficies.csv'))}
   {button('Descargar reporte PDF',async()=>downloadExport(await projectPDF(project,false),'application/pdf',base+'-revision.pdf'))}
   {button('Descargar revisión geométrica',()=>downloadExport(JSON.stringify(validationReport(project),null,2),'application/json',base+'-revision.json'))}
  </div></details>
  <details><summary style={{minHeight:40,cursor:'pointer',fontWeight:700}}>Abrir en SketchUp u otro CAD</summary><p className="muted">Usa DXF con importación en metros y conserva las capas. SketchUp requiere una edición con importación CAD; TRAZA no necesita SketchUp ni genera archivos SKP nativos. La compatibilidad final depende del programa receptor.</p><a href="https://help.sketchup.com/en/sketchup/importing-and-exporting-cad-files" target="_blank" rel="noopener noreferrer" className="text-button" style={{fontSize:12}}>Guía oficial de importación CAD de SketchUp</a></details>
  {notice&&<p role="status" className="notice">{notice}</p>}{error&&<p role="alert" className="error-text">{error}</p>}
 </div>;
}
