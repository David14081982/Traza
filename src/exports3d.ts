import {GLTFExporter} from 'three/examples/jsm/exporters/GLTFExporter.js';
import {buildArchitecturalModel,disposeModel} from './model3d';
import type {Project} from './engine';
export async function projectGLB(project:Project){const model=buildArchitecturalModel(project,{roofs:true,textures:true});try{const data=await new GLTFExporter().parseAsync(model,{binary:true,onlyVisible:true});if(!(data instanceof ArrayBuffer))throw Error('No se pudo generar el archivo GLB.');return data;}finally{disposeModel(model);}}
