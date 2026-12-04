import {parseProject,type Project} from './engine'

function canonical(value:unknown):string {
 if(Array.isArray(value))return '['+value.map(canonical).join(',')+']'
 if(value&&typeof value==='object')return '{'+Object.entries(value).filter(([,v])=>v!==undefined).sort(([a],[b])=>a.localeCompare(b)).map(([k,v])=>JSON.stringify(k)+':'+canonical(v)).join(',')+'}'
 return JSON.stringify(value)
}
/** Covers all render geometry/materials, including optional polygon walls and stairs. */
export async function geometrySignature(project:Project):Promise<string> {
 const p=parseProject(project)
 const geometry={plot:p.plot,levels:p.levels,rooms:p.rooms,furniture:p.furniture,siteFeatures:p.siteFeatures||[],freeWalls:p.freeWalls||[],stairs:p.stairs||[]}
 const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(canonical(geometry)))
 return Array.from(new Uint8Array(hash),byte=>byte.toString(16).padStart(2,'0')).join('')
}
export type EnhancedImage={imageDataUrl:string;sourceSignature:string;source:'openai';geometryModified:false;geometryVerified:false;credits:0|15;estimatedCostUsd:number}
export function validateEnhancedImage(value:unknown,signature:string):EnhancedImage {
 const data=value as Partial<EnhancedImage>|null
 if(!data||data.source!=='openai'||data.sourceSignature!==signature||data.geometryModified!==false||data.geometryVerified!==false||![0,15].includes(data.credits??-1)||!Number.isFinite(data.estimatedCostUsd)||Number(data.estimatedCostUsd)<=0||typeof data.imageDataUrl!=='string'||data.imageDataUrl.length>12*1024*1024||!/^data:image\/png;base64,iVBORw0KGgo[A-Za-z0-9+/]*={0,2}$/.test(data.imageDataUrl))throw new Error('La imagen recibida no corresponde a esta captura del proyecto.')
 return data as EnhancedImage
}
