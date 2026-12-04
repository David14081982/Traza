import { describe, expect, it, vi } from 'vitest';
import { blankProject, type Project } from './engine';
import { CloudConflictError, cloudRevisionKey, createCloudSync, parseCloudSnapshot, type CloudSyncDependencies } from './cloudSync';
import type { CloudProject } from './services';

const project = () => blankProject({ name: 'Casa', category: 'Vivienda', width: 10, depth: 15, description: 'Casa de un nivel' });
const row = (value: Project, revision = 1): CloudProject => ({ id: value.id, name: value.name, payload: value, revision, updated_at: new Date().toISOString() });
function harness() {
  let account = 'account-a';
  const settings = new Map<string, unknown>();
  const save = vi.fn<CloudSyncDependencies['save']>(async (value, expected) => row(value, (expected ?? 0) + 1));
  const load = vi.fn<CloudSyncDependencies['load']>();
  const writeRevision = vi.fn<CloudSyncDependencies['writeRevision']>(async (key, revision) => { settings.set(key, revision); });
  const deps: CloudSyncDependencies = { getAccountId: async () => account, readRevision: async key => settings.get(key), writeRevision, save, load };
  return { settings, save, load, writeRevision, deps, switchAccount: (value: string) => { account = value; }, sync: createCloudSync(account, deps) };
}

describe('manual cloud synchronization without unseen overwrites', () => {
  it('uploads a first copy without borrowing a remote revision', async () => {
    const h = harness(), p = project();
    await h.sync.upload(p);
    expect(h.save).toHaveBeenCalledWith(p, undefined);
    expect(h.load).not.toHaveBeenCalled();
    expect(h.settings.get(cloudRevisionKey('account-a', p.id))).toBe(1);
    await h.sync.upload({ ...p, name: 'Casa editada' });
    expect(h.save).toHaveBeenLastCalledWith(expect.objectContaining({ name: 'Casa editada' }), 1);
    expect(h.settings.get(cloudRevisionKey('account-a', p.id))).toBe(2);
  });
  it('keeps revision metadata separate across accounts', async () => {
    const h = harness(), p = project();
    h.settings.set(cloudRevisionKey('account-b', p.id), 10);
    await h.sync.upload(p);
    expect(h.save).toHaveBeenCalledWith(p, undefined);
    expect(h.settings.get(cloudRevisionKey('account-b', p.id))).toBe(10);
  });
  it('retains the known base on conflict and never fetches then retries an overwrite', async () => {
    const h = harness(), p = project();
    h.settings.set(cloudRevisionKey('account-a', p.id), 3);
    h.save.mockRejectedValue({ code: '40001', message: 'Conflict: current revision is 4' });
    await expect(h.sync.upload(p)).rejects.toBeInstanceOf(CloudConflictError);
    expect(h.save).toHaveBeenCalledTimes(1);
    expect(h.save).toHaveBeenCalledWith(p, 3);
    expect(h.load).not.toHaveBeenCalled();
    expect(h.writeRevision).not.toHaveBeenCalled();
    expect(h.settings.get(cloudRevisionKey('account-a', p.id))).toBe(3);
  });
  it('previewing a newer cloud copy does not authorize overwriting it', async () => {
    const h = harness(), p = project();
    h.load.mockResolvedValue(row(p, 7));
    const snapshot = await h.sync.preview(p.id);
    expect(snapshot.revision).toBe(7);
    expect(h.writeRevision).not.toHaveBeenCalled();
    await h.sync.upload(p);
    expect(h.save).toHaveBeenCalledWith(p, undefined);
  });
  it('requires explicit confirmation to replace an existing local project', async () => {
    const h = harness(), p = project(), onImport = vi.fn();
    const snapshot = parseCloudSnapshot(row(p, 4), p.id);
    await expect(h.sync.importSnapshot(snapshot, [p], false, onImport)).rejects.toThrow('Confirma');
    expect(onImport).not.toHaveBeenCalled();
    expect(h.writeRevision).not.toHaveBeenCalled();
    await h.sync.importSnapshot(snapshot, [p], true, onImport);
    expect(onImport).toHaveBeenCalledWith(p);
    expect(h.settings.get(cloudRevisionKey('account-a', p.id))).toBe(4);
  });
  it('preserves the one-project local policy even when replacement is requested', async () => {
    const h = harness(), p = project(), another = project(), onImport = vi.fn();
    const snapshot = parseCloudSnapshot(row(p), p.id);
    await expect(h.sync.importSnapshot(snapshot, [another], true, onImport)).rejects.toThrow('1 proyecto');
    expect(onImport).not.toHaveBeenCalled();
  });
  it('records an imported revision only after local persistence succeeds', async () => {
    const h = harness(), p = project(), onImport = vi.fn().mockRejectedValue(new Error('Disk full'));
    const snapshot = parseCloudSnapshot(row(p, 8), p.id);
    await expect(h.sync.importSnapshot(snapshot, [], false, onImport)).rejects.toThrow('Disk full');
    expect(h.writeRevision).not.toHaveBeenCalled();
    onImport.mockResolvedValue(undefined);
    await h.sync.importSnapshot(snapshot, [], false, onImport);
    await h.sync.upload(p);
    expect(h.save).toHaveBeenCalledWith(p, 8);
  });
  it('rejects cloud payloads outside the architectural model before import', async () => {
    const h = harness(), p = project();
    h.load.mockResolvedValue({ ...row(p), payload: { ...p, rooms: [{ script: 'not architecture' }] } });
    await expect(h.sync.preview(p.id)).rejects.toThrow();
    expect(h.writeRevision).not.toHaveBeenCalled();
    expect(() => parseCloudSnapshot({ ...row(p), revision: -1 }, p.id)).toThrow();
    expect(() => parseCloudSnapshot({ ...row(p), payload: { ...p, id: 'different-id' } }, p.id)).toThrow('no coinciden');
  });
  it('rejects requests after sign-out or account changes', async () => {
    const h = harness(), p = project();
    h.switchAccount('account-b');
    await expect(h.sync.upload(p)).rejects.toThrow('sesión cambió');
    expect(h.save).not.toHaveBeenCalled();
  });
  it('does not store another account revision when session changes in flight', async () => {
    const h = harness(), p = project();
    h.save.mockImplementation(async value => { h.switchAccount('account-b'); return row(value); });
    await expect(h.sync.upload(p)).rejects.toThrow('sesión cambió');
    expect(h.writeRevision).not.toHaveBeenCalled();
  });
  it('fails safe if local revision metadata is corrupted', async () => {
    const h = harness(), p = project();
    h.settings.set(cloudRevisionKey('account-a', p.id), '50');
    await h.sync.upload(p);
    expect(h.save).toHaveBeenCalledWith(p, undefined);
  });
});
