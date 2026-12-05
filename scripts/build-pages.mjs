import {spawnSync} from 'node:child_process';
import {writeFileSync} from 'node:fs';
try { process.loadEnvFile(); } catch(e) { if(e.code!=='ENOENT') throw e; }
const url = new URL(process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL);
if(url.protocol !== 'https:' || !url.hostname.endsWith('.supabase.co')) throw new Error('Configura la URL HTTPS de Supabase de TRAZA.');
const env={...process.env,VITE_BASE_PATH:'/Traza/',VITE_API_BASE_URL:url.origin+'/functions/v1/traza-api'};
for(const args of [['node_modules/typescript/bin/tsc','-b'],['node_modules/vite/bin/vite.js','build']]) {
  const result=spawnSync(process.execPath,args,{env,stdio:'inherit',windowsHide:true});
  if(result.status!==0)process.exit(result.status||1);
}
writeFileSync('dist/.nojekyll','');
