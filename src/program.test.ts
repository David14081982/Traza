import {describe,it,expect} from 'vitest';
import {solveProgram,type ArchitecturalProgram} from './program';
import {validateProject,rectangleInPolygon,plotBoundary} from './engine';
const input={name:'Taller y oficinas',category:'Programa',width:14,depth:18,description:'Taller, oficina, archivo y sanitario'};
const program:ArchitecturalProgram={lot:{width:14,depth:18},rooms:[{name:'Taller',width:4,depth:5,count:1,dimensionsConfirmed:true},{name:'Oficina',width:3,depth:3,count:2,dimensionsConfirmed:true},{name:'Archivo',width:2,depth:2,count:1,dimensionsConfirmed:true},{name:'Sanitario',width:1.8,depth:2.2,count:1,dimensionsConfirmed:true}],notes:['Taller requiere revisión de ventilación según actividad.'],missingMeasurements:[]};
describe('measured arbitrary architectural programs',()=>{
 it('includes every requested space, preserves metric dimensions and connects every door',()=>{
  const alternatives=solveProgram(input,program);expect(alternatives).toHaveLength(3);
  for(const {project:p} of alternatives){expect(p.rooms).toHaveLength(6);expect(p.rooms.filter(r=>r.name.startsWith('Oficina'))).toHaveLength(2);expect(p.rooms.find(r=>r.name==='Taller')!.width*p.rooms.find(r=>r.name==='Taller')!.depth).toBe(20);expect(validateProject(p).filter(i=>i.severity==='error')).toEqual([]);expect(p.notes).toContain(program.notes[0]);}
 });
 it('rejects missing/ambiguous dimensions and all-or-nothing impossible programs',()=>{
  expect(()=>solveProgram(input,{...program,rooms:[{...program.rooms[0],dimensionsConfirmed:false}]})).toThrow(/Confirma/);
  expect(solveProgram({...input,width:3,depth:3},program)).toEqual([]);
 });
 it('tests actual concave parcel rather than its bounding box',()=>{
  const boundary=[{x:0,y:0},{x:14,y:0},{x:14,y:8},{x:8,y:8},{x:8,y:18},{x:0,y:18}];
  const alternatives=solveProgram({...input,boundary},program);expect(alternatives.length).toBeGreaterThan(0);
  for(const a of alternatives)expect(a.project.rooms.every(r=>rectangleInPolygon(r,plotBoundary(a.project.plot),.06))).toBe(true);
 });
});
