import {publicUrl} from './urls';
import * as THREE from 'three';
import {RGBELoader} from 'three/examples/jsm/loaders/RGBELoader.js';

/** CC0 studio lighting, loaded only in detailed mode. No change to project geometry. */
export function loadStudioEnvironment(renderer:THREE.WebGLRenderer,scene:THREE.Scene,onReady:()=>void){
 let disposed=false,target:THREE.WebGLRenderTarget|undefined;
 const controller=new AbortController();
 void (async()=>{
  let source:THREE.DataTexture|undefined,generator:THREE.PMREMGenerator|undefined;
  try{
   const response=await fetch(publicUrl('assets/3d/studio_small_09_1k.hdr'),{signal:controller.signal});
   if(!response.ok)throw new Error('Environment unavailable');
   const buffer=await response.arrayBuffer();if(disposed)return;
   const data=new RGBELoader().parse(buffer);
   source=new THREE.DataTexture(data.data,data.width,data.height,THREE.RGBAFormat,data.type);
   source.colorSpace=THREE.LinearSRGBColorSpace;source.mapping=THREE.EquirectangularReflectionMapping;
   source.minFilter=THREE.LinearFilter;source.magFilter=THREE.LinearFilter;source.generateMipmaps=false;source.flipY=true;source.needsUpdate=true;
   generator=new THREE.PMREMGenerator(renderer);target=generator.fromEquirectangular(source);
   scene.environment=target.texture;scene.environmentIntensity=.6;onReady();
  }catch{ /* Local lights remain usable offline or on limited GPUs. */ }
  finally{source?.dispose();generator?.dispose();}
 })();
 return()=>{disposed=true;controller.abort();scene.environment=null;target?.dispose();};
}
