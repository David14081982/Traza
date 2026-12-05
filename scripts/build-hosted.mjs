import { build } from 'esbuild';
import { readdir, mkdir, rename, copyFile, writeFile } from 'node:fs/promises';

// Run after the normal Vite build. Its PWA paths remain rooted at /.
const entries = await readdir('dist');
await mkdir('dist/client');
for (const name of entries) await rename(`dist/${name}`, `dist/client/${name}`);
await build({entryPoints:['server/worker.mjs'],bundle:true,format:'esm',platform:'browser',
  conditions:['worker','browser'],external:['node:*'],target:'es2022',outfile:'dist/server/index.js',minify:true});
await mkdir('dist/.openai', {recursive:true});
await copyFile('.openai/hosting.json','dist/.openai/hosting.json');
await writeFile('dist/server/wrangler.json',JSON.stringify({
  name:'traza',main:'index.js',compatibility_date:'2026-05-15',compatibility_flags:['nodejs_compat'],
  assets:{directory:'../client',binding:'ASSETS',run_worker_first:['/api/*']},
}));
console.log('TRAZA: frontend PWA y API preparados para HTTPS.');
