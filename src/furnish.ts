import type {Furniture,Point,Project,Room} from './engine'
import {containsPoint,freeWallOpeningSegment,openingSegment,polygonWithin,polygonsOverlap,roomArea,roomPolygon,simplePolygon,validRoomOpening,wallFootprint} from './architecture'

type Shape={points:Point[];minX:number;minY:number;maxX:number;maxY:number}
type Catalog={name:string;kind:NonNullable<Furniture['kind']>;width:number;depth:number;height:number;color:string}
const PREFIX='Propuesta · '
const WALL_MARGIN=.2, WALKWAY=.8, LIMIT=2400
function shape(points:Point[]):Shape{return {points,minX:Math.min(...points.map(p=>p.x)),minY:Math.min(...points.map(p=>p.y)),maxX:Math.max(...points.map(p=>p.x)),maxY:Math.max(...points.map(p=>p.y))}}
function overlaps(a:Shape,b:Shape){return a.minX<b.maxX-1e-7&&a.maxX>b.minX+1e-7&&a.minY<b.maxY-1e-7&&a.maxY>b.minY+1e-7&&polygonsOverlap(a.points,b.points)}
function rect(x:number,y:number,width:number,depth:number):Point[]{return [{x,y},{x:x+width,y},{x:x+width,y:y+depth},{x,y:y+depth}]}
function footprint(f:Pick<Furniture,'x'|'y'|'width'|'depth'|'rotation'>,padding=0):Point[]{
 const theta=f.rotation*Math.PI/180,c=Math.cos(theta),s=Math.sin(theta),cx=f.x+f.width/2,cy=f.y+f.depth/2
 return [[-1,-1],[1,-1],[1,1],[-1,1]].map(([x,y])=>({x:cx+x*(f.width/2+padding)*c-y*(f.depth/2+padding)*s,y:cy+x*(f.width/2+padding)*s+y*(f.depth/2+padding)*c}))
}
function catalog(room:Room):Catalog|undefined {
 const name=room.name.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase()
 if(/\b(recamara|dormitorio|habitacion|bedroom)\b/.test(name))return {name:'Cama',kind:'bed',width:1.35,depth:1.9,height:.55,color:'#c5b0a4'}
 if(/\b(sala|estar|living)\b/.test(name))return {name:'Sofá',kind:'sofa',width:1.8,depth:.85,height:.85,color:'#8faaa1'}
 if(/\b(comedor|dining)\b/.test(name))return {name:'Mesa de comedor',kind:'table',width:1.2,depth:.8,height:.75,color:'#b39575'}
 if(/\b(oficina|estudio|office)\b/.test(name))return {name:'Escritorio',kind:'table',width:1.2,depth:.6,height:.75,color:'#b39575'}
 if(/\b(cocina|kitchen)\b/.test(name))return {name:'Mesón de cocina',kind:'block',width:1.8,depth:.6,height:.9,color:'#9a8776'}
}
function entryPoints(room:Room,polygon:Point[]):Point[]|undefined {
 if(!room.doors.length||room.doors.length>12)return
 const result:Point[]=[]
 for(const opening of room.doors){
  if(!validRoomOpening(room,opening,true)||opening.width<WALKWAY)return
  const edge=openingSegment(room,opening);if(!edge)return
  const length=Math.hypot(edge.end.x-edge.start.x,edge.end.y-edge.start.y),mid={x:(edge.start.x+edge.end.x)/2,y:(edge.start.y+edge.end.y)/2}
  const candidates=[1,-1].map(sign=>({x:mid.x-sign*(edge.end.y-edge.start.y)/length*.55,y:mid.y+sign*(edge.end.x-edge.start.x)/length*.55}))
  const inside=candidates.filter(p=>containsPoint(p,polygon)&&polygonWithin(rect(p.x-.4,p.y-.4,.8,.8),polygon))
  if(inside.length!==1)return
  result.push(inside[0])
 }
 return result
}
/** Optional conservative proposal. Catalog dimensions are design defaults, not a code-compliance claim.
 * Uses full door swing envelopes because the model has no hinge/handing; never infers a smaller swing.
 * Direct 0.80m approach corridors deliberately skip difficult concave layouts instead of promising access.
 */
