import {blankProject,defaultRoom,plotBoundary,polygonArea,rectangleInPolygon,rotateRoom,uid,validateProject,type Opening,type Point,type ProjectInput,type Room,type Wall} from './engine';
import type {Alternative} from './planner';
export interface ProgramRoom {name:string;width:number|null;depth:number|null;count:number;dimensionsConfirmed:boolean}
export interface ArchitecturalProgram {lot:{width:number|null;depth:number|null};rooms:ProgramRoom[];notes:string[];missingMeasurements:string[]}
const opening=(wall:Wall,offset:number,width=.9,window=false):Opening=>({id:uid(),wall,offset,width,height:window?1:2.1,sill:window?1.1:0});
/** Bounded exhaustive partition search for arbitrary measured rectangular rooms, not named templates. */
export function solveProgram(input:ProjectInput&{boundary?:Point[]},program:ArchitecturalProgram):Alternative[]{
 const specs=program.rooms.flatMap(r=>{
  if(!r.name.trim()||!Number.isInteger(r.count)||r.count<1||r.count>12||!r.dimensionsConfirmed||![r.width,r.depth].every(n=>typeof n==='number'&&Number.isFinite(n)&&n>=1.2&&n<=100))throw Error('Confirma nombres, cantidades y dimensiones de todos los espacios (lados de 1.2 a 100 m).');
  return Array.from({length:r.count},(_,i)=>({...r,name:r.name+(r.count>1?` ${i+1}`:''),width:r.width!,depth:r.depth!}));
 });
 if(!specs.length||specs.length>12)throw Error('El programa admite entre 1 y 12 espacios completos por búsqueda.');
 const boundary=input.boundary??plotBoundary({width:input.width,depth:input.depth});
 const candidates:{mask:number;turn:boolean;left:number;right:number;length:number;span:number;score:number}[]=[];
 for(let mask=0;mask<2**specs.length;mask++){
  let left=0,right=0,a=0,b=0;specs.forEach((s,i)=>{if(mask&(1<<i)){left=Math.max(left,s.width);a+=s.depth;}else{right=Math.max(right,s.width);b+=s.depth;}});
  const span=left+1.2+right,length=Math.max(a,b);
  for(const turn of [false,true])if((turn?length:span)+.4<=input.width&&(turn?span:length)+.4<=input.depth)candidates.push({mask,turn,left,right,length,span,score:span*length+Math.abs(a-b)*.05});
 }
 candidates.sort((a,b)=>a.score-b.score);
 const results:Alternative[]=[],seen=new Set<string>();
 candidateLoop: for(const c of candidates.slice(0,512)){
  // Test actual parcel containment at several translations, including concave boundaries.
  for(const xf of [0,.5,1])for(const yf of [0,.5,1]){
   const p=blankProject(input);if(input.boundary)p.plot.vertices=input.boundary.map(v=>({...v}));
   const hall:Room={...defaultRoom(c.left,0),name:'Circulación',width:1.2,depth:c.length,color:'#e0d9cc',doors:[opening('north',.15),opening('south',.15)],windows:[]};
   let a=0,b=0;
   specs.forEach((s,i)=>{const left=Boolean(c.mask&(1<<i)),y=left?a:b,offset=(s.depth-.9)/2;
    p.rooms.push({...defaultRoom(left?c.left-s.width:c.left+1.2,y),name:s.name,width:s.width,depth:s.depth,doors:[opening(left?'east':'west',offset)],windows:[opening(left?'west':'east',(s.depth-Math.min(1.2,s.depth-.4))/2,Math.min(1.2,s.depth-.4),true)]});
    hall.doors.push(opening(left?'west':'east',y+offset));if(left)a+=s.depth;else b+=s.depth;
   });p.rooms.push(hall);
   if(c.turn)p.rooms=p.rooms.map(r=>({...rotateRoom(r),x:c.length-r.y-r.depth,y:r.x}));
   const dx=.2+(input.width-.4-(c.turn?c.length:c.span))*xf,dy=.2+(input.depth-.4-(c.turn?c.span:c.length))*yf;
   p.rooms=p.rooms.map(r=>({...r,x:r.x+dx,y:r.y+dy}));
   if(!p.rooms.every(r=>rectangleInPolygon(r,boundary,.06)))continue;
   if(validateProject(p).some(i=>i.severity==='error'))continue;
   const signature=p.rooms.map(r=>`${r.name}:${r.x.toFixed(3)},${r.y.toFixed(3)}`).join('|');if(seen.has(signature))continue;seen.add(signature);
   const builtArea=p.rooms.reduce((sum,r)=>sum+r.width*r.depth,0);
   p.notes=['Programa de espacios con medidas confirmadas. Búsqueda de hasta 512 particiones a ambos lados de circulación en dos orientaciones; no se demuestra óptimo global.', 'Dimensiones entre ejes, muros de 12 cm, altura provisional 2.8 m y circulación de 1.2 m entre ejes. Son supuestos editables, no mínimos normativos.', 'Las relaciones especiales, usos, estructura, orientación solar y anotaciones siguientes requieren revisión; esta búsqueda solo resuelve dimensiones, accesos y contención geométrica.',...program.notes,...program.missingMeasurements.map(s=>`Revisión del programa: ${s}`)];
   results.push({id:uid(),title:`Programa a medida · ${specs.length} espacios`,project:p,score:c.score,metrics:{units:specs.length,builtArea,freeArea:Math.max(0,polygonArea(boundary)-builtArea)},assumptions:p.notes});
   // Prefer another partition/orientation over cosmetic translations.
   if(results.length>=3)return results.slice(0,3);
   continue candidateLoop;
  }
 }
 return results;
}
