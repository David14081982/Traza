import {getWallSegments,plotBoundary,polygonArea,validateProject,type Point,type Project} from './engine';
import {roomPolygon,roomArea,openingSegment,freeWallOpeningSegment,stairFootprint,stairSteps,wallFootprint,containsPoint} from './architecture';
import {assessRegulations} from './regulations';

export interface ExportPath {kind:'path';layer:string;points:Point[];closed:boolean;stroke:string;fill?:string;width:number}
export interface ExportText {kind:'text';layer:string;point:Point;text:string;color:string;size:number}
export type ExportPrimitive=ExportPath|ExportText;
const n=(value:number)=>Number(value.toFixed(6));
const xml=(text:string)=>text.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[c]!));
const rectangle=(x:number,y:number,width:number,depth:number,rotation=0)=>{
 const angle=rotation*Math.PI/180,c=Math.cos(angle),s=Math.sin(angle),cx=x+width/2,cy=y+depth/2;
 return [[-width/2,-depth/2],[width/2,-depth/2],[width/2,depth/2],[-width/2,depth/2]].map(([a,b])=>({x:cx+a*c-b*s,y:cy+a*s+b*c}));
};
export const exportFilename=(project:Project)=>'traza-'+(project.name.normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9_-]+/gi,'-').slice(0,80)||'proyecto');

/** The shared wall mesh is cut at 1.20 m; every exporter uses this same vector plan. */
export function planPrimitives(project:Project,level:number):ExportPrimitive[]{
 const result:ExportPrimitive[]=[];
 const path=(layer:string,points:Point[],closed=false,stroke='#423e3b',width=.025,fill?:string)=>result.push({kind:'path',layer,points,closed,stroke,width,fill});
 const label=(layer:string,point:Point,text:string,color='#423e3b',size=.2)=>result.push({kind:'text',layer,point,text,color,size});
 const boundary=plotBoundary(project.plot);
 path('TERRENO',boundary,true,'#a18f80',.025);
 project.rooms.filter(r=>r.level===level).forEach(r=>{
  path('ESPACIOS',roomPolygon(r),true,'#b5aaa0',.012,r.color);
  const code=`E${project.rooms.indexOf(r)+1}`;
  const polygon=roomPolygon(r),center={x:r.x+r.width/2,y:r.y+r.depth/2};
  const clearance=(p:Point)=>Math.min(...polygon.map((a,i)=>{const b=polygon[(i+1)%polygon.length],dx=b.x-a.x,dy=b.y-a.y,t=Math.max(0,Math.min(1,((p.x-a.x)*dx+(p.y-a.y)*dy)/(dx*dx+dy*dy)));return Math.hypot(p.x-a.x-dx*t,p.y-a.y-dy*t);}));
  const position=containsPoint(center,polygon)?center:Array.from({length:81},(_,i)=>({x:r.x+r.width*((i%9)+1)/10,y:r.y+r.depth*(Math.floor(i/9)+1)/10})).filter(p=>containsPoint(p,polygon)).sort((a,b)=>clearance(b)-clearance(a))[0]??polygon[0];
  label('ROTULOS',position,`${code} · ${roomArea(r).toFixed(2)} m²`);
  const direction=polygon.reduce((sum,p,i)=>{const q=polygon[(i+1)%polygon.length];return sum+p.x*q.y-q.x*p.y;},0)>=0?1:-1;
  polygon.forEach((a,i)=>{
   const b=polygon[(i+1)%polygon.length],length=Math.hypot(b.x-a.x,b.y-a.y),nx=direction*(a.y-b.y)/length,ny=direction*(b.x-a.x)/length;
   if(length<.8)return;
   path('COTAS_ESPACIOS',[{x:a.x+nx*.25,y:a.y+ny*.25},{x:b.x+nx*.25,y:b.y+ny*.25}],false,'#b09b90',.008);
   label('COTAS_ESPACIOS',{x:(a.x+b.x)/2+nx*.43,y:(a.y+b.y)/2+ny*.43},length.toFixed(2),'#795b4c',.145);
  });
  for(const [kind,openings,color] of [['PUERTAS',r.doors,'#438c72'],['VENTANAS',r.windows,'#368fa4']] as const){
   for(const o of openings){const line=openingSegment(r,o);if(line)path(kind,[line.start,line.end],false,color,.045);}
  }
 });
 for(const w of getWallSegments(project).filter(w=>w.level===level&&w.bottom<=1.2&&w.bottom+w.height>1.2)){
  path('MUROS',[{x:w.x1,y:w.y1},{x:w.x2,y:w.y2}],false,'#423e3b',w.thickness);
 }
 for(const wall of project.freeWalls??[])if(wall.level===level){
  for(const [kind,openings,color] of [['PUERTAS',wall.doors,'#438c72'],['VENTANAS',wall.windows,'#368fa4']] as const){
   for(const o of openings){const line=freeWallOpeningSegment(wall,o);if(line)path(kind,[line.start,line.end],false,color,.045);}
  }
 }
 for(const f of project.furniture.filter(f=>f.level===level))path('MOBILIARIO',rectangle(f.x,f.y,f.width,f.depth,f.rotation),true,'#8b8178',.018,'#f7f3ec');
 for(const feature of project.siteFeatures??[])if(feature.level===level){path('EXTERIORES',rectangle(feature.x,feature.y,feature.width,feature.depth),true,feature.kind==='landscape'?'#6f9975':'#a18f80',.025);label('ROTULOS',{x:feature.x+feature.width/2,y:feature.y+feature.depth/2},feature.name.slice(0,32),'#776a60',.16);}
 for(const stair of project.stairs??[])if(stair.fromLevel===level||stair.toLevel===level){
  path('ESCALERAS',stairFootprint(stair),true,'#736c65',.03);
  for(const step of stairSteps(project,stair))path('ESCALERAS',rectangle(step.x-step.width/2,step.y-step.depth/2,step.width,step.depth,step.rotation),true,'#736c65',.015);
  const footprint=stairFootprint(stair);
  label('ROTULOS',{x:footprint.reduce((sum,p)=>sum+p.x,0)/footprint.length,y:Math.min(...footprint.map(p=>p.y))-.3},`${stair.steps} peldaños`,'#6b625a',.16);
 }
 // Terrain dimensions follow actual polygon edges; no fictitious bounding-box sides.
 const signed=boundary.reduce((sum,p,i)=>{const q=boundary[(i+1)%boundary.length];return sum+p.x*q.y-q.x*p.y;},0);
 boundary.forEach((a,i)=>{
  const b=boundary[(i+1)%boundary.length],length=Math.hypot(b.x-a.x,b.y-a.y),side=signed>=0?1:-1;
  const normal={x:side*(b.y-a.y)/length,y:side*(a.x-b.x)/length},offset=.65;
  const start={x:a.x+normal.x*offset,y:a.y+normal.y*offset},end={x:b.x+normal.x*offset,y:b.y+normal.y*offset};
  path('COTAS',[start,end],false,'#887366',.014);
  for(const p of [a,b])path('COTAS',[{x:p.x+normal.x*.2,y:p.y+normal.y*.2},{x:p.x+normal.x*.85,y:p.y+normal.y*.85}],false,'#887366',.014);
  label('COTAS',{x:(start.x+end.x)/2+normal.x*.19,y:(start.y+end.y)/2+normal.y*.19},`${length.toFixed(2)} m`,'#795b4c',.18);
 });
 return result;
}

