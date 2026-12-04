import { parseProject, type Project } from './engine';
import { getSetting, setSetting } from './storage';
import { getSession, loadCloudProject, saveCloudProject, type CloudProject } from './services';

export type CloudSnapshot = { project: Project; revision: number; updatedAt: string };
export interface CloudSyncDependencies {
  getAccountId: () => Promise<string | null>;
  readRevision: (key: string) => Promise<unknown>;
  writeRevision: (key: string, revision: number) => Promise<void>;
  save: (project: Project, expectedRevision?: number) => Promise<CloudProject>;
  load: (id: string) => Promise<CloudProject>;
}
const defaults: CloudSyncDependencies = {
  getAccountId: async () => (await getSession())?.user.id ?? null,
  readRevision: key => getSetting<unknown>(key, null),
  writeRevision: setSetting,
  save: saveCloudProject,
  load: loadCloudProject,
};
export class CloudConflictError extends Error {
  constructor() {
    super('La copia en la nube cambió o todavía no la has cargado en este dispositivo. Carga y revisa esa versión antes de volver a subir cambios. Tu proyecto local permanece intacto.');
    this.name = 'CloudConflictError';
  }
}
export const cloudRevisionKey = (accountId: string, projectId: string) => `cloud-revision:${encodeURIComponent(accountId)}:${encodeURIComponent(projectId)}`;

/** Treat stored cloud JSON as untrusted input, exactly like a file import. */
export function parseCloudSnapshot(row: CloudProject, requestedId: string): CloudSnapshot {
  if (!row || row.id !== requestedId || !Number.isSafeInteger(row.revision) || row.revision < 1 || typeof row.updated_at !== 'string' || !Number.isFinite(Date.parse(row.updated_at))) {
    throw new Error('La nube devolvió una versión de proyecto inválida. No se modificó la copia local.');
  }
  const project = parseProject(row.payload);
  if (project.id !== row.id || project.name !== row.name) throw new Error('Los datos del proyecto no coinciden con la versión en la nube.');
  return { project, revision: row.revision, updatedAt: row.updated_at };
}

/** Only revisions successfully saved or explicitly imported become the editing base. */
export function createCloudSync(accountId: string, deps: CloudSyncDependencies = defaults, projectLimit = 1) {
  if (!accountId) throw new Error('Inicia sesión antes de sincronizar.');
  const assertAccount = async () => {
    if (await deps.getAccountId() !== accountId) throw new Error('La sesión cambió. Vuelve a abrir tu cuenta antes de sincronizar.');
  };
  return {
    async upload(value: Project): Promise<CloudSnapshot> {
      const project = parseProject(value);
      await assertAccount();
      const key = cloudRevisionKey(accountId, project.id);
      const known = await deps.readRevision(key);
      // Missing/corrupt metadata never adopts an unseen server revision.
      const expected = typeof known === 'number' && Number.isSafeInteger(known) && known > 0 ? known : undefined;
      await assertAccount();
      let row: CloudProject;
      try { row = await deps.save(project, expected); }
      catch (error) {
        const failure = error as { code?: string; message?: string };
        if (failure?.code === '40001' || failure?.code === '23505' || /conflict/i.test(failure?.message ?? '')) throw new CloudConflictError();
        throw error;
      }
      const snapshot = parseCloudSnapshot(row, project.id);
      await assertAccount();
      await deps.writeRevision(key, snapshot.revision);
      return snapshot;
    },
    async preview(projectId: string): Promise<CloudSnapshot> {
      await assertAccount();
      const snapshot = parseCloudSnapshot(await deps.load(projectId), projectId);
      await assertAccount();
      // Previewing alone must not grant permission to overwrite the remote revision.
      return snapshot;
    },
    async importSnapshot(snapshot: CloudSnapshot, localProjects: Project[], replaceExisting: boolean, onImport: (project: Project) => Promise<void>) {
      await assertAccount();
      const project = parseProject(snapshot.project);
      if (!Number.isSafeInteger(snapshot.revision) || snapshot.revision < 1) throw new Error('Versión en la nube inválida.');
      const existing = localProjects.some(local => local.id === project.id);
      if (!existing && localProjects.length >= projectLimit) throw new Error('Gratis permite 1 proyecto activo en este dispositivo. Exporta y elimina el anterior antes de importar otro.');
      if (existing && !replaceExisting) throw new Error('Confirma que deseas sustituir la copia local por esta versión.');
      await onImport(project);
      await assertAccount();
      await deps.writeRevision(cloudRevisionKey(accountId, project.id), snapshot.revision);
      return project;
    },
  };
}
