import {openDB} from 'idb';
import {parseProject,type Project} from './engine';
const db = () => openDB('traza-local',1,{upgrade(db){db.createObjectStore('projects',{keyPath:'id'});db.createObjectStore('versions',{keyPath:'key'});db.createObjectStore('settings');}});
export async function saveProject(project:Project){const d=await db();const tx=d.transaction(['projects','versions'],'readwrite');await tx.objectStore('projects').put(project);await tx.objectStore('versions').put({key:project.id+':'+project.updatedAt,project});await tx.done;const all=await d.getAll('versions');const old=all.filter(v=>v.project.id===project.id).sort((a,b)=>b.key.localeCompare(a.key)).slice(30);for(const v of old)await d.delete('versions',v.key);}
export async function listProjects():Promise<Project[]>{const rows=await(await db()).getAll('projects');return rows.map(parseProject).sort((a,b)=>b.updatedAt.localeCompare(a.updatedAt));}
export async function loadProject(id:string):Promise<Project|undefined>{const p=await(await db()).get('projects',id);return p?parseProject(p):undefined;}
export async function removeProject(id:string){const d=await db();const tx=d.transaction(['projects','versions'],'readwrite');await tx.objectStore('projects').delete(id);const all=await tx.objectStore('versions').getAll();for(const v of all)if(v.project.id===id)await tx.objectStore('versions').delete(v.key);await tx.done;}
export async function projectVersions(id:string):Promise<Project[]>{const rows=await(await db()).getAll('versions');return rows.filter(v=>v.project.id===id).map(v=>parseProject(v.project)).sort((a,b)=>b.updatedAt.localeCompare(a.updatedAt));}
export async function getSetting<T>(key:string,fallback:T):Promise<T>{return (await(await db()).get('settings',key))??fallback;}
export async function setSetting(key:string,value:unknown){await(await db()).put('settings',value,key);}
