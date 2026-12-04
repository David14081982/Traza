import * as THREE from 'three';
import {mergeGeometries} from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import {getWallSegments,pointInPolygon,type Project,type Point} from './engine';
import {roomPolygon,openingSegment,stairSteps,stairFootprint} from './architecture';
import polygonClipping from 'polygon-clipping';

export type Surface='plaster'|'brick'|'concrete'|'wood'|'floor';
/** Small local textures; no third-party asset downloads or invented model geometry. */
function texture(kind:Surface){
 const canvas=document.createElement('canvas');canvas.width=canvas.height=128;const c=canvas.getContext('2d')!;
 c.fillStyle={plaster:'#eeeae2',brick:'#b57f66',concrete:'#b8b6b0',wood:'#ac8763',floor:'#d9d3c9'}[kind];c.fillRect(0,0,128,128);
 let seed=23;const random=()=>((seed=(seed*1664525+1013904223)>>>0)/4294967296);
 for(let i=0;i<1900;i++){const a=random()*.07;c.fillStyle=`rgba(${kind==='wood'?'60,35,16':'35,32,28'},${a})`;c.fillRect(random()*128,random()*128,kind==='wood'?25:2,1);}
 if(kind==='brick'){c.strokeStyle='#d9cebd';c.lineWidth=3;for(let y=0;y<=128;y+=32){c.beginPath();c.moveTo(0,y);c.lineTo(128,y);c.stroke();for(let x=(y/32%2)*32;x<=128;x+=64)c.strokeRect(x,y,64,32);}}
 if(kind==='wood'){c.strokeStyle='#82654a';c.lineWidth=1;for(let y=0;y<=128;y+=32){c.beginPath();c.moveTo(0,y);c.lineTo(128,y);c.stroke();}}
 if(kind==='floor'){c.strokeStyle='#b7b2a9';c.lineWidth=2;c.strokeRect(0,0,128,128);}
 const map=new THREE.CanvasTexture(canvas);map.colorSpace=THREE.SRGBColorSpace;map.wrapS=map.wrapT=THREE.RepeatWrapping;return map;
}

