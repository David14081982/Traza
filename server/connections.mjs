import { supabaseHeaders } from './supabase-rest.mjs';

const providers = ['supabase', 'openai', 'stripe', 'higgsfield'];
const ttl = 5 * 60 * 1000;
const migrationGroups = [
  {id:'schema.sql',tables:['projects','project_versions','billing_events'],functions:[]},
  {id:'commercial.sql',tables:['commercial_accounts','commercial_admins','commercial_orders','commercial_prices','credit_batches','credit_operations','credit_ledger','project_entitlements'],functions:['commercial_account_snapshot','reserve_credits','settle_credits','create_test_order','apply_test_billing_event']},
  {id:'ai-budget.sql',tables:['ai_daily_budgets','ai_cost_operations'],functions:['reserve_ai_budget','settle_ai_budget','ai_budget_snapshot']},
  {id:'image-enhancement.sql',tables:[],functions:['image_enhancement_capability']},
  {id:'admin-users.sql',tables:[],functions:['commercial_admin_accounts','commercial_admin_account_detail']},
];
const failed = code => Object.assign(new Error(code),{code});

export function createConnectionChecks(config, fetchImpl = fetch, now = Date.now) {
  const results = new Map();
  let inflight;
  const required = {
    supabase: [[config.supabaseUrl,'VITE_SUPABASE_URL'],[config.supabaseKey,'VITE_SUPABASE_PUBLISHABLE_KEY'],[config.serviceKey,'SUPABASE_SECRET_KEY']],
    openai: [[config.openaiKey,'OPENAI_API_KEY'],[config.model,'OPENAI_MODEL']],
    stripe: [[config.stripeKey,'STRIPE_SECRET_KEY'],[config.webhookSecret,'STRIPE_WEBHOOK_SECRET']],
    higgsfield: [[config.higgsfieldKey,'HF_API_KEY']],
  };
  const base = provider => ({ provider, configured: required[provider].every(([value])=>Boolean(value)), verified:false, credentialVerified:false, state:'not_configured', checkedAt:null, stale:false,
    missingVariables:required[provider].filter(([value])=>!value).map(([,name])=>name), checks:[], migrations:[], notes:[] });
  function snapshot() {
    return {readOnly:true,paidOperationsPerformed:false,providers:providers.map(provider=>{
      const row=results.get(provider)||base(provider);
      const stale=Boolean(row.checkedAt&&now()-Date.parse(row.checkedAt)>ttl);
      return {...row,stale,verified:row.verified&&!stale,state:stale?'not_checked':row.checkedAt?row.state:row.configured?'not_checked':'not_configured'};
    })};
  }
  async function get(url,headers,accept='application/json') {
    let response;
    try { response=await fetchImpl(url,{method:'GET',headers:{...headers,Accept:accept},redirect:'error',signal:AbortSignal.timeout(10000)}); }
    catch { throw failed('unreachable'); }
    if(!response.ok) throw failed(response.status===401||response.status===403?'credentials_rejected':response.status===404?'not_found':'provider_error');
    const raw=await response.text();
    if(raw.length>4*1024*1024) throw failed('unexpected_response');
    try {return JSON.parse(raw);} catch {throw failed('unexpected_response');}
  }
  async function check(provider) {
    const row=base(provider);
    const perform=async(id,task)=>{
      try {await task();row.checks.push({id,state:'verified'});return true;}
      catch(error){row.checks.push({id,state:'failed',code:['unreachable','credentials_rejected','not_found','provider_error','unexpected_response','unsafe_storage'].includes(error.code)?error.code:'unexpected_response'});return false;}
    };
    if(provider==='openai'&&config.openaiKey) {
      row.credentialVerified=await perform('model_access',async()=>{
        const data=await get(`https://api.openai.com/v1/models${config.model?`/${encodeURIComponent(config.model)}`:''}`,{Authorization:`Bearer ${config.openaiKey}`});
        if(config.model?data.object!=='model'||typeof data.id!=='string':!Array.isArray(data.data))throw failed('unexpected_response');
      });
      row.notes.push('Comprueba credencial y acceso al modelo mediante GET. No comprueba generación, saldo ni capacidad multimodal; no genera contenido.');
      if(config.imageEnhancement?.model)await perform('image_model_access',async()=>{
        const data=await get(`https://api.openai.com/v1/models/${encodeURIComponent(config.imageEnhancement.model)}`,{Authorization:`Bearer ${config.openaiKey}`});
        if(data.object!=='model'||data.id!==config.imageEnhancement.model)throw failed('unexpected_response');
      });
    } else if(provider==='stripe'&&config.stripeKey) {
      row.credentialVerified=await perform('test_credentials',async()=>{
        const data=await get('https://api.stripe.com/v1/balance',{Authorization:`Bearer ${config.stripeKey}`});
        if(data.object!=='balance'||data.livemode!==false)throw failed('unexpected_response');
      });
      row.notes.push('Credencial TEST comprobada mediante lectura de balance; no se devuelve el saldo. La firma y entrega del webhook requieren un evento TEST real y siguen sin verificar.');
    } else if(provider==='supabase'&&config.supabaseUrl&&config.supabaseKey) {
      row.credentialVerified=await perform('auth_health',async()=>{
        const data=await get(`${config.supabaseUrl}/auth/v1/health`,{apikey:config.supabaseKey});
        if(typeof data.name!=='string'||typeof data.version!=='string')throw failed('unexpected_response');
      });
      if(config.serviceKey) {
        let spec;
        const metadata=await perform('database_metadata',async()=>{
          spec=await get(`${config.supabaseUrl}/rest/v1/`,supabaseHeaders(config.serviceKey),'application/openapi+json');
          if(!spec.paths||typeof spec.paths!=='object')throw failed('unexpected_response');
        });
        const groups=config.freeAccess?[...migrationGroups,{id:'free-access.sql',tables:['traza_access_settings'],functions:[]}]:migrationGroups;
        row.migrations=groups.map(group=>({id:group.id,state:metadata?'present':'unknown',missingObjects:metadata?[...group.tables.filter(name=>!Object.hasOwn(spec.paths,`/${name}`)),...group.functions.filter(name=>!Object.hasOwn(spec.paths,`/rpc/${name}`))]:[]})).map(group=>({...group,state:group.missingObjects.length?'missing':group.state}));
        await perform('private_sketch_bucket',async()=>{
          const data=await get(`${config.supabaseUrl}/storage/v1/bucket/sketches`,supabaseHeaders(config.serviceKey));
          if(data.id!=='sketches'||data.public!==false)throw failed('unsafe_storage');
        });
      }
      row.notes.push('Lectura de Auth, objetos expuestos por PostgREST y bucket privado. No escribe datos ni prueba RLS, guardado, correos o transacciones en el servicio alojado. Objetos ausentes pueden indicar migración o permisos pendientes.');
    } else if(provider==='higgsfield'&&config.higgsfieldKey) {
      row.notes.push('Clave presente. La documentación consultada no publica una comprobación de cuenta GET sin generación; no se inventa un endpoint. La suscripción web y la API tienen facturación separada.');
    }
    if(row.checks.length||provider==='higgsfield'&&config.higgsfieldKey)row.checkedAt=new Date(now()).toISOString();
    row.verified=row.configured&&row.checks.length>0&&row.checks.every(item=>item.state==='verified')&&row.migrations.every(item=>item.state==='present');
    row.state=row.verified?'verified':row.checks.some(item=>item.state==='failed')?'failed':row.credentialVerified||provider==='higgsfield'&&config.higgsfieldKey?'partial':'not_configured';
    results.set(provider,row);
  }
  return {
    snapshot,
    summary:()=>Object.fromEntries(snapshot().providers.map(({provider,configured,verified,state,checkedAt,migrations})=>[provider,{configured,verified,state,checkedAt,migrationsMissing:migrations.some(item=>item.state==='missing')} ])),
    async verify(provider='all') {
      if(provider!=='all'&&!providers.includes(provider))throw Object.assign(new Error('Proveedor no reconocido.'),{status:400});
      if(inflight)return inflight;
      inflight=(async()=>{await Promise.all((provider==='all'?providers:[provider]).map(check));return snapshot();})();
      try{return await inflight;}finally{inflight=undefined;}
    },
  };
}