export function surfaceSchedule(project:Project){
 const spaces=project.rooms.map((room,i)=>({id:room.id,code:`E${i+1}`,name:room.name,level:room.level,area:roomArea(room),height:room.height,sides:roomPolygon(room).map((p,j,all)=>Math.hypot(all[(j+1)%all.length].x-p.x,all[(j+1)%all.length].y-p.y))}));
 return {plotArea:polygonArea(plotBoundary(project.plot)),spaces,levels:project.levels.map(level=>({...level,spaceArea:spaces.filter(r=>r.level===level.id).reduce((sum,r)=>sum+r.area,0)})),totalSpaceArea:spaces.reduce((sum,r)=>sum+r.area,0),basis:'Superficie geométrica de cada contorno de espacio. La suma no descuenta solapes ni incluye muros libres; no equivale a superficie construida, útil normativa ni área libre reglamentaria.'};
}
export function surfaceCSV(project:Project){
 const quote=(value:string|number)=>`"${String(value).replace(/"/g,'""')}"`;
 const schedule=surfaceSchedule(project);
 return '\uFEFF'+[['Código','Espacio','Nivel','Área de contorno (m²)','Altura (m)','Lados en orden (m)'],...schedule.spaces.map(r=>[r.code,r.name,project.levels.find(l=>l.id===r.level)?.name??r.level,r.area.toFixed(4),r.height,r.sides.map(v=>v.toFixed(4)).join(' / ')]),['TOTAL ESPACIOS','','',schedule.totalSpaceArea.toFixed(4),'',schedule.basis],['TERRENO','','',schedule.plotArea.toFixed(4)]].map(row=>row.map(quote).join(',')).join('\r\n');
}
function bounds(primitives:ExportPrimitive[]){const points=primitives.flatMap(p=>p.kind==='path'?p.points:[p.point]);const xs=points.map(p=>p.x),ys=points.map(p=>p.y);return {x:Math.min(...xs)-.7,y:Math.min(...ys)-.7,width:Math.max(...xs)-Math.min(...xs)+1.4,depth:Math.max(...ys)-Math.min(...ys)+1.4};}
export function projectSVG(project:Project,level=project.levels[0]?.id??0):string{
 const primitives=planPrimitives(project,level),b=bounds(primitives),name=project.levels.find(l=>l.id===level)?.name??String(level);
 const size=Math.min(1600/b.width,1600/b.depth),titleHeight=1.2;
 return `<svg xmlns="http://www.w3.org/2000/svg" width="${Math.ceil(b.width*size)}" height="${Math.ceil((b.depth+titleHeight)*size)}" viewBox="${b.x} ${b.y-titleHeight} ${b.width} ${b.depth+titleHeight}"><title>${xml(project.name)} - ${xml(name)}</title><desc>Planta geométrica en metros. Corte horizontal a 1.20 m. No es autorización de obra.</desc><rect x="${b.x}" y="${b.y-titleHeight}" width="${b.width}" height="${b.depth+titleHeight}" fill="white"/><text x="${b.x+.3}" y="${b.y-.5}" font-family="Arial,sans-serif" font-size=".32" fill="#a32253">TRAZA · ${xml(project.name.slice(0,60))} · ${xml(name)}</text>${primitives.map(p=>p.kind==='path'?`<path data-layer="${p.layer}" d="${p.points.map((q,i)=>`${i?'L':'M'}${n(q.x)} ${n(q.y)}`).join(' ')}${p.closed?' Z':''}" stroke="${p.stroke}" fill="${p.fill??'none'}" fill-opacity="${p.fill?'.32':'1'}" stroke-width="${p.width}" stroke-linecap="butt"/>`:`<text data-layer="${p.layer}" x="${n(p.point.x)}" y="${n(p.point.y)}" text-anchor="middle" dominant-baseline="middle" font-family="Arial,sans-serif" font-size="${p.size}" fill="${p.color}">${xml(p.text)}</text>`).join('')}</svg>`;
}
export async function projectPNG(project:Project,level?:number):Promise<Blob>{
 const url=URL.createObjectURL(new Blob([projectSVG(project,level)],{type:'image/svg+xml'}));
 try{const image=new Image();image.src=url;await image.decode();const canvas=document.createElement('canvas');canvas.width=image.naturalWidth;canvas.height=image.naturalHeight;const context=canvas.getContext('2d');if(!context)throw Error('No se pudo crear la imagen.');context.drawImage(image,0,0);return await new Promise<Blob>((resolve,reject)=>canvas.toBlob(blob=>blob?resolve(blob):reject(Error('No se pudo exportar PNG.')),'image/png'));}finally{URL.revokeObjectURL(url);}
}