export function buildArchitecturalModel(project:Project,{roofs=false,textures=true}:{roofs?:boolean;textures?:boolean}={}){
 const group=new THREE.Group();group.name=project.name;group.userData={projectId:project.id,units:'meters'};
 const maps=new Map<Surface,THREE.Texture>(),relief=new Map<Surface,THREE.Texture>();
 const material=(color:string,surface?:Surface)=>{let map:THREE.Texture|undefined,bumpMap:THREE.Texture|undefined;if(textures&&surface){if(!maps.has(surface)){const albedo=texture(surface);maps.set(surface,albedo);const height=albedo.clone();height.colorSpace=THREE.NoColorSpace;height.needsUpdate=true;relief.set(surface,height);}map=maps.get(surface);bumpMap=relief.get(surface);}return new THREE.MeshStandardMaterial({color,...(map?{map,bumpMap,bumpScale:surface==='brick'?.018:surface==='plaster'?.002:.006}:{}),roughness:surface==='wood'?.55:surface==='floor'?.65:.92,metalness:0});};
 const box=(parent:THREE.Object3D,w:number,h:number,d:number,x:number,y:number,z:number,color:string,id?:string,surface?:Surface)=>{
  if(![w,h,d,x,y,z].every(Number.isFinite)||Math.min(w,h,d)<=0)return;
  const mesh=new THREE.Mesh(new THREE.BoxGeometry(w,h,d),material(color,surface));mesh.position.set(x,y,z);mesh.castShadow=true;mesh.receiveShadow=true;
  if(id)mesh.userData={id,selectable:true};parent.add(mesh);return mesh;
 };
 const elevation=(level:number)=>project.levels.find(l=>l.id===level)?.elevation??0;
 const points=project.plot.vertices??[{x:0,y:0},{x:project.plot.width,y:0},{x:project.plot.width,y:project.plot.depth},{x:0,y:project.plot.depth}];
 const shape=new THREE.Shape(points.map(p=>new THREE.Vector2(p.x,-p.y)));const lot=new THREE.Mesh(new THREE.ShapeGeometry(shape),material('#cbd3bc'));lot.rotation.x=-Math.PI/2;lot.position.y=-.035;lot.receiveShadow=true;lot.name='Terreno';group.add(lot);
 for(const feature of project.siteFeatures??[]){
  const y=elevation(feature.level);const color=feature.kind==='parking'?'#a9aaa4':feature.kind==='stair'?'#bcb8ac':'#94aa7e';
  box(group,feature.width,.04,feature.depth,feature.x+feature.width/2,y-.005,feature.y+feature.depth/2,color,feature.id);
  if(feature.kind==='parking'){
   for(const side of [0,feature.width])box(group,.04,.015,feature.depth,feature.x+side,y+.03,feature.y+feature.depth/2,'#fff6db');
   box(group,feature.width,.015,.04,feature.x+feature.width/2,y+.03,feature.y,'#fff6db');
  }
  // Stair features are reserved footprints, never fake constructed stairs.
 }
 const slab=(vertices:Point[],height:number,color:string,id:string,surface:Surface,holes:Point[][]=[])=>{
  const ring=(v:Point[])=>[...v.map(p=>[p.x,p.y] as [number,number]),[v[0].x,v[0].y] as [number,number]];
  let polygons:polygonClipping.MultiPolygon=[[[...vertices.map(p=>[p.x,p.y] as [number,number]),[vertices[0].x,vertices[0].y]]]];
  for(const hole of holes)polygons=polygonClipping.difference(polygons,[ring(hole)]);
  for(const polygon of polygons){const outline=new THREE.Shape(polygon[0].map(p=>new THREE.Vector2(p[0],-p[1])));for(const hole of polygon.slice(1))outline.holes.push(new THREE.Path(hole.map(p=>new THREE.Vector2(p[0],-p[1]))));const mesh=new THREE.Mesh(new THREE.ShapeGeometry(outline),material(color,surface));mesh.rotation.x=-Math.PI/2;mesh.position.y=height;mesh.userData={id,selectable:true};mesh.receiveShadow=true;mesh.castShadow=true;mesh.material.side=THREE.DoubleSide;group.add(mesh);}
 };
 const windowPane=(a:Point,b:Point,o:{sill:number;height:number;width:number},e:number,id:string)=>{
  const g=new THREE.Group();g.position.set((a.x+b.x)/2,e,(a.y+b.y)/2);g.rotation.y=-Math.atan2(b.y-a.y,b.x-a.x);group.add(g);
  const pane=box(g,o.width,o.height,.025,0,o.sill+o.height/2,0,'#a9ced5',id);
  if(pane){const glass=pane.material as THREE.MeshStandardMaterial;glass.transparent=true;glass.opacity=.28;glass.roughness=.12;glass.envMapIntensity=1.4;pane.castShadow=false;}
  for(const sign of [-1,1])box(g,.035,o.height,.07,sign*(o.width/2-.017),o.sill+o.height/2,0,'#6c7470',id);
  for(const h of [o.sill+.02,o.sill+o.height-.02])box(g,o.width,.04,.07,0,h,0,'#6c7470',id);
 };
 for(const room of project.rooms){
  const e=elevation(room.level),outline=roomPolygon(room),holes=(project.stairs??[]).filter(s=>s.toLevel===room.level).map(stairFootprint);
  slab(outline,e+.03,room.color,room.id,'floor',holes);
  if(roofs&&!/acceso com\u00fan abierto|patio|exterior/i.test(room.name))slab(outline,e+room.height,'#ded7c9',room.id,'concrete',(project.stairs??[]).filter(s=>s.fromLevel===room.level).map(stairFootprint));
  for(const o of room.windows){const edge=openingSegment(room,o);if(edge)windowPane(edge.start,edge.end,o,e,room.id);}
 }
 for(const wall of project.freeWalls??[])for(const o of wall.windows){const dx=wall.end.x-wall.start.x,dy=wall.end.y-wall.start.y,len=Math.hypot(dx,dy);if(len>0){const a={x:wall.start.x+dx/len*o.offset,y:wall.start.y+dy/len*o.offset},b={x:a.x+dx/len*o.width,y:a.y+dy/len*o.width};windowPane(a,b,o,elevation(wall.level),wall.id);}}
 for(const wall of getWallSegments(project)){
  const owner=project.rooms.find(r=>r.id===wall.roomId)??project.freeWalls?.find(r=>r.id===wall.roomId),surface=owner?.material??'plaster';
  const mesh=box(group,Math.hypot(wall.x2-wall.x1,wall.y2-wall.y1),wall.height,wall.thickness,(wall.x1+wall.x2)/2,elevation(wall.level)+wall.bottom+wall.height/2,(wall.y1+wall.y2)/2,surface==='brick'?'#e7c6b3':surface==='wood'?'#e3c8a6':'#fbf8f0',wall.roomId,surface);if(mesh)mesh.rotation.y=-Math.atan2(wall.y2-wall.y1,wall.x2-wall.x1);
 }
 for(const stair of project.stairs??[])for(const step of stairSteps(project,stair)){const mesh=box(group,step.width,step.height,step.depth,step.x,step.z+step.height/2,step.y,'#d5c5b2',stair.id,'concrete');if(mesh)mesh.rotation.y=-step.rotation*Math.PI/180;}
 for(const f of project.furniture){
  const g=new THREE.Group();g.position.set(f.x+f.width/2,elevation(f.level)+.035,f.y+f.depth/2);g.rotation.y=-f.rotation*Math.PI/180;group.add(g);
  const b=(w:number,h:number,d:number,x:number,y:number,z:number,color=f.color,surface?:Surface)=>box(g,w,h,d,x,y,z,color,f.id,surface);
  const {width:w,depth:d,height:h}=f;
  if(f.kind==='sofa'){b(w,h*.45,d,0,h*.3,0);b(w,h*.7,d*.16,0,h*.65,-d*.42);for(const sign of [-1,1])b(w*.1,h*.65,d,sign*w*.45,h*.45,0);for(const sign of [-1,1])b(w*.36,h*.12,d*.72,sign*w*.2,h*.58,d*.05,'#e0d2c0');}
  else if(f.kind==='bed'){b(w,h*.3,d,0,h*.15,0,'#786553','wood');b(w*.97,h*.35,d*.98,0,h*.475,0,'#ece5d9');b(w,h,d*.07,0,h*.5,-d*.465,f.color,'wood');for(const sign of [-1,1])b(w*.4,h*.15,d*.2,sign*w*.23,h*.72,-d*.32,'#fcfaf4');b(w*.98,h*.04,d*.55,0,h*.67,d*.2,f.color);}
  else if(f.kind==='table'){b(w,h*.1,d,0,h*.95,0,f.color,'wood');for(const x of [-.4,.4])for(const z of [-.4,.4])b(w*.065,h*.9,d*.065,w*x,h*.45,d*z,'#5c5148');}
  else if(f.kind==='tree'){b(w*.12,h*.62,d*.12,0,h*.31,0,'#79624d');const crown=new THREE.Mesh(new THREE.IcosahedronGeometry(1,1),material(f.color));crown.scale.set(w*.5,h*.38,d*.5);crown.position.y=h*.62;crown.userData={id:f.id,selectable:true};crown.castShadow=true;g.add(crown);}
  else if(f.kind==='car'){b(w,h*.45,d,0,h*.35,0);b(w*.85,h*.45,d*.55,0,h*.72,0,'#647982');for(const x of [-.46,.46])for(const z of [-.32,.32])b(w*.08,h*.24,d*.13,w*x,h*.16,d*z,'#333538');}
  else b(w,h,d,0,h/2,0);
 }
 // Batch static parts by selectable object and material. Geometry stays in world metres,
 // while a window frame no longer costs four separate draws on a phone.
 group.updateMatrixWorld(true);
 const batches=new Map<string,THREE.Mesh<THREE.BufferGeometry,THREE.MeshStandardMaterial>[]>();
 group.traverse(o=>{if(o instanceof THREE.Mesh&&o.material instanceof THREE.MeshStandardMaterial&&o.userData.selectable){const m=o.material,key=[o.userData.id,m.color.getHex(),m.map?.uuid,m.opacity,m.transparent,m.side,o.castShadow].join(':');if(!batches.has(key))batches.set(key,[]);batches.get(key)!.push(o);}});
 for(const meshes of batches.values()){if(meshes.length<2)continue;const geometries=meshes.map(mesh=>mesh.geometry.clone().applyMatrix4(mesh.matrixWorld)),merged=mergeGeometries(geometries);for(const g of geometries)g.dispose();if(!merged)continue;const first=meshes[0],mesh=new THREE.Mesh(merged,first.material);mesh.userData={...first.userData};mesh.castShadow=first.castShadow;mesh.receiveShadow=first.receiveShadow;for(const old of meshes){old.removeFromParent();old.geometry.dispose();if(old.material!==first.material)old.material.dispose();}group.add(mesh);}
 return group;
}

