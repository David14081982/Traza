import {type Project, type Point, pointInPolygon} from './engine';
import {roomPolygon, openingSegment} from './architecture';
import {createWalkability} from './model3d';

export interface TourPoint {x:number;z:number;eye:number}
export interface Tour {points:TourPoint[];visited:string[];unreachable:string[];entrance:string;distance:number;note:string}
/** Bounded grid flood-fill. Every edge is sampled using the same body collision test as manual walking. */
export function buildTour(project:Project,level=0):Tour {
 const rooms=project.rooms.filter(r=>r.level===level),floor=project.levels.find(l=>l.id===level)?.elevation??0,eye=floor+1.6;
 const walk=createWalkability(project),empty:Tour={points:[],visited:[],unreachable:rooms.map(r=>r.id),entrance:'',distance:0,note:''};
 const candidates:{point:Point;id:string;front:number}[]=[];
 for(const r of rooms) for(const o of r.doors){const edge=openingSegment(r,o);if(!edge)continue;const {start:a,end:b}=edge,dx=b.x-a.x,dy=b.y-a.y,len=Math.hypot(dx,dy);if(len<.3)continue;
  const mid={x:(a.x+b.x)/2,y:(a.y+b.y)/2};
  if(rooms.some(other=>other.id!==r.id&&pointInPolygon(mid,roomPolygon(other))))continue;
  for(const sign of [-1,1]){const p={x:mid.x-sign*dy/len*.3,y:mid.y+sign*dx/len*.3};if(pointInPolygon(p,roomPolygon(r))&&walk(p.x,p.y,eye))candidates.push({point:p,id:r.id,front:mid.y});}
 }
 candidates.sort((a,b)=>b.front-a.front);
 const start=candidates[0];if(!start)return {...empty,note:'No hay una puerta exterior con espacio libre para iniciar. Revisa el acceso del nivel visible.'};
 const step=.2,minX=Math.floor(-start.point.x/step),minY=Math.floor(-start.point.y/step),cols=Math.ceil(project.plot.width/step)+2,rows=Math.ceil(project.plot.depth/step)+2;
 if(cols*rows>180000)return {...empty,note:'El terreno supera el límite del recorrido local. Reduce el área de trabajo para conservar el rendimiento.'};
 const coord=(id:number)=>({x:start.point.x+(id%cols+minX)*step,z:start.point.y+(Math.floor(id/cols)+minY)*step,eye});
 const root=-minY*cols-minX,parent=new Int32Array(cols*rows).fill(-2),queue=[root],targets=new Map<string,number>();parent[root]=-1;
 const edgeFree=(a:TourPoint,b:TourPoint)=>{for(let t=1;t<=3;t++)if(!walk(a.x+(b.x-a.x)*t/3,a.z+(b.z-a.z)*t/3,eye))return false;return true;};
 for(let head=0;head<queue.length;head++){const id=queue[head],p=coord(id);for(const r of rooms)if(!targets.has(r.id)&&pointInPolygon({x:p.x,y:p.z},roomPolygon(r))&&Math.hypot(p.x-r.x-r.width/2,p.z-r.y-r.depth/2)<Math.max(.35,Math.min(r.width,r.depth)*.3))targets.set(r.id,id);
  for(const next of [id%cols>0?id-1:-1,id%cols<cols-1?id+1:-1,id-cols,id+cols])if(next>=0&&next<parent.length&&parent[next]===-2){const q=coord(next);if(!walk(q.x,q.z,eye)){parent[next]=-3;}else if(edgeFree(p,q)){parent[next]=id;queue.push(next);}}
 }
 // Each target path joins a shared tree; traversing the tree never teleports across a wall.
 const children=new Map<number,Set<number>>();for(const target of targets.values()){let n=target;while(parent[n]>=0){const p=parent[n];if(!children.has(p))children.set(p,new Set());if(children.get(p)!.has(n))break;children.get(p)!.add(n);n=p;}}
 const path=[root],stack:{id:number;rest:number[]}[]=[{id:root,rest:[...(children.get(root)??[])]}];
 while(stack.length){const top=stack[stack.length-1],next=top.rest.shift();if(next!==undefined){path.push(next);stack.push({id:next,rest:[...(children.get(next)??[])]});}else{stack.pop();if(stack.length)path.push(stack[stack.length-1].id);}}
 const points=path.map(coord).filter((p,i,all)=>i===0||i===all.length-1||Math.abs((p.x-all[i-1].x)*(all[i+1].z-p.z)-(p.z-all[i-1].z)*(all[i+1].x-p.x))>1e-8||((p.x-all[i-1].x)*(all[i+1].x-p.x)+(p.z-all[i-1].z)*(all[i+1].z-p.z))<0);
 const visited=[...targets.keys()],unreachable=rooms.filter(r=>!targets.has(r.id)).map(r=>r.id);
 return {points,visited,unreachable,entrance:start.id,distance:(path.length-1)*step,note:`${visited.length} de ${rooms.length} espacios recorribles en este nivel. ${unreachable.length?'Los espacios sin ruta libre quedan excluidos. ':''}La ruta utiliza un cuerpo de 28 cm de ancho; no certifica accesibilidad normativa.`};
}
