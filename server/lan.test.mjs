import {test} from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {mkdir,mkdtemp,writeFile,rm} from 'node:fs/promises';
import path from 'node:path';
import {lanHandler,privateIPv4,selectLANAddress} from './lan.mjs';
const listen=server=>new Promise(resolve=>server.listen(0,'127.0.0.1',()=>resolve(server.address().port)));
const close=server=>new Promise(resolve=>server.close(resolve));
test('LAN binds only an actual private interface and prefers physical over virtual',()=>{
 const interfaces={'vEthernet':[{family:'IPv4',internal:false,address:'172.20.1.1'}],'Wi-Fi':[{family:'IPv4',internal:false,address:'192.168.1.143'}]};
 assert.equal(selectLANAddress(undefined,interfaces),'192.168.1.143');
 for(const address of ['0.0.0.0','8.8.8.8','192.168.1.144','127.0.0.1'])assert.throws(()=>selectLANAddress(address,interfaces));
 assert.equal(privateIPv4('172.31.2.3'),true);assert.equal(privateIPv4('172.32.2.3'),false);assert.equal(privateIPv4('192.168.999.1'),false);
});
test('LAN static server isolates dist, rejects foreign hosts/origins and keeps HTTP API closed',async()=>{
 await mkdir('artifacts',{recursive:true});const root=await mkdtemp(path.resolve('artifacts/lan-test-')),dist=path.join(root,'dist');await mkdir(dist);
 await writeFile(path.join(dist,'index.html'),'<html>TRAZA fixture</html>');await writeFile(path.join(root,'.env'),'SECRET=never serve');await writeFile(path.join(dist,'.env'),'SECRET=never serve');
 let handler;const server=http.createServer((req,res)=>handler(req,res));const port=await listen(server),origin=`http://127.0.0.1:${port}`;handler=lanHandler({dist,origin,allowAPI:false});
 try{
  const home=await fetch(origin);assert.equal(home.status,200);assert.match(await home.text(),/TRAZA fixture/);assert.equal(home.headers.get('x-content-type-options'),'nosniff');
  assert.equal((await fetch(origin+'/editor')).status,200);
  for(const target of ['/.env','/%2eenv','/..%5c.env','/assets/missing.js','/server/index.mjs'])assert.equal((await fetch(origin+target)).status,404,target);
  const wrongHost=await new Promise((resolve,reject)=>{const request=http.get(origin,{headers:{Host:'attacker.test'}},response=>{response.resume();resolve(response.statusCode);});request.on('error',reject);});
  assert.equal(wrongHost,403);
  assert.equal((await fetch(origin,{headers:{Origin:'https://attacker.test'}})).status,403);
  assert.equal((await fetch(origin+'/api/config')).status,426);
 }finally{await close(server);await rm(root,{recursive:true,force:true});}
});
test('LAN proxy authenticates browser origin, preserves client IP and uses fixed loopback backend',async()=>{
 let received;
 const api=http.createServer((req,res)=>{received=req.headers;res.writeHead(200,{'Content-Type':'application/json','Access-Control-Allow-Origin':'*'});res.end('{"ok":true}');});
 const apiPort=await listen(api);let handler;const server=http.createServer((req,res)=>handler(req,res));const port=await listen(server),origin=`http://127.0.0.1:${port}`;handler=lanHandler({origin,apiPort,apiOrigin:'http://localhost:5173'});
 try{
  assert.equal((await fetch(origin+'/api/connections',{method:'POST',body:'{}'})).status,403);
  assert.equal((await fetch(origin+'/api/connections',{method:'POST',headers:{Origin:'http://evil.test'},body:'{}'})).status,403);
  const response=await fetch(origin+'/api/connections',{method:'POST',headers:{Origin:origin,Authorization:'Bearer fixture-token','Content-Type':'application/json','X-Forwarded-For':'8.8.8.8',Forwarded:'for=8.8.8.8'},body:'{}'});
  assert.equal(response.status,200);assert.equal(response.headers.get('access-control-allow-origin'),null);
  assert.equal(received.origin,'http://localhost:5173');assert.equal(received.host,`127.0.0.1:${apiPort}`);assert.equal(received['x-forwarded-for'],'127.0.0.1');assert.equal(received.forwarded,undefined);assert.equal(received.authorization,'Bearer fixture-token');
  assert.throws(()=>lanHandler({origin,apiOrigin:'https://external.test'}));
 }finally{await close(server);await close(api);}
});
