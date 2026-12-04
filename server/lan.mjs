import http from 'node:http';
import https from 'node:https';
import {networkInterfaces} from 'node:os';
import {readFile,stat,realpath,mkdir,chmod} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {X509Certificate} from 'node:crypto';
import {execFileSync} from 'node:child_process';

const workspace=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
export function privateIPv4(value){const p=String(value).replace(/^::ffff:/,'').split('.').map(Number);return p.length===4&&p.every(n=>Number.isInteger(n)&&n>=0&&n<=255)&&(p[0]===10||p[0]===192&&p[1]===168||p[0]===172&&p[1]>=16&&p[1]<=31);}
export function selectLANAddress(requested,interfaces=networkInterfaces()){
 const choices=Object.entries(interfaces).flatMap(([name,entries])=>(entries??[]).filter(e=>e.family==='IPv4'&&!e.internal&&privateIPv4(e.address)).map(e=>({name,address:e.address}))).sort((a,b)=>Number(/virtual|vethernet|docker|wsl/i.test(a.name))-Number(/virtual|vethernet|docker|wsl/i.test(b.name)));
 if(requested){if(!privateIPv4(requested)||!choices.some(c=>c.address===requested))throw Error('TRAZA_LAN_HOST debe ser una IPv4 privada de este equipo.');return requested;}
 if(!choices.length)throw Error('No hay una interfaz IPv4 privada disponible. Conecta el equipo a tu red local.');
 return choices[0].address;
}
async function certificate(host){
 const dir=path.join(workspace,'artifacts','lan-cert',host),keyFile=path.join(dir,'private-key.pem'),certFile=path.join(dir,'certificate.pem');
  try{const [key,cert]=await Promise.all([readFile(keyFile),readFile(certFile)]),parsed=new X509Certificate(cert);if(!parsed.ca&&parsed.checkIP(host)&&Date.parse(parsed.validTo)>Date.now()+86_400_000)return {key,cert,fingerprint:parsed.fingerprint256};}catch{}
 await mkdir(dir,{recursive:true,mode:0o700});
 const candidates=[process.env.OPENSSL_BIN,'openssl',...(process.platform==='win32'?['C:/Program Files/Git/usr/bin/openssl.exe']:[])].filter(Boolean);
 let openssl;
 for(const candidate of candidates){try{execFileSync(candidate,['version'],{stdio:'pipe',windowsHide:true});openssl=candidate;break;}catch{}}
 if(!openssl)throw Error('OpenSSL no está disponible. Define OPENSSL_BIN para generar el certificado local sin instalar confianza global.');
 execFileSync(openssl,['req','-x509','-newkey','rsa:2048','-nodes','-sha256','-days','30','-subj',`/CN=TRAZA LAN ${host}`,'-addext',`subjectAltName=IP:${host}`,'-addext','basicConstraints=critical,CA:FALSE','-addext','keyUsage=critical,digitalSignature,keyEncipherment','-addext','extendedKeyUsage=serverAuth','-keyout',keyFile,'-out',certFile],{stdio:'pipe',windowsHide:true});
 await chmod(keyFile,0o600);
 const [key,cert]=await Promise.all([readFile(keyFile),readFile(certFile)]);
 return {key,cert,fingerprint:new X509Certificate(cert).fingerprint256};
}
const mime={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json','.webmanifest':'application/manifest+json','.svg':'image/svg+xml','.png':'image/png','.webp':'image/webp','.jpg':'image/jpeg','.woff2':'font/woff2','.ico':'image/x-icon'};
const reply=(res,status,message)=>{res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});res.end(JSON.stringify({error:message}));};

