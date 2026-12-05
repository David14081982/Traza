import {Buffer} from 'node:buffer';
import {createHash} from 'node:crypto';

const fail=(status,message)=>Object.assign(new Error(message),{status});
export function imageConfiguration(env,base) {
 const positive=name=>Number.isFinite(Number(env[name]))&&Number(env[name])>0?Number(env[name]):null;
 const estimate=positive('OPENAI_IMAGE_COST_CEILING_USD'),limit=positive('OPENAI_IMAGE_MAX_COST_USD');
 const maximumMicros=estimate===null?null:Math.ceil(estimate*1000000);
 const model=env.OPENAI_IMAGE_MODEL||'';
 const configured=Boolean(base.auth&&base.serviceKey&&base.openaiKey&&model&&/^gpt-image-[a-z0-9.-]+$/.test(model)&&Number.isSafeInteger(maximumMicros)&&maximumMicros>0&&maximumMicros<=1000000000000&&limit&&estimate<=limit&&base.dailyMicros);
 return {model,maximumMicros,configured,enabled:configured&&base.commercial&&env.ENABLE_PAID_AI==='true'&&env.ENABLE_IMAGE_ENHANCEMENT==='true',credits:15,estimatedCostUsd:configured?estimate:null};
}

export function pngData(value,maxBytes=4*1024*1024) {
 if(typeof value!=='string'||value.length>Math.ceil(maxBytes*4/3)+32||!/^data:image\/png;base64,[A-Za-z0-9+/]+={0,2}$/.test(value))throw fail(400,'Usa una captura PNG local de hasta 4 MB.');
 const bytes=Buffer.from(value.split(',')[1],'base64');
 if(bytes.length<24||bytes.length>maxBytes||!bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))||bytes.toString('ascii',12,16)!=='IHDR')throw fail(400,'La captura PNG no es válida.');
 const width=bytes.readUInt32BE(16),height=bytes.readUInt32BE(20);
 if(width<1||height<1||width>4096||height>4096||width*height>16777216)throw fail(400,'La captura supera las dimensiones permitidas.');
 return {width,height};
}

async function limitedJson(response) {
 const reader=response.body?.getReader();if(!reader)throw fail(502,'El proveedor no devolvió una imagen.');
 const chunks=[];let size=0;
 try {while(true){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>12*1024*1024)throw fail(502,'La imagen generada supera el tamaño permitido.');chunks.push(value);}}
 catch(error){await reader.cancel().catch(()=>{});throw error;}
 try{return JSON.parse(Buffer.concat(chunks).toString('utf8'));}catch{throw fail(502,'Respuesta de imagen ilegible.');}
}

/** Only produces a separate bitmap. It never receives, modifies or persists Project geometry. */
export function createImageEnhancement(config,commercial,fetchImpl) {
 return async(user,input)=>{
  const settings=config.imageEnhancement;
  if(!settings.enabled)throw fail(503,'La mejora de imagen está desactivada.');
  const fields=['imageDataUrl','sourceSignature','prompt','operationId','confirmCost'];
  if(Object.keys(input).some(key=>!fields.includes(key))||input.confirmCost!==true)throw fail(400,'Confirma el envío de la captura y la generación de la imagen.');
  if(typeof input.sourceSignature!=='string'||!/^[a-f0-9]{64}$/.test(input.sourceSignature)||typeof input.operationId!=='string'||!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(input.operationId))throw fail(400,'La firma del proyecto o la operación no es válida.');
  if(typeof input.prompt!=='string'||input.prompt.trim().length<3||input.prompt.length>2000)throw fail(400,'Describe materiales e iluminación entre 3 y 2000 caracteres.');
  const dimensions=pngData(input.imageDataUrl);
  const size=dimensions.width>dimensions.height*1.2?'1536x1024':dimensions.height>dimensions.width*1.2?'1024x1536':'1024x1024';
  const hash=createHash('sha256').update(JSON.stringify({kind:'render',model:settings.model,size,quality:'high',image:input.imageDataUrl,signature:input.sourceSignature,prompt:input.prompt})).digest('hex');
  const identity={p_user:user.id,p_operation:input.operationId};let creditsHeld=false,moneyHeld=false,providerCalled=false;
  try {
   const credits=await commercial.rpc('reserve_credits',{...identity,p_kind:'render',p_hash:hash});
   if(credits.replayed){if(credits.status==='captured'&&credits.result)return credits.result;throw fail(409,'Esta operación ya está en curso o terminó. No se generó otra imagen.');}
   if(credits.status!=='held')throw fail(409,'No se pudo reservar el consumo.');creditsHeld=true;
   const money=await commercial.rpc('reserve_ai_budget',{...identity,p_hash:hash,p_max_micros:settings.maximumMicros,p_daily_micros:config.dailyMicros});
   if(money.status==='exhausted')throw fail(429,'Se agotó el presupuesto diario de IA. No se llamó al proveedor.');
   if(money.replayed||money.status!=='held')throw fail(409,'El presupuesto de esta operación ya fue procesado.');moneyHeld=true;
   providerCalled=true;
   const response=await fetchImpl('https://api.openai.com/v1/images/edits',{method:'POST',redirect:'error',signal:AbortSignal.timeout(60000),headers:{Authorization:`Bearer ${config.openaiKey}`,'Content-Type':'application/json'},body:JSON.stringify({model:settings.model,images:[{image_url:input.imageDataUrl}],n:1,size,quality:'high',output_format:'png',prompt:'Architectural presentation image. Keep the source camera, building outline, all walls, doors, windows, rooms and furniture locations exactly as shown. Only improve lighting, surface materials and realism. Never add or remove architecture. The output is illustrative and will be compared against the source. Requested visual treatment: '+input.prompt})});
   if(!response.ok)throw fail(502,'El proveedor no completó la imagen. El proyecto sigue intacto.');
   const result=await limitedJson(response),imageDataUrl=`data:image/png;base64,${result.data?.[0]?.b64_json||''}`;
   try {pngData(imageDataUrl,8*1024*1024);}catch{throw fail(502,'La imagen devuelta no es un PNG válido o supera el límite.');}
   if(!Array.isArray(result.data)||result.data.length!==1)throw fail(502,'El proveedor devolvió un resultado inesperado.');
   const output={imageDataUrl,sourceSignature:input.sourceSignature,source:'openai',geometryModified:false,geometryVerified:false,credits:config.freeAccess?0:15,estimatedCostUsd:settings.maximumMicros/1000000};
   await commercial.rpc('settle_ai_budget',{...identity,p_estimated_micros:settings.maximumMicros,p_basis:'image edit: configured conservative all-inclusive estimate'});moneyHeld=false;
   const captured=await commercial.rpc('settle_credits',{...identity,p_capture:true,p_result:output});
   if(captured.status!=='captured')throw fail(409,'La reserva expiró antes de confirmar la imagen.');creditsHeld=false;
   return output;
  } catch(error) {
   if(moneyHeld)try{await commercial.rpc('settle_ai_budget',{...identity,p_estimated_micros:providerCalled?settings.maximumMicros:null,p_basis:providerCalled?'image failed: configured conservative estimate':'provider not called: reservation released'});}catch{/* Expiry conservatively counts the maximum. */}
   if(creditsHeld)try{await commercial.rpc('settle_credits',{...identity,p_capture:false,p_result:null});}catch{/* Credit hold expires independently. */}
   throw error;
  }
 };
}
