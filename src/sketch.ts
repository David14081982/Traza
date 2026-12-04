export type PixelPoint = {x:number;y:number};
export type PreparedImage = {dataUrl:string;widthPx:number;heightPx:number};
export function calibrate(a:PixelPoint,b:PixelPoint,meters:number){
  const pixels=Math.hypot(b.x-a.x,b.y-a.y);
  if(![a.x,a.y,b.x,b.y,meters].every(Number.isFinite)||pixels<10||meters<=0||meters>1000)throw new Error('Marca dos puntos separados al menos 10 píxeles e indica una longitud real entre 0 y 1000 m.');
  return meters/pixels;
}
export function tracedRectangle(a:PixelPoint,b:PixelPoint,origin:PixelPoint,scale:number){
  if(![a.x,a.y,b.x,b.y,origin.x,origin.y,scale].every(Number.isFinite)||scale<=0)throw new Error('La escala o las coordenadas no son válidas.');
  const round=(v:number)=>Math.round(v*100)/100;
  const result={x:round((Math.min(a.x,b.x)-origin.x)*scale),y:round((Math.min(a.y,b.y)-origin.y)*scale),width:round(Math.abs(b.x-a.x)*scale),depth:round(Math.abs(b.y-a.y)*scale)};
  if(result.width<.2||result.depth<.2)throw new Error('Traza un espacio de al menos 20 cm por lado.');
  return result;
}
/** Decode and redraw a user-selected raster locally. No image leaves this device. */
export async function prepareImage(file:File):Promise<PreparedImage>{
  if(!['image/jpeg','image/png','image/webp'].includes(file.type))throw new Error('Selecciona una imagen JPEG, PNG o WebP.');
  if(file.size>8*1024*1024)throw new Error('La imagen supera 8 MB.');
  const url=URL.createObjectURL(file);
  try{
    const img=new Image();img.src=url;await img.decode();
    if(img.naturalWidth*img.naturalHeight>40_000_000)throw new Error('La imagen es demasiado grande. Usa una foto de hasta 40 megapíxeles.');
    const factor=Math.min(1,1600/Math.max(img.naturalWidth,img.naturalHeight));
    const canvas=document.createElement('canvas');canvas.width=Math.max(1,Math.round(img.naturalWidth*factor));canvas.height=Math.max(1,Math.round(img.naturalHeight*factor));
    const ctx=canvas.getContext('2d');if(!ctx)throw new Error('No se pudo preparar la imagen.');
    ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(img,0,0,canvas.width,canvas.height);
    const dataUrl=canvas.toDataURL('image/jpeg',.88);
    if(dataUrl.length>4*1024*1024)throw new Error('La imagen preparada supera el límite de guardado. Usa una foto más pequeña.');
    return {dataUrl,widthPx:canvas.width,heightPx:canvas.height};
  }catch(e){if(e instanceof DOMException)throw new Error('No se pudo leer esa imagen. Prueba otra foto JPEG, PNG o WebP.');throw e;}
  finally{URL.revokeObjectURL(url);}
}