export function furnishProject(project:Project):{project:Project;added:number;skipped:string[]} {
 if(project.rooms.length>120||project.rooms.some(room=>(room.vertices?.length||4)>32)||project.furniture.length>600||(project.freeWalls?.length||0)>400||(project.stairs?.length||0)>100)return {project,added:0,skipped:['El modelo supera el límite de esta propuesta automática; añade mobiliario manualmente.']}
 const furniture=[...project.furniture],skipped:string[]=[];let attempts=0,added=0
 const obstacles=new Map<number,Shape[]>(),openings=new Map<number,Shape[]>()
 const add=(map:Map<number,Shape[]>,level:number,points:Point[])=>{if(simplePolygon(points)){const list=map.get(level)||[];list.push(shape(points));map.set(level,list)}}
 const envelope=(level:number,edge:ReturnType<typeof openingSegment>,width:number,door:boolean)=>{if(edge)add(openings,level,wallFootprint(edge.start,edge.end,2*(door?Math.max(.8,width)+.1:.4),.12))}
 for(const f of furniture)add(obstacles,f.level,footprint(f,.05))
 for(const room of project.rooms){const polygon=roomPolygon(room);if(polygon.length>32||!simplePolygon(polygon))continue
  polygon.forEach((point,i)=>add(obstacles,room.level,wallFootprint(point,polygon[(i+1)%polygon.length],.12)))
  for(const opening of room.doors)envelope(room.level,openingSegment(room,opening),opening.width,true)
  for(const opening of room.windows)envelope(room.level,openingSegment(room,opening),opening.width,false)
 }
 for(const wall of project.freeWalls||[]){add(obstacles,wall.level,wallFootprint(wall.start,wall.end,wall.thickness));for(const opening of wall.doors)envelope(wall.level,freeWallOpeningSegment(wall,opening),opening.width,true);for(const opening of wall.windows)envelope(wall.level,freeWallOpeningSegment(wall,opening),opening.width,false)}
 for(const stair of project.stairs||[]){const points=footprint(stair,.8);add(obstacles,stair.fromLevel,points);add(obstacles,stair.toLevel,points)}
 for(const feature of project.siteFeatures||[])add(obstacles,feature.level,rect(feature.x,feature.y,feature.width,feature.depth))
 const used=new Set([...project.rooms,...project.furniture,...(project.freeWalls||[]),...(project.stairs||[])].map(item=>item.id))
 for(const room of project.rooms){
  const item=catalog(room);if(!item){skipped.push(`${room.name}: sin mobiliario de catálogo para este uso.`);continue}
  if(attempts>=LIMIT){skipped.push(`${room.name}: se alcanzó el límite de búsqueda de esta propuesta.`);continue}
  const polygon=roomPolygon(room)
  if(!simplePolygon(polygon)||polygon.length>32){skipped.push(`${room.name}: contorno inválido o demasiado complejo.`);continue}
  if(furniture.some(f=>f.name.startsWith(PREFIX)&&f.level===room.level&&polygonsOverlap(footprint(f),polygon))){skipped.push(`${room.name}: ya tiene mobiliario propuesto.`);continue}
  const entries=entryPoints(room,polygon)
  if(!entries){skipped.push(`${room.name}: no se pudo reservar acceso por una puerta válida de al menos 0.80 m.`);continue}
  const bounds=shape(polygon),blocked=obstacles.get(room.level)||[],protectedOpenings=openings.get(room.level)||[]
  const positions=[0,1,.5,.25,.75]
  // Room size may select a larger ordinary item, but never a scaled-down miniature.
  const sizes=roomArea(room)>=16&&item.kind==='bed'?[{width:1.5,depth:2},{width:item.width,depth:item.depth}]:[{width:item.width,depth:item.depth}]
  let chosen:Furniture|undefined
  search:for(const size of sizes)for(const rotation of [0,90]){
   const width=rotation?size.depth:size.width,depth=rotation?size.width:size.depth
   const spanX=bounds.maxX-bounds.minX-width-2*WALL_MARGIN,spanY=bounds.maxY-bounds.minY-depth-2*WALL_MARGIN
   if(spanX<0||spanY<0)continue
   for(const fx of positions)for(const fy of positions){
    if(++attempts>LIMIT)break search
    const x=bounds.minX+WALL_MARGIN+spanX*fx,y=bounds.minY+WALL_MARGIN+spanY*fy
    const candidate:Furniture={...item,...size,id:'',name:PREFIX+item.name+' · '+room.name,x:x+(width-size.width)/2,y:y+(depth-size.depth)/2,level:room.level,rotation}
    const padded=shape(footprint(candidate,.1))
    if(!polygonWithin(padded.points,polygon)||blocked.some(b=>overlaps(padded,b))||protectedOpenings.some(b=>overlaps(padded,b)))continue
    const approaches=[{x:x+width/2,y:y-.55},{x:x+width/2,y:y+depth+.55},{x:x-.55,y:y+depth/2},{x:x+width+.55,y:y+depth/2}]
    const access=approaches.some(target=>{
     const landing=shape(rect(target.x-.4,target.y-.4,.8,.8))
     if(!polygonWithin(landing.points,polygon)||blocked.some(b=>overlaps(landing,b))||overlaps(landing,padded))return false
     return entries.every(entry=>{
      const path=Math.hypot(entry.x-target.x,entry.y-target.y)<.01?landing:shape(wallFootprint(entry,target,WALKWAY))
      return polygonWithin(path.points,polygon)&&!overlaps(path,padded)&&!blocked.some(b=>overlaps(path,b))
     })
    })
    if(access){chosen=candidate;break search}
   }
  }
  if(!chosen){skipped.push(`${room.name}: no cabe una pieza de tamaño real conservando aberturas y paso libre.`);continue}
  const base=`furnish-${room.id}`;let id=base,index=2;while(used.has(id))id=`${base}-${index++}`
  chosen.id=id;used.add(id);furniture.push(chosen);add(obstacles,chosen.level,footprint(chosen,.05));added++
 }
 return {project:added?{...project,furniture}:project,added,skipped}
}
