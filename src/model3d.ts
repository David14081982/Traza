import * as THREE from 'three';
import {getWallSegments,type Project} from './engine';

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
 const maps=new Map<Surface,THREE.Texture>();
 const material=(color:string,surface?:Surface)=>{let map:THREE.Texture|undefined;if(textures&&surface){if(!maps.has(surface))maps.set(surface,texture(surface));map=maps.get(surface);}return new THREE.MeshStandardMaterial({color,map,roughness:surface==='wood'?.7:.92,metalness:0});};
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
 for(const room of project.rooms){
  const e=elevation(room.level);box(group,room.width,.06,room.depth,room.x+room.width/2,e,room.y+room.depth/2,room.color,room.id,'floor');
  if(roofs&&!/acceso común abierto|patio|exterior/i.test(room.name))box(group,room.width,.12,room.depth,room.x+room.width/2,e+room.height+.06,room.y+room.depth/2,'#ded7c9',room.id,'concrete');
  for(const o of room.windows){
   const horizontal=o.wall==='north'||o.wall==='south';const x=room.x+(horizontal?o.offset+o.width/2:o.wall==='east'?room.width:0),z=room.y+(horizontal?(o.wall==='south'?room.depth:0):o.offset+o.width/2);
   const pane=box(group,horizontal?o.width:.025,o.height,horizontal?.025:o.width,x,e+o.sill+o.height/2,z,'#a9ced5',room.id);
   if(pane){(pane.material as THREE.MeshStandardMaterial).transparent=true;(pane.material as THREE.MeshStandardMaterial).opacity=.28;pane.castShadow=false;}
   for(const sign of [-1,1])box(group,horizontal?.035:.07,o.height,horizontal?.07:.035,x+(horizontal?sign*(o.width/2-.017):0),e+o.sill+o.height/2,z+(horizontal?0:sign*(o.width/2-.017)),'#6c7470',room.id);
   for(const height of [o.sill+.02,o.sill+o.height-.02])box(group,horizontal?o.width:.07,.04,horizontal?.07:o.width,x,e+height,z,'#6c7470',room.id);
  }
 }
 for(const wall of getWallSegments(project)){
  const room=project.rooms.find(r=>r.id===wall.roomId);const surface=room?.material??'plaster';
  box(group,Math.max(wall.thickness,Math.abs(wall.x2-wall.x1)),wall.height,Math.max(wall.thickness,Math.abs(wall.y2-wall.y1)),(wall.x1+wall.x2)/2,elevation(wall.level)+wall.bottom+wall.height/2,(wall.y1+wall.y2)/2,surface==='brick'?'#e7c6b3':surface==='wood'?'#e3c8a6':'#fbf8f0',wall.roomId,surface);
 }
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
 return group;
}

export function disposeModel(root:THREE.Object3D){const materials=new Set<THREE.Material>(),textures=new Set<THREE.Texture>();root.traverse(o=>{if(o instanceof THREE.Mesh||o instanceof THREE.LineSegments){o.geometry.dispose();for(const m of Array.isArray(o.material)?o.material:[o.material])materials.add(m);}});for(const m of materials){if(m instanceof THREE.MeshStandardMaterial&&m.map)textures.add(m.map);m.dispose();}for(const t of textures)t.dispose();}

/** A walking camera cannot pass solid wall segments or leave the room footprint. */
export function canWalk(project:Project,x:number,z:number,eye:number){
 const room=project.rooms.find(r=>{const e=project.levels.find(l=>l.id===r.level)?.elevation??0;return eye>e&&eye<e+r.height&&x>=r.x&&x<=r.x+r.width&&z>=r.y&&z<=r.y+r.depth;});if(!room)return false;
 const radius=.14,foot=project.levels.find(l=>l.id===room.level)?.elevation??0;
 if(project.furniture.some(f=>{if(f.level!==room.level)return false;const angle=f.rotation*Math.PI/180,c=Math.abs(Math.cos(angle)),s=Math.abs(Math.sin(angle)),w=f.width*c+f.depth*s,d=f.width*s+f.depth*c;return Math.abs(x-f.x-f.width/2)<w/2+radius&&Math.abs(z-f.y-f.depth/2)<d/2+radius;}))return false;
 return !getWallSegments(project).some(w=>{const e=project.levels.find(l=>l.id===w.level)?.elevation??0;if(e+w.bottom>=eye+.16||e+w.bottom+w.height<=foot+.08)return false;return x>=Math.min(w.x1,w.x2)-w.thickness/2-radius&&x<=Math.max(w.x1,w.x2)+w.thickness/2+radius&&z>=Math.min(w.y1,w.y2)-w.thickness/2-radius&&z<=Math.max(w.y1,w.y2)+w.thickness/2+radius;});
}
