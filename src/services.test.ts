import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import { blankProject } from './engine';

const mocks = vi.hoisted(() => ({ auth: vi.fn(), upload: vi.fn(), download: vi.fn(), rpc: vi.fn(), versions: vi.fn() }));
vi.mock('@supabase/supabase-js', () => ({ createClient: () => ({
  auth: { getSession: mocks.auth },
  storage: { from: () => ({ upload: mocks.upload, download: mocks.download }) },
  rpc: mocks.rpc,
  from: () => ({select: () => ({eq: () => ({order: () => ({limit: mocks.versions})})})}),
}) }));
const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jX1sAAAAASUVORK5CYII=';
function projectWithImage() {
  return { ...blankProject({ name: 'Foto privada', category: 'Vivienda', width: 10, depth: 15, description: '' }), referenceImage: { dataUrl: png, widthPx: 1, heightPx: 1, metersPerPixel: 1, originX: 0, originY: 0 } };
}

describe('private cloud reference images (mocked transport)', () => {
  beforeEach(() => {
    vi.resetModules(); vi.clearAllMocks();
    vi.stubEnv('VITE_SUPABASE_URL', 'https://example.supabase.co'); vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'public');
    mocks.auth.mockResolvedValue({ data: { session: { user: { id: 'owner-a' }, access_token: 'test-token' } }, error: null });
    const files = new Map<string, Blob>();
    mocks.upload.mockImplementation(async (path: string, blob: Blob) => { files.set(path, blob); return { error: null }; });
    mocks.download.mockImplementation(async (path: string) => ({ data: files.get(path), error: files.has(path) ? null : new Error('Object missing') }));
    mocks.rpc.mockImplementation((_name: string, args: {p_id:string;p_name:string;p_payload:unknown}) => ({ single: async () => ({data:{id:args.p_id,name:args.p_name,payload:args.p_payload,revision:1,updated_at:new Date().toISOString()},error:null}) }));
  });
  afterEach(() => vi.unstubAllEnvs());

  it('uploads bytes to an owner-scoped private path, stores only metadata, and rehydrates the saved project', async () => {
    const {saveCloudProject} = await import('./services');
    const project = projectWithImage();
    const saved = await saveCloudProject(project, 3);
    const reference = mocks.rpc.mock.calls[0][1].p_payload.referenceImage;
    expect(reference.dataUrl).toBeUndefined();
    expect(reference.storagePath).toMatch(new RegExp(`^owner-a/${project.id}/[a-f0-9]{64}\\.png$`));
    expect(mocks.upload.mock.calls[0][2]).toEqual({contentType:'image/png',upsert:false});
    expect(mocks.rpc.mock.calls[0][1].p_expected_revision).toBe(3);
    expect(saved.payload).toEqual(project);
    expect(JSON.stringify(mocks.rpc.mock.calls[0][1])).not.toContain('base64');
  });

  it('checks SHA256 on download and rejects modified private bytes', async () => {
    const {saveCloudProject,hydrateCloudPayload} = await import('./services');
    await saveCloudProject(projectWithImage());
    const payload = mocks.rpc.mock.calls[0][1].p_payload;
    mocks.download.mockResolvedValue({data:new Blob(['tampered image']),error:null});
    await expect(hydrateCloudPayload(payload)).rejects.toThrow('integridad');
  });

  it('rejects foreign owner paths before a storage download and keeps legacy inline images readable', async () => {
    const {saveCloudProject,hydrateCloudPayload} = await import('./services');
    const project = projectWithImage();
    await saveCloudProject(project);
    const payload = structuredClone(mocks.rpc.mock.calls[0][1].p_payload);
    payload.referenceImage.storagePath = payload.referenceImage.storagePath.replace('owner-a/', 'owner-b/');
    mocks.download.mockClear();
    await expect(hydrateCloudPayload(payload)).rejects.toThrow('inválida');
    expect(mocks.download).not.toHaveBeenCalled();
    expect(await hydrateCloudPayload(project)).toEqual(project);
  });

  it('does not manufacture a successful save when storage fails', async () => {
    const {saveCloudProject} = await import('./services');
    mocks.upload.mockResolvedValue({error:new Error('Storage unavailable')});
    await expect(saveCloudProject(projectWithImage())).rejects.toThrow('Storage unavailable');
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it('downloads one shared photo for 100 versions and never reuses it across accounts', async () => {
    const {saveCloudProject,listCloudVersions} = await import('./services');
    const project = projectWithImage();
    await saveCloudProject(project);
    const payload = mocks.rpc.mock.calls[0][1].p_payload;
    mocks.versions.mockResolvedValue({data:Array.from({length:100}, (_,index) => ({id:`version-${index}`,revision:index+1,created_at:new Date().toISOString(),payload})),error:null});
    mocks.download.mockClear();
    const versions = await listCloudVersions(project.id);
    expect(versions).toHaveLength(100);
    expect(mocks.download).toHaveBeenCalledTimes(1);
    expect(versions[99].payload.referenceImage?.dataUrl).toBe(png);
    mocks.auth.mockResolvedValue({data:{session:{user:{id:'owner-b'},access_token:'other-token'}},error:null});
    await expect(listCloudVersions(project.id)).rejects.toThrow('inválida');
    expect(mocks.download).toHaveBeenCalledTimes(1);
  });
});
