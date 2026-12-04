import type { SupabaseClient } from '@supabase/supabase-js';

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;
export const cloudConfigured = Boolean(url && anonKey);
let clientPromise: Promise<SupabaseClient> | undefined;
export async function getCloudClient() {
  if (!cloudConfigured) throw new Error('La nube no está configurada. Tus proyectos se guardan en este dispositivo.');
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
    options: { data: { display_name: name }, emailRedirectTo: window.location.origin } });
  if (error) throw error;
  return data;
}
export async function signOut() {
  const { error } = await (await getCloudClient()).auth.signOut();
  if (error) throw error;
}
export async function resetPassword(email: string) {
  const { error } = await (await getCloudClient()).auth.resetPasswordForEmail(email, { redirectTo: `${window.location.origin}/?recovery=1` });
  if (error) throw error;
}
export async function updatePassword(password: string) {
  const { error } = await (await getCloudClient()).auth.updateUser({ password });
  if (error) throw error;
}

export type CloudProject = { id: string; name: string; payload: unknown; revision: number; updated_at: string };
export async function saveCloudProject(project: { id: string; name: string }, expectedRevision?: number) {
  const client = await getCloudClient();
  const { data, error } = await client.rpc('save_project', { p_id: project.id, p_name: project.name, p_payload: project, p_expected_revision: expectedRevision ?? null }).single();
  if (error) throw error;
  return data as CloudProject;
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
  return data as CloudProject;
}
export async function listCloudVersions(id: string) {
  const { data, error } = await (await getCloudClient()).from('project_versions').select('id,revision,created_at,payload').eq('project_id', id).order('revision', { ascending: false }).limit(100);
  if (error) throw error;
  return data;
}
export async function uploadSketch(file: File) {
  if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || file.size > 4 * 1024 * 1024) throw new Error('Usa PNG, JPEG o WebP de hasta 4 MB.');
  const session = await getSession();
  if (!session) throw new Error('Inicia sesión para almacenar imágenes en la nube.');
  const ext = file.type.split('/')[1];
  const path = `${session.user.id}/${crypto.randomUUID()}.${ext}`;
  const { error } = await (await getCloudClient()).storage.from('sketches').upload(path, file, { contentType: file.type, upsert: false });
  if (error) throw error;
  return path;
}
export async function getSketchUrl(path: string) {
  const { data, error } = await (await getCloudClient()).storage.from('sketches').createSignedUrl(path, 300);
  if (error) throw error;
  return data.signedUrl;
}
export type ServiceStatus = { auth: boolean; cloud: boolean; ai: boolean; sketch: boolean; stripeTest: boolean; billingFulfillment: boolean; credits: boolean; localOnly: boolean };
export async function getServiceStatus(): Promise<ServiceStatus> {
  try {
    const response = await fetch('/api/status', { signal: AbortSignal.timeout(3000) });
    if (!response.ok) throw new Error('Servicio no disponible');
    return await response.json();
  } catch { return { auth: cloudConfigured, cloud: cloudConfigured, ai: false, sketch: false, stripeTest: false, billingFulfillment: false, credits: false, localOnly: true }; }
}
export type ArchitecturalRequirements = { lot: { width: number | null; depth: number | null }; rooms: { name: string; width: number | null; depth: number | null; count: number; dimensionsConfirmed: boolean }[]; notes: string[]; missingMeasurements: string[] };
export type Interpretation = { requirements: ArchitecturalRequirements; source: 'openai'; geometryValidated: false };
async function api<T>(path: string, body: unknown): Promise<T> {
  const session = await getSession();
  const response = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(session ? { Authorization: `Bearer ${session.access_token}` } : {}) }, body: JSON.stringify(body), signal: AbortSignal.timeout(70000) });
  let result;
  try { result = await response.json(); } catch { throw new Error('El servidor de integraciones no está disponible.'); }
  if (!response.ok) throw new Error(result.error || 'No se pudo completar la operación.');
  return result as T;
}
export const interpretPrompt = (prompt: string) => api<Interpretation>('/api/interpret', { prompt });
export const analyzeSketch = (imageDataUrl: string, prompt = 'Identifica los espacios y medidas legibles de este boceto.') => api<Interpretation>('/api/sketch', { imageDataUrl, prompt });
export const createTestCheckout = (product: string) => api<{ url: string; testMode: true; fulfillment: false }>('/api/billing/checkout', { product });
