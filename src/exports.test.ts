import {describe,it,expect} from 'vitest';
import {mkdir,writeFile} from 'node:fs/promises';
import {blankProject,defaultRoom,type Project} from './engine';
import {roomFromPolygon,openingSegment} from './architecture';
import {planPrimitives,projectDXF,projectPDF,projectSVG,surfaceCSV,surfaceSchedule,validationReport} from './exports';

function fixture():Project{
 const project=blankProject({name:'Casa patio · revisión técnica',category:'Casa',width:16,depth:18,description:'Geometría de prueba, sin autorización de obra.'});
 project.plot.vertices=[{x:0,y:0},{x:16,y:0},{x:16,y:16},{x:10,y:18},{x:0,y:18}];
 project.levels.push({id:1,name:'Planta alta',elevation:3});
 const l=roomFromPolygon({...defaultRoom(1,1),id:'room-l',name:'Estancia en L',doors:[],windows:[]},[{x:1,y:1},{x:7,y:1},{x:7,y:3},{x:3,y:3},{x:3,y:7},{x:1,y:7}]);
 l.doors=[{id:'door',wall:'north',edge:0,offset:1,width:.9,height:2.1,sill:0}];
 l.windows=[{id:'window',wall:'east',edge:1,offset:.2,width:1,height:1.1,sill:1}];
 project.rooms=[l,{...defaultRoom(8,1,1),id:'upper',name:'Recámara superior',width:3,depth:4}];
 project.freeWalls=[{id:'diagonal',name:'Muro libre diagonal',start:{x:9,y:8},end:{x:13,y:12},height:2.8,thickness:.2,level:0,color:'#ddcbbb',doors:[],windows:[{id:'free-window',wall:'north',offset:1,width:1,height:1,sill:1}]}];
 project.stairs=[{id:'stairs',name:'Escalera',x:1,y:9,width:1.2,depth:4,rotation:0,fromLevel:0,toLevel:1,steps:18}];
 project.furniture=[{id:'furniture',name:'Mesa rotada',x:8,y:7,width:2,depth:1,height:.8,rotation:30,level:0,color:'#bbaa99',kind:'table'}];
 project.siteFeatures=[{id:'patio',name:'Patio',kind:'courtyard',x:4,y:8,width:3,depth:5,level:0}];
 return project;
}

describe('professional exports from the central model',()=>{
 it('uses real polygon area and actual edges, keeping levels separate',()=>{
  const project=fixture(),schedule=surfaceSchedule(project);
  expect(schedule.plotArea).toBe(282);
  expect(schedule.spaces[0].area).toBe(20);
  expect(schedule.spaces[0].sides).toEqual([6,2,4,4,2,6]);
  expect(schedule.totalSpaceArea).toBe(32);
  expect(schedule.levels.map(l=>l.spaceArea)).toEqual([20,12]);
  expect(surfaceCSV(project)).toContain('"20.0000"');
  expect(surfaceCSV(project)).toContain('"6.0000 / 2.0000 / 4.0000 / 4.0000 / 2.0000 / 6.0000"');
 });
 it('includes diagonal walls, polygon openings, rotated furniture, stairs and actual terrain dimensions',()=>{
  const project=fixture(),items=planPrimitives(project,0);
  const door=openingSegment(project.rooms[0],project.rooms[0].doors[0])!;
  expect(items.some(p=>p.kind==='path'&&p.layer==='PUERTAS'&&p.points[0].x===door.start.x&&p.points[1].x===door.end.x)).toBe(true);
  expect(items.some(p=>p.kind==='path'&&p.layer==='MUROS'&&p.points[0].x!==p.points[1].x&&p.points[0].y!==p.points[1].y)).toBe(true);
  expect(items.filter(p=>p.layer==='ESCALERAS'&&p.kind==='path')).toHaveLength(19);
  expect(items.filter(p=>p.layer==='COTAS'&&p.kind==='text').map(p=>p.kind==='text'?p.text:'')).toContain('6.32 m');
  expect(items.filter(p=>p.layer==='ESPACIOS')).toHaveLength(1);
  expect(planPrimitives(project,1).filter(p=>p.layer==='ESPACIOS')).toHaveLength(1);
  const furniture=items.find(p=>p.layer==='MOBILIARIO');
  expect(furniture?.kind==='path'&&furniture.points[0].y!==furniture.points[1].y).toBe(true);
 });
 it('exports standalone SVG without UI dependencies or unescaped text',()=>{
  const project=fixture();project.name='<script>alert("x")</script>';
  const svg=projectSVG(project,0);
  expect(svg).toContain('&lt;script&gt;');expect(svg).not.toContain('<script>');
  expect(svg).toContain('data-layer="ESCALERAS"');expect(svg).toContain('data-layer="MUROS"');
  expect(svg).not.toMatch(/NaN|Infinity|undefined/);
 });
 it('writes metric CAD layers, polygon contours, wall footprints and level elevations',()=>{
  const dxf=projectDXF(fixture()),lines=dxf.trim().split('\r\n');
  expect(lines.length%2).toBe(0);
  const pairs=Array.from({length:lines.length/2},(_,i)=>[Number(lines[i*2]),lines[i*2+1]] as const);
  expect(pairs.some(([code,value],i)=>code===9&&value==='$INSUNITS'&&pairs[i+1][1]==='6')).toBe(true);
  expect(dxf).toContain('N0_ESCALERAS');expect(dxf).toContain('N1_ESPACIOS');expect(dxf).toContain('N0_MUROS');
  const entities:{type:string;data:(readonly[number,string])[]}[]=[];
  for(const pair of pairs){if(pair[0]===0)entities.push({type:pair[1],data:[]});else entities.at(-1)?.data.push(pair);}
  const room=entities.find(e=>e.type==='LWPOLYLINE'&&e.data.some(([c,v])=>c===8&&v==='N0_ESPACIOS'))!;
  expect(room.data.filter(([c])=>c===10).map(([,v])=>+v)).toEqual([1,7,7,3,3,1]);
  expect(room.data.filter(([c])=>c===20).map(([,v])=>+v)).toEqual([-1,-1,-3,-3,-7,-7]);
  expect(entities.some(e=>e.type==='LWPOLYLINE'&&e.data.some(([c,v])=>c===8&&v==='N0_MUROS')&&e.data.some(([c,v])=>c===90&&v==='4'))).toBe(true);
  const upper=entities.find(e=>e.type==='LWPOLYLINE'&&e.data.some(([c,v])=>c===8&&v==='N1_ESPACIOS'))!;
  expect(upper.data).toContainEqual([38,'3']);
  expect(dxf.endsWith('0\r\nEOF\r\n')).toBe(true);
 });
 it('produces a real multi-page PDF with real model reports and inspectable artifacts',async()=>{
  const project=fixture(),pdf=await projectPDF(project),bytes=Buffer.from(pdf);
  expect(bytes.subarray(0,5).toString()).toBe('%PDF-');
  expect((bytes.toString('latin1').match(/\/Type \/Page\b/g)??[]).length).toBeGreaterThanOrEqual(3);
  const report=validationReport(project);expect(report.regulations.some(r=>r.status==='unknown')).toBe(true);
  expect(report.surfaces.spaces[0].area).toBe(20);
  await mkdir('artifacts/export-review',{recursive:true});
  await Promise.all([writeFile('artifacts/export-review/planos.pdf',bytes),writeFile('artifacts/export-review/planta.svg',projectSVG(project)),writeFile('artifacts/export-review/modelo.dxf',projectDXF(project)),writeFile('artifacts/export-review/superficies.csv',surfaceCSV(project))]);
 },30_000);
});
