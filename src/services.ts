import {appUrl,apiUrl} from './urls';
import type { SupabaseClient } from '@supabase/supabase-js';
import { parseProject, type Project, type ReferenceImage } from './engine';

/** RFC 4122 v4 id. randomUUID only exists on HTTPS/localhost; getRandomValues also works on LAN over HTTP. */
export function operationUuid(): string {
  if (typeof globalThis.crypto?.randomUUID === 'function') return globalThis.crypto.randomUUID();
  const b = globalThis.crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40; b[8] = (b[8] & 0x3f) | 0x80;
  const h = [...b].map(x => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}


const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const anonKey = (import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY || import.meta.env.VITE_SUPABASE_ANON_KEY) as string | undefined;
export const cloudConfigured = Boolean(url && anonKey);
let clientPromise: Promise<SupabaseClient> | undefined;
export async function getCloudClient() {
  if (!cloudConfigured) throw new Error('La nube no está configurada. Tus proyectos se guardan en este dispositivo.');
  if(anonKey?.startsWith('sb_secret_'))throw new Error('La configuración pública contiene una clave privada. Retírala y usa la clave publicable de Supabase.');
  clientPromise ??= import('@supabase/supabase-js').then(({ createClient }) => createClient(url!, anonKey!, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: 'pkce' },
  }));
  return clientPromise;
}
export async function getSession() {
  if (!cloudConfigured) return null;
  const { data, error } = await (await getCloudClient()).auth.getSession();
  if (error) throw error;
  return data.session;
}
export async function signIn(email: string, password: string) {
  const { data, error } = await (await getCloudClient()).auth.signInWithPassword({ email, password });
  if (error) throw error;
  return data;
}
export async function signUp(email: string, password: string, name: string) {
  const { data, error } = await (await getCloudClient()).auth.signUp({ email, password,
    options: { data: { display_name: name }, emailRedirectTo: appUrl() } });
  if (error) throw error;
  return data;
}
export async function signOut() {
  const { error } = await (await getCloudClient()).auth.signOut();
  if (error) throw error;
}
export async function resetPassword(email: string) {
  const { error } = await (await getCloudClient()).auth.resetPasswordForEmail(email, { redirectTo: `${appUrl()}?recovery=1` });
  if (error) throw error;
}
export async function updatePassword(password: string) {
  const { error } = await (await getCloudClient()).auth.updateUser({ password });
  if (error) throw error;
}

export type CloudProject = { id: string; name: string; payload: unknown; revision: number; updated_at: string };
export async function saveCloudProject(project: Project, expectedRevision?: number) {
  const client = await getCloudClient();
  const validated = parseProject(project);
  let payload: unknown = validated;
  if (validated.referenceImage) {
    const session = await getSession();
    if (!session) throw new Error('Inicia sesión para subir la imagen del proyecto.');
    const stored = await storeReferenceImage(client, session.user.id, validated.id, validated.referenceImage);
    payload = { ...validated, referenceImage: stored };
  }
  const { data, error } = await client.rpc('save_project', { p_id: validated.id, p_name: validated.name, p_payload: payload, p_expected_revision: expectedRevision ?? null }).single();
  if (error) throw error;
  const saved = data as CloudProject;
  return { ...saved, payload: await hydrateCloudPayload(saved.payload) };
}
export async function listCloudProjects() {
  const { data, error } = await (await getCloudClient()).from('projects').select('id,name,revision,updated_at').order('updated_at', { ascending: false });
  if (error) throw error;
  if (!Array.isArray(data) || data.some(row => typeof row.id !== 'string' || typeof row.name !== 'string' || row.name.length > 200 || !Number.isSafeInteger(row.revision) || row.revision < 1 || typeof row.updated_at !== 'string')) throw new Error('La nube devolvió una lista de proyectos inválida.');
  return data as Omit<CloudProject, 'payload'>[];
}
export async function loadCloudProject(id: string) {
  const { data, error } = await (await getCloudClient()).from('projects').select('id,name,payload,revision,updated_at').eq('id', id).single();
  if (error) throw error;
  return { ...data, payload: await hydrateCloudPayload(data.payload) } as CloudProject;
}
export async function listCloudVersions(id: string) {
  const { data, error } = await (await getCloudClient()).from('project_versions').select('id,revision,created_at,payload').eq('project_id', id).order('revision', { ascending: false }).limit(100);
  if (error) throw error;
  // Only lives for this request; deduplicates photos shared by up to 100 immutable versions.
  const images = new Map<string, Promise<string>>();
  return Promise.all(data.map(async version => ({ ...version, payload: await hydrateCloudPayload(version.payload, images) })));
}