/** CAD coordinates are x,-y,z (metres); Z is the level elevation. */
export function projectDXF(project:Project):string{
 const output:string[]=[],pair=(code:number,value:string|number)=>{output.push(String(code),String(value));};
 const layers=new Set<string>();
 const levels=project.levels.map(l=>({level:l,items:planPrimitives(project,l.id)}));
 for(const {level,items} of levels)for(const item of items)layers.add(`N${level.id}_${item.layer}`);
 pair(0,'SECTION');pair(2,'HEADER');pair(9,'$ACADVER');pair(1,'AC1015');pair(9,'$INSUNITS');pair(70,6);pair(9,'$MEASUREMENT');pair(70,1);pair(0,'ENDSEC');
 pair(0,'SECTION');pair(2,'TABLES');pair(0,'TABLE');pair(2,'LAYER');pair(70,layers.size);
 for(const layer of layers){pair(0,'LAYER');pair(100,'AcDbSymbolTableRecord');pair(100,'AcDbLayerTableRecord');pair(2,layer);pair(70,0);pair(62,7);pair(6,'CONTINUOUS');}
 pair(0,'ENDTAB');pair(0,'ENDSEC');pair(0,'SECTION');pair(2,'ENTITIES');
 const dxfText=(s:string)=>s.replace(/[\r\n\t]/g,' ').replace(/[^\x20-\x7e]/g,c=>'\\U+'+c.charCodeAt(0).toString(16).toUpperCase().padStart(4,'0'));
 for(const {level,items} of levels)for(const original of items){
  const item:ExportPrimitive=original.kind==='path'&&original.layer==='MUROS'&&original.points.length===2?{...original,points:wallFootprint(original.points[0],original.points[1],original.width),closed:true}:original;
  const layer=`N${level.id}_${item.layer}`;
  if(item.kind==='text'){
   pair(0,'TEXT');pair(100,'AcDbEntity');pair(8,layer);pair(100,'AcDbText');pair(10,n(item.point.x));pair(20,n(-item.point.y));pair(30,level.elevation);pair(40,item.size);pair(1,dxfText(item.text));
  }else if(item.points.length===2&&!item.closed){
   pair(0,'LINE');pair(100,'AcDbEntity');pair(8,layer);pair(100,'AcDbLine');pair(10,n(item.points[0].x));pair(20,n(-item.points[0].y));pair(30,level.elevation);pair(11,n(item.points[1].x));pair(21,n(-item.points[1].y));pair(31,level.elevation);
  }else{
   pair(0,'LWPOLYLINE');pair(100,'AcDbEntity');pair(8,layer);pair(100,'AcDbPolyline');pair(90,item.points.length);pair(70,item.closed?1:0);pair(38,level.elevation);
   for(const p of item.points){pair(10,n(p.x));pair(20,n(-p.y));}
  }
 }
 pair(0,'ENDSEC');pair(0,'EOF');return output.join('\r\n')+'\r\n';
}