/** No filesystem outside dist and no forwarding of client-selected upstreams. */
export function lanHandler({dist=path.join(workspace,'dist'),origin,apiPort=8787,apiOrigin='http://localhost:5173',allowAPI=true}){
 const accepted=new URL(origin),backend=new URL(apiOrigin);
 if(!['localhost','127.0.0.1','[::1]'].includes(backend.hostname)||!['http:','https:'].includes(backend.protocol)||backend.username||backend.password||backend.pathname!=='/'||backend.search||backend.hash)throw Error('El origen del backend LAN debe ser loopback exacto.');
 if(!Number.isInteger(apiPort)||apiPort<1||apiPort>65535)throw Error('Puerto API inválido.');
 return async(req,res)=>{
  res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Referrer-Policy','same-origin');res.setHeader('X-Frame-Options','DENY');
  const remote=req.socket.remoteAddress?.replace(/^::ffff:/,'');
  if(!privateIPv4(remote)&&remote!=='127.0.0.1'&&remote!=='::1')return reply(res,403,'Solo red local.');
  if(req.headers.host!==accepted.host)return reply(res,403,'Host no permitido.');
  if(req.headers.origin&&req.headers.origin!==accepted.origin)return reply(res,403,'Origen no permitido.');
  try{
   const raw=(req.url??'/').split('?')[0],decoded=decodeURIComponent(raw);
   if(decoded.includes('\\')||decoded.includes('\0')||decoded.split('/').some(part=>part.startsWith('.')))return reply(res,404,'No encontrado.');
   const url=new URL(req.url,accepted);
   if(url.pathname.startsWith('/api/')){
    if(!allowAPI)return reply(res,426,'Usa HTTPS para conectar servicios. HTTP solo permite el editor local.');
    if(!['GET','HEAD','POST','PUT','PATCH','DELETE','OPTIONS'].includes(req.method))return reply(res,405,'Método no permitido.');
    if(!['GET','HEAD'].includes(req.method)&&req.headers.origin!==accepted.origin)return reply(res,403,'La solicitud requiere el origen exacto de TRAZA.');
    const chunks=[];let bytes=0;
    for await(const chunk of req){bytes+=chunk.length;if(bytes>8*1024*1024)return reply(res,413,'Solicitud demasiado grande.');chunks.push(chunk);}
    const body=Buffer.concat(chunks);
    const headers={host:`127.0.0.1:${apiPort}`,origin:backend.origin,'x-forwarded-for':remote,'x-forwarded-proto':accepted.protocol.slice(0,-1),'x-forwarded-host':accepted.host};
    for(const name of ['authorization','content-type','accept','idempotency-key'])if(req.headers[name])headers[name]=req.headers[name];
    if(body.length)headers['content-length']=body.length;
    const upstream=http.request({hostname:'127.0.0.1',port:apiPort,path:url.pathname+url.search,method:req.method,headers,timeout:130_000},response=>{
     const forwarded={'Cache-Control':'no-store'};
     for(const key of ['content-type','content-length'])if(response.headers[key])forwarded[key]=response.headers[key];
     res.writeHead(response.statusCode??502,forwarded);response.pipe(res);
    });
    upstream.on('timeout',()=>upstream.destroy(Error('API timeout')));
    upstream.on('error',()=>{if(!res.headersSent)reply(res,502,'La API local no está disponible. Puedes seguir editando y guardando en este dispositivo.');else res.destroy();});
    res.on('close',()=>{if(!res.writableEnded)upstream.destroy();});upstream.end(body);return;
   }
   if(!['GET','HEAD'].includes(req.method))return reply(res,405,'Método no permitido.');
   const base=await realpath(dist);
   let file=path.resolve(base,'.'+decoded);
   if(file!==base&&!file.startsWith(base+path.sep))return reply(res,404,'No encontrado.');
   try{if((await stat(file)).isDirectory())file=path.join(file,'index.html');}catch{if(!path.extname(decoded))file=path.join(base,'index.html');else return reply(res,404,'No encontrado.');}
   file=await realpath(file);
   if(!file.startsWith(base+path.sep))return reply(res,404,'No encontrado.');
   const content=await readFile(file),extension=path.extname(file).toLowerCase();
   res.writeHead(200,{'Content-Type':mime[extension]??'application/octet-stream','Content-Length':content.length,'Cache-Control':file.endsWith('sw.js')||extension==='.html'?'no-cache':path.basename(file).match(/-[\w-]{8,}\./)?'public, max-age=31536000, immutable':'no-cache','Content-Security-Policy':"frame-ancestors 'none'"});
   res.end(req.method==='HEAD'?undefined:content);
  }catch{if(!res.headersSent)reply(res,404,'No encontrado.');else res.destroy();}
 };
}
export async function startLAN(env=process.env){
 const host=selectLANAddress(env.TRAZA_LAN_HOST),port=Number(env.TRAZA_LAN_PORT||4443),apiPort=Number(env.API_PORT||8787);
 if(!Number.isInteger(port)||port<1024||port>65535)throw Error('Puerto HTTPS inválido.');
 await stat(path.join(workspace,'dist','index.html'));
 const cert=await certificate(host),origin=`https://${host}:${port}`;
 const server=https.createServer({key:cert.key,cert:cert.cert,minVersion:'TLSv1.2'},lanHandler({origin,apiPort,apiOrigin:env.APP_ORIGIN||'http://localhost:5173'}));
 await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(port,host,resolve);});
 console.log(`TRAZA LAN HTTPS: ${origin}`);console.log(`Certificado local SHA-256: ${cert.fingerprint}`);console.log('Certificado autofirmado de 30 días. No se instaló confianza global ni se modificó el firewall.');
 let httpServer;
 if(env.TRAZA_LAN_HTTP==='1'){
  const httpOrigin=`http://${host}:4174`;
  httpServer=http.createServer(lanHandler({origin:httpOrigin,allowAPI:false}));
  try{await new Promise((resolve,reject)=>{httpServer.once('error',reject);httpServer.listen(4174,host,resolve);});}catch(error){server.close();throw error;}console.log(`TRAZA LAN HTTP (solo edición local, sin API): ${httpOrigin}`);
 }
 const close=()=>{server.close();httpServer?.close();};process.once('SIGINT',close);process.once('SIGTERM',close);
 return {server,httpServer,host,origin};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(path.resolve(process.argv[1])).href){startLAN().catch(error=>{console.error('TRAZA LAN: '+error.message);process.exitCode=1;});}