type StoredReference = Omit<ReferenceImage, 'dataUrl'> & { storagePath: string; sha256: string; mimeType: string };
const bytesHash = async (bytes: Uint8Array) => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes as BufferSource)), byte => byte.toString(16).padStart(2, '0')).join('');
async function storeReferenceImage(client: SupabaseClient, accountId: string, projectId: string, reference: ReferenceImage): Promise<StoredReference> {
  const { dataUrl, ...geometry } = reference;
  const match = /^data:(image\/(?:png|jpeg|webp));base64,(.+)$/.exec(dataUrl);
  if (!match) throw new Error('Formato de imagen de referencia inválido.');
  const bytes = Uint8Array.from(atob(match[2]), character => character.charCodeAt(0));
  if (bytes.length > 3 * 1024 * 1024) throw new Error('La imagen del proyecto supera el límite de almacenamiento.');
  const sha256 = await bytesHash(bytes);
  const storagePath = `${accountId}/${encodeURIComponent(projectId)}/${sha256}.${match[1].split('/')[1]}`;
  const { error } = await client.storage.from('sketches').upload(storagePath, new Blob([bytes as BlobPart], { type: match[1] }), { contentType: match[1], upsert: false });
  if (error && !('statusCode' in error && String(error.statusCode) === '409') && !/already exists|duplicate/i.test(error.message)) throw error;
  return { ...geometry, storagePath, sha256, mimeType: match[1] };
}
/** Cloud images are private objects; only their integrity-checked reference is stored in JSON. */
export async function hydrateCloudPayload(value: unknown, images = new Map<string, Promise<string>>()): Promise<Project> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Proyecto de nube inválido.');
  const payload = value as Record<string, unknown>;
  const reference = payload.referenceImage as Record<string, unknown> | undefined;
  if (!reference || typeof reference.dataUrl === 'string') return parseProject(value); // legacy local-format payloads remain readable
  const session = await getSession();
  if (!session) throw new Error('Inicia sesión para recuperar la imagen privada del proyecto.');
  const { storagePath, sha256, mimeType } = reference;
  if (typeof storagePath !== 'string' || !storagePath.startsWith(`${session.user.id}/`) || storagePath.split('/').some(part => !part || part === '..' || part === '.') || typeof sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(sha256) || typeof mimeType !== 'string' || !['image/png', 'image/jpeg', 'image/webp'].includes(mimeType)) throw new Error('Referencia privada de imagen inválida.');
  const key = JSON.stringify([session.user.id, storagePath, sha256, mimeType]);
  let image = images.get(key);
  if (!image) {
    image = (async () => {
      const { data, error } = await (await getCloudClient()).storage.from('sketches').download(storagePath);
      if (error) throw error;
      if (data.size > 3 * 1024 * 1024) throw new Error('La imagen privada supera el tamaño permitido.');
      const bytes = new Uint8Array(await data.arrayBuffer());
      if (await bytesHash(bytes) !== sha256) throw new Error('La imagen privada no coincide con su huella de integridad.');
      let binary = '';
      for (let offset = 0; offset < bytes.length; offset += 32768) binary += String.fromCharCode(...bytes.subarray(offset, offset + 32768));
      return `data:${mimeType};base64,${btoa(binary)}`;
    })();
    images.set(key, image);
  }
  return parseProject({ ...payload, referenceImage: { ...reference, dataUrl: await image } });
}
export async function uploadSketch(file: File) {
  if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || file.size > 4 * 1024 * 1024) throw new Error('Usa PNG, JPEG o WebP de hasta 4 MB.');
  const session = await getSession();
  if (!session) throw new Error('Inicia sesión para almacenar imágenes en la nube.');
  const ext = file.type.split('/')[1];
  const path = `${session.user.id}/${operationUuid()}.${ext}`;
  const { error } = await (await getCloudClient()).storage.from('sketches').upload(path, file, { contentType: file.type, upsert: false });
  if (error) throw error;
  return path;
}
export async function getSketchUrl(path: string) {
  const { data, error } = await (await getCloudClient()).storage.from('sketches').createSignedUrl(path, 300);
  if (error) throw error;
  return data.signedUrl;
}
export type ServiceStatus = { freeAccess?:boolean; imageEnhancement?:{configured:boolean;enabled:boolean;credits:number;estimatedCostUsd:number|null}; auth: boolean; cloud: boolean; ai: boolean; sketch: boolean; stripeTest: boolean; billingFulfillment: boolean; credits: boolean; localOnly: boolean; configured?: {auth:boolean;ai:boolean;stripeTest:boolean;commercial:boolean;tariff:boolean;dailyBudget:boolean}; enabled?: {ai:boolean;stripeTest:boolean;commercial:boolean} };
export async function getServiceStatus(): Promise<ServiceStatus> {
  try {
    const response = await fetch(apiUrl('/api/status'), { signal: AbortSignal.timeout(3000) });
    if (!response.ok) throw new Error('Servicio no disponible');
    return await response.json();
  } catch { return { auth: cloudConfigured, cloud: cloudConfigured, ai: false, sketch: false, stripeTest: false, billingFulfillment: false, credits: false, localOnly: true }; }
}
export type ArchitecturalRequirements = { lot: { width: number | null; depth: number | null }; rooms: { name: string; width: number | null; depth: number | null; count: number; dimensionsConfirmed: boolean }[]; notes: string[]; missingMeasurements: string[] };
export type Interpretation = { requirements: ArchitecturalRequirements; source: 'openai'; geometryValidated: false };
export type SketchInterpretation = { recognition: import('../server/recognition-schema.mjs').SketchRecognition; source: 'openai'; geometryValidated: false };
async function api<T>(path: string, body?: unknown, diagnostic = false): Promise<T> {
  const session = await getSession().catch(error=>{if(!diagnostic)throw error;return null;});
  const response = await fetch(apiUrl(path), { method: body === undefined ? 'GET' : 'POST', headers: { 'Content-Type': 'application/json', ...(session ? { Authorization: `Bearer ${session.access_token}` } : {}) }, ...(body === undefined ? {} : {body: JSON.stringify(body)}), signal: AbortSignal.timeout(path==='/api/image-enhancement'?120000:['/api/sketch','/api/interpret','/api/budget'].includes(path)?115000:70000) });
  let result;
  try { result = await response.json(); } catch { throw new Error('El servidor de integraciones no está disponible.'); }
  if (!response.ok) throw new Error(result.error || 'No se pudo completar la operación.');
  return result as T;
}
export const interpretPrompt = (prompt: string) => api<Interpretation>('/api/interpret', { prompt, operationId: operationUuid() });
export type BudgetInterpretation = { budget: import('./budgetAi').AiBudget; source: 'openai'; quantitiesFromEngine: true };
/** AI reads the budget request; quantities, materials and labor are computed locally by the engine. */
export const interpretBudget = (prompt: string) => api<BudgetInterpretation>('/api/budget', { prompt, operationId: operationUuid() });
export const analyzeSketch = (imageDataUrl: string, prompt = 'Identifica los espacios, muros, puertas, ventanas, anotaciones y medidas legibles de este boceto.') => api<SketchInterpretation>('/api/sketch', { imageDataUrl, prompt, operationId: operationUuid() });
export type CommercialPrice = { product: string; name: string; amount: number; interval: 'month' | 'year' | null; credits: number; active: boolean; plan: string | null };
export type EstimatedAiCosts = { currency:'USD'; estimated:true; daily:{day:string;limit_micros:number;reserved_micros:number;spent_micros:number}|null; operations:{id:string;user_id:string;day:string;maximum_micros:number;estimated_micros:number|null;status:'held'|'captured'|'released';estimate_basis:string;created_at:string}[] };
export type CommercialAccount = {
  testMode: true;
  costs?: EstimatedAiCosts;
  account: { user_id: string; plan: 'free' | 'plus' | 'pro' | 'team'; status: string; subscription_id: string | null; period_end: string | null };
  limits: { projects: number | null };
  balances: { available: number; reserved: number };
  prices: CommercialPrice[];
  operations: { id: string; kind: string; amount: number; status: string; created_at: string }[];
  orders: { id: string; product: string; status: string; amount: number; created_at: string }[];
  ledger: { id: number; amount: number; reason: string; created_at: string }[];
};
export type CommercialAdmin = { testMode: true; costs?:EstimatedAiCosts; prices: CommercialPrice[]; accounts: CommercialAccount['account'][]; audit: {id:number;actor_id:string;action:string;reason:string;details:unknown;created_at:string}[] };
export const getCommercialAccount = () => api<CommercialAccount>('/api/account');
export const getCommercialAdmin = () => api<CommercialAdmin>('/api/admin');
export type AdminAccountRow = {user_id:string;plan:string;effectivePlan:string;status:string;period_end:string|null;created_at:string;balances:{available:number;reserved:number}};
export type AdminAccountsPage = {testMode:true;accounts:AdminAccountRow[];nextCursor:string|null};
export type AdminAccountDetail = {testMode:true;account:Omit<AdminAccountRow,'balances'>;balances:AdminAccountRow['balances'];operations:{page:number;hasMore:boolean;items:{id:string;kind:string;amount:number;status:string;created_at:string;expires_at:string}[]};ledger:{id:number;amount:number;reason:string;created_at:string;operation_id:string|null}[];orders:{id:string;product:string;amount:number;status:string;created_at:string}[];costs?:EstimatedAiCosts};
export const listAdminAccounts = (after:string|null=null) => api<AdminAccountsPage>('/api/admin/accounts?'+new URLSearchParams({limit:'20',...(after?{after}:{})}));
export const getAdminAccountDetail = (userId:string,page=0) => api<AdminAccountDetail>('/api/admin/account?'+new URLSearchParams({userId,page:String(page),limit:'20'}));
export const updateCommercialPrice = (input: {product:string;amount:number;active:boolean;reason:string}) => api<{updated:true;testMode:true}>('/api/admin/prices', input);
export const createTestCheckout = (product: string, projectId?: string) => api<{ url: string; orderId?: string; testMode: true; fulfillment: boolean }>('/api/billing/checkout', { product, projectId, orderId: operationUuid() });
export const cancelTestSubscription = () => api<{testMode:true;cancelAtPeriodEnd:true;periodEnd:string;message:string}>('/api/billing/cancel', {});
export type ConnectionProvider = 'supabase'|'openai'|'stripe'|'higgsfield';
export type ServiceConnection = {provider:ConnectionProvider;configured:boolean;verified:boolean;credentialVerified:boolean;state:'not_configured'|'not_checked'|'verified'|'partial'|'failed';checkedAt:string|null;stale:boolean;missingVariables:string[];checks:{id:string;state:'verified'|'failed';code?:string}[];migrations:{id:string;state:'present'|'missing'|'unknown';missingObjects:string[]}[];notes:string[]};
export type ServiceConnectionsStatus = {readOnly:true;paidOperationsPerformed:false;providers:ServiceConnection[]};
export const getServiceConnections = () => api<ServiceConnectionsStatus>('/api/connections',undefined,true);
export const verifyServiceConnections = (provider:ConnectionProvider|'all'='all') => api<ServiceConnectionsStatus>('/api/connections',{provider},true);

export const enhanceProjectImage = (input:{imageDataUrl:string;sourceSignature:string;prompt:string;operationId:string;confirmCost:true}) => api<import('./imageEnhancement').EnhancedImage>('/api/image-enhancement',input);