export function disposeModel(root:THREE.Object3D){const materials=new Set<THREE.Material>(),textures=new Set<THREE.Texture>();root.traverse(o=>{if(o instanceof THREE.Mesh||o instanceof THREE.LineSegments){o.geometry.dispose();for(const m of Array.isArray(o.material)?o.material:[o.material])materials.add(m);}});for(const m of materials){if(m instanceof THREE.MeshStandardMaterial)for(const t of [m.map,m.bumpMap,m.roughnessMap,m.normalMap])if(t)textures.add(t);m.dispose();}for(const t of textures)t.dispose();}

/** Compile geometry once for repeated collision queries (tour and walking). */
export function createWalkability(project:Project){
 const rooms=project.rooms.map(r=>({...r,polygon:roomPolygon(r),e:project.levels.find(l=>l.id===r.level)?.elevation??0}));
 const walls=getWallSegments(project).map(w=>({...w,e:project.levels.find(l=>l.id===w.level)?.elevation??0}));
 const stairs=(project.stairs??[]).map(s=>({...s,polygon:stairFootprint(s)}));
 return (x:number,z:number,eye:number)=>{
 const room=rooms.find(r=>eye>r.e&&eye<r.e+r.height&&pointInPolygon({x,y:z},r.polygon));if(!room)return false;
 const radius=.14,foot=room.e;
 if(stairs.some(s=>(s.toLevel===room.level||s.fromLevel===room.level)&&pointInPolygon({x,y:z},s.polygon)))return false;
 if(project.furniture.some(f=>{if(f.level!==room.level)return false;const angle=-f.rotation*Math.PI/180,dx=x-f.x-f.width/2,dz=z-f.y-f.depth/2;const lx=dx*Math.cos(angle)-dz*Math.sin(angle),lz=dx*Math.sin(angle)+dz*Math.cos(angle);return Math.abs(lx)<f.width/2+radius&&Math.abs(lz)<f.depth/2+radius;}))return false;
 return !walls.some(w=>{if(w.e+w.bottom>=eye+.16||w.e+w.bottom+w.height<=foot+.08)return false;const dx=w.x2-w.x1,dy=w.y2-w.y1,den=dx*dx+dy*dy,t=den?Math.max(0,Math.min(1,((x-w.x1)*dx+(z-w.y1)*dy)/den)):0;return Math.hypot(x-w.x1-t*dx,z-w.y1-t*dy)<w.thickness/2+radius;});
 };
}
export function canWalk(project:Project,x:number,z:number,eye:number){return createWalkability(project)(x,z,eye);}
