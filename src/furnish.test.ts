import {describe,it,expect} from 'vitest'
import {blankProject,defaultRoom,type Project,type Furniture} from './engine'
import {furnishProject} from './furnish'
import {polygonWithin,roomPolygon,polygonsOverlap,wallFootprint,stairFootprint} from './architecture'
const project=(name='Recámara',width=5,depth=5):Project=>{const p=blankProject({name:'Casa',category:'house',width:20,depth:20,description:''});p.rooms=[{...defaultRoom(),id:'room',name,width,depth,doors:[{id:'door',wall:'south',offset:width/2-.45,width:.9,height:2.1,sill:0}],windows:[]}];return p}
const footprint=(f:Furniture)=>stairFootprint({...f,fromLevel:f.level,toLevel:f.level+1,steps:16})
describe('explicit bounded furniture proposal',()=>{
 it('uses real catalog dimensions, returns a separate project and is deterministic and idempotent',()=>{
  const p=project(),before=JSON.stringify(p),first=furnishProject(p),second=furnishProject(p)
  expect(first.added).toBe(1);expect(JSON.stringify(p)).toBe(before);expect(first).toEqual(second)
  const f=first.project.furniture[0];expect(f.kind).toBe('bed');expect(f.width).toBeGreaterThanOrEqual(1.35);expect(f.depth).toBeGreaterThanOrEqual(1.9)
  expect(first.project.rooms).toBe(p.rooms);expect(polygonWithin(footprint(f),roomPolygon(p.rooms[0]))).toBe(true)
  const again=furnishProject(first.project);expect(again.added).toBe(0);expect(again.project).toBe(first.project)
 })
 it.each([['Sala','sofa',1.8,.85],['Comedor','table',1.2,.8],['Oficina','table',1.2,.6],['Cocina','block',1.8,.6]] as const)('selects %s without miniaturizing', (name,kind,width,depth)=>{
  const result=furnishProject(project(name));expect(result.added).toBe(1);expect(result.project.furniture[0]).toMatchObject({kind,width,depth})
 })
 it('does not miniaturize into tiny rooms or invent an entrance',()=>{
  const tiny=project('Recámara',1.4,2.1);expect(furnishProject(tiny).added).toBe(0)
  const closed=project();closed.rooms[0].doors=[];const skipped=furnishProject(closed);expect(skipped.added).toBe(0);expect(skipped.skipped.join()).toMatch(/puerta/)
  const narrow=project();narrow.rooms[0].doors[0].width=.6;expect(furnishProject(narrow).added).toBe(0)
 })
 it('checks the true concave polygon instead of its bounding box',()=>{
  const p=project();p.rooms[0]={...p.rooms[0],vertices:[{x:0,y:0},{x:5,y:0},{x:5,y:1},{x:1,y:1},{x:1,y:5},{x:0,y:5}],doors:[{...p.rooms[0].doors[0],edge:0,offset:.1,width:.8}]}
  const result=furnishProject(p);expect(result.added).toBe(0)
 })
 it('furnishes a sufficiently wide L-shaped room inside its actual contour',()=>{
  const p=project('Recámara',6,6);p.rooms[0]={...p.rooms[0],vertices:[{x:0,y:0},{x:6,y:0},{x:6,y:3},{x:3,y:3},{x:3,y:6},{x:0,y:6}],doors:[{...p.rooms[0].doors[0],edge:4,offset:1,width:.9}]}
  const result=furnishProject(p);expect(result.added).toBe(1);expect(polygonWithin(footprint(result.project.furniture[0]),roomPolygon(p.rooms[0]))).toBe(true)
 })
 it('keeps complete door swing envelopes and windows clear',()=>{
  const p=project();p.rooms[0].windows=[{id:'window',wall:'north',offset:1.5,width:2,height:1,sill:1}]
  const result=furnishProject(p);expect(result.added).toBe(1)
  const f=footprint(result.project.furniture[0]);expect(polygonsOverlap(f,wallFootprint({x:2.05,y:5},{x:2.95,y:5},2,.12))).toBe(false)
  expect(polygonsOverlap(f,wallFootprint({x:1.5,y:0},{x:3.5,y:0},.8,.12))).toBe(false)
 })
 it('avoids rotated existing furniture, free walls, and both stair levels',()=>{
  const p=project('Recámara',8,8);const old:Furniture={id:'old',name:'Existente',x:.2,y:.2,width:2,depth:1,height:.8,level:0,rotation:35,color:'#cccccc',kind:'table'};p.furniture=[old]
  p.freeWalls=[{id:'wall',name:'Muro',start:{x:3.5,y:0},end:{x:3.5,y:2.8},height:2.8,thickness:.2,level:0,color:'#cccccc',doors:[],windows:[]}]
  p.levels.push({id:1,name:'Alta',elevation:3});p.stairs=[{id:'stairs',name:'Escalera',x:.2,y:3,width:1,depth:1.5,rotation:0,fromLevel:0,toLevel:1,steps:16}]
  const result=furnishProject(p);expect(result.added).toBe(1);expect(result.project.furniture[0]).toEqual(old)
  for(const f of result.project.furniture.slice(1)){const shape=footprint(f);expect(polygonsOverlap(shape,footprint(old))).toBe(false);expect(polygonsOverlap(shape,wallFootprint(p.freeWalls[0].start,p.freeWalls[0].end,.2))).toBe(false);expect(polygonsOverlap(shape,stairFootprint(p.stairs[0]))).toBe(false)}
  const blocked=project();blocked.furniture=[{...old,x:0,y:0,width:5,depth:5,rotation:0}];expect(furnishProject(blocked).added).toBe(0)
 })
 it('preserves a direct 0.80m route instead of placing across a narrow partition gap',()=>{
  const p=project('Cocina',4,4);p.freeWalls=[{id:'partition',name:'División',start:{x:0,y:2},end:{x:4,y:2},height:2.8,thickness:.15,level:0,color:'#cccccc',doors:[],windows:[]}]
  const result=furnishProject(p)
  for(const f of result.project.furniture)expect(Math.min(...footprint(f).map(point=>point.y))).toBeGreaterThan(2)
 })
 it('skips unsupported uses and bounds large-model work',()=>{
  expect(furnishProject(project('Baño')).added).toBe(0)
  const p=project();p.rooms=Array.from({length:121},(_,i)=>({...p.rooms[0],id:`room-${i}`}));const result=furnishProject(p);expect(result.added).toBe(0);expect(result.project).toBe(p);expect(result.skipped.join()).toMatch(/límite/)
 })
})
