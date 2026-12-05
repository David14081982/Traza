import {build} from 'esbuild';
await build({entryPoints:['server/supabase-edge.mjs'],bundle:true,format:'esm',platform:'browser',
  define:{'process.argv':'[]'},conditions:['worker','browser'],external:['node:*'],target:'es2022',outfile:'artifacts/edge/index.js',minify:true});
console.log('TRAZA API preparada para Supabase Edge.');