export function validationReport(project:Project){return {projectId:project.id,projectName:project.name,modelUpdatedAt:project.updatedAt,generatedAt:new Date().toISOString(),scope:'Anteproyecto geométrico. No certifica seguridad estructural, instalaciones, accesibilidad, licencia ni cumplimiento integral.',geometry:validateProject(project),regulations:assessRegulations(project),surfaces:surfaceSchedule(project),notes:project.notes};}
const pdfText=(s:string)=>s.replace(/[–—]/g,'-').replace(/[“”]/g,'"').replace(/[‘’]/g,"'").replace(/→/g,'->').replace(/[^\x20-\x7e\xa0-\xff\n]/g,'?');
export async function projectPDF(project:Project,plans=true):Promise<ArrayBuffer>{
 const {jsPDF}=await import('jspdf');
 const pdf=new jsPDF({orientation:plans?'landscape':'portrait',unit:'mm',format:plans?'a3':'a4',compress:true});
 pdf.setProperties({title:project.name,subject:'Plantas y revisión geométrica TRAZA',creator:'TRAZA'});
 const header=(subtitle:string)=>{pdf.setTextColor('#a32253');pdf.setFont('helvetica','bold');pdf.setFontSize(17);pdf.text('TRAZA',16,17);pdf.setFontSize(12);pdf.setTextColor('#35312e');pdf.text((pdf.splitTextToSize(pdfText(project.name),pdf.internal.pageSize.width-69) as string[])[0]??'Proyecto',49,17);pdf.setFont('helvetica','normal');pdf.setFontSize(9);pdf.text(pdfText(subtitle),16,26);pdf.setDrawColor('#eadfe2');pdf.line(16,30,pdf.internal.pageSize.width-16,30);};
 if(plans)for(const [index,level] of project.levels.entries()){
  if(index)pdf.addPage('a3','landscape');
  const items=planPrimitives(project,level.id),b=bounds(items),availableWidth=385,availableHeight=227;
  const minimum=Math.max(b.width*1000/availableWidth,b.depth*1000/availableHeight);
  const denominator=[20,25,50,75,100,150,200,250,500,1000,2000,5000,10000].find(v=>v>=minimum)??Math.ceil(minimum/1000)*1000;
  const scale=1000/denominator,ox=16+(availableWidth-b.width*scale)/2-b.x*scale,oy=36+(availableHeight-b.depth*scale)/2-b.y*scale;
  header(`${level.name} · Elevación ${level.elevation.toFixed(2)} m · Escala 1:${denominator} en A3 al 100% · Corte +1.20 m`);
  for(const item of items){
   if(item.kind==='text'){pdf.setTextColor(item.color);pdf.setFontSize(Math.max(5.5,Math.min(9,item.size*scale*2.835)));pdf.text(pdfText(item.text),ox+item.point.x*scale,oy+item.point.y*scale,{align:'center',baseline:'middle'});}
   else if(item.points.length){pdf.setDrawColor(item.stroke);pdf.setLineWidth(Math.max(.08,item.width*scale));const [first,...rest]=item.points;const lines=rest.map((p,i)=>[p.x-(i?rest[i-1].x:first.x),p.y-(i?rest[i-1].y:first.y)]);if(item.fill){const hex=item.fill.replace('#','');const channels=[0,2,4].map(i=>Math.round(parseInt(hex.slice(i,i+2),16)*.25+255*.75));pdf.setFillColor(channels[0],channels[1],channels[2]);}pdf.lines(lines,ox+first.x*scale,oy+first.y*scale,[scale,scale],item.fill?'FD':'S',item.closed);}
  }
  pdf.setTextColor('#69615c');pdf.setFontSize(8);pdf.text('Cotas en metros. E = espacio del cuadro de superficies. Muros: gris; puertas: verde; ventanas: azul.',16,274);pdf.text('No se ha declarado orientación geográfica. Anteproyecto: requiere revisión profesional antes de construir.',16,279);
 }
 if(plans)pdf.addPage('a4','portrait');
 header('Cuadro de superficies y revisión del proyecto');
 let y=39;
 const line=(text:string,bold=false)=>{
  pdf.setFont('helvetica',bold?'bold':'normal');pdf.setFontSize(bold?10:9);pdf.setTextColor(bold?'#7c2146':'#3c3936');
  for(const row of pdf.splitTextToSize(pdfText(text),178) as string[]){if(y>275){pdf.addPage('a4','portrait');header('Cuadro de superficies y revisión · continuación');y=39;}pdf.text(row,16,y);y+=5;}
  y+=2;
 };
 const schedule=surfaceSchedule(project),report=validationReport(project);
 line(`Proyecto: ${project.id}`);line(`Modelo: ${project.updatedAt} · Exportado: ${report.generatedAt}`);line(report.scope);
 line(`Terreno: ${schedule.plotArea.toFixed(2)} m² · Suma de espacios: ${schedule.totalSpaceArea.toFixed(2)} m²`,true);line(schedule.basis);
 for(const level of schedule.levels){line(`${level.name} · ${level.spaceArea.toFixed(2)} m²`,true);for(const room of schedule.spaces.filter(r=>r.level===level.id)){line(`${room.code} | ${room.name} | ${room.area.toFixed(2)} m² | altura ${room.height.toFixed(2)} m`);line('Cotas de lados consecutivos: '+room.sides.map((s,i)=>`${i+1}: ${s.toFixed(2)} m`).join(' / '));}}
 line('Revisión geométrica',true);if(!report.geometry.length)line('Sin incidencias en las comprobaciones geométricas implementadas.');for(const issue of report.geometry)line(`[${issue.severity}] ${issue.message}`);
 line('Normativa: comprobaciones parciales',true);
 for(const result of report.regulations){line(`${result.status==='pass'?'Parcial verificado':result.status==='fail'?'Corregir':'No evaluado'} | ${result.title}`,true);line(result.detail);if(result.correction)line('Corrección a revisar: '+result.correction);if(result.missingData.length)line('Falta: '+result.missingData.join('; '));for(const source of result.sources)line(`${source.article} · PDF p. ${source.pdfPage} · Consulta: ${source.checkedAt}`);}
 line('Fuentes oficiales',true);
 const sources=new Map(report.regulations.flatMap(r=>r.sources).map(s=>[s.url,s]));for(const source of sources.values()){line(source.title,true);line(source.url);}
 if(project.notes.length){line('Alcance y notas del modelo',true);project.notes.forEach(note=>line(note));}
 for(let i=1;i<=pdf.getNumberOfPages();i++){pdf.setPage(i);pdf.setFont('helvetica','normal');pdf.setFontSize(7);pdf.setTextColor('#867c75');pdf.text(`TRAZA · ${i} / ${pdf.getNumberOfPages()} · Documento de anteproyecto`,16,pdf.internal.pageSize.height-8);}
 return pdf.output('arraybuffer');
}
export function downloadExport(data:BlobPart|Blob,mime:string,filename:string){const blob=data instanceof Blob?data:new Blob([data],{type:mime});const url=URL.createObjectURL(blob),link=document.createElement('a');link.href=url;link.download=filename;link.click();setTimeout(()=>URL.revokeObjectURL(url),30_000);}
