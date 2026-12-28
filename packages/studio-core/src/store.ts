/** Projects and files, kept in the browser with IndexedDB. */
import type { Asset, Avatar, BrandKit, Consent, ExportedVideo, Project } from '@openheygen/contracts';
import type { Collection, PendingJob, StudioStore } from './api.ts';
import { probeMedia } from './media.ts';
import { hasConsent, migrateProject } from './project.ts';

const FIRST_COLLECTIONS = ['projects', 'avatars', 'assets', 'brandKits', 'exports'] as const;
type CollectionName = (typeof FIRST_COLLECTIONS)[number] | 'jobs';

/**
 * Database upgrades. Entry n moves the database from version n to n + 1. Append only, never edit a released entry.
 * Changes to the shape of a project belong in migrateProject instead.
 */
export type DbMigration = (db: IDBDatabase, tx: IDBTransaction) => void;
const DB_MIGRATIONS: DbMigration[] = [
  (db) => { for (const name of FIRST_COLLECTIONS) db.createObjectStore(name, { keyPath: 'id' }); },
  (db) => { db.createObjectStore('jobs', { keyPath: 'id' }); },
  // The first release kept the permission for a recording on the scene. It belongs to the recording, which several scenes can share.
  (_db, tx) => {
    const assets = tx.objectStore('assets'); const projects = tx.objectStore('projects').getAll() as IDBRequest<Array<{ scenes?: Array<{ audioAssetId?: string | null; audioConsent?: Consent }> }>>;
    projects.onsuccess = () => { for (const { audioAssetId, audioConsent } of projects.result.flatMap((p) => p.scenes ?? [])) {
      if (!audioAssetId || !hasConsent({ consent: audioConsent })) continue;
      const found = assets.get(audioAssetId) as IDBRequest<Asset | undefined>;
      found.onsuccess = () => { if (found.result && !hasConsent(found.result)) assets.put({ ...found.result, consent: audioConsent }); };
    } };
  },
];

const request = <T>(req: IDBRequest<T>) => new Promise<T>((resolve, reject) => { req.onsuccess = () => resolve(req.result); req.onerror = () => reject(req.error); });

function openDb(name: string, migrations: DbMigration[]): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(name, migrations.length);
    req.onupgradeneeded = (e) => { for (let v = e.oldVersion; v < migrations.length; v++) migrations[v]!(req.result, req.transaction!); };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function writeError(error: DOMException | null): Error {
  return error?.name === 'QuotaExceededError'
    ? new Error('Your browser is out of storage space. Delete videos or files you no longer need, then try again.')
    : new Error('Your browser could not save this. Reload the page and try again.', { cause: error });
}

/** Lists are newest first. `migrations` is a parameter so upgrades can be tested. */
export async function openStore(name = 'ov-studio', migrations: DbMigration[] = DB_MIGRATIONS): Promise<StudioStore> {
  let db = await openDb(name, migrations);
  let open = true;
  // Close when another tab needs to upgrade or the browser drops the connection. The next call opens it again.
  const watch = () => { db.onversionchange = () => { db.close(); open = false; }; db.onclose = () => { open = false; }; };
  watch();
  let reopening: Promise<void> | null = null;
  const connection = async () => {
    if (!open) await (reopening ??= openDb(name, migrations).then((next) => { db = next; open = true; watch(); }).finally(() => { reopening = null; }));
    return db;
  };
  const listeners = new Set<(collection: string) => void>();
  const notify = (store: string) => { for (const listener of [...listeners]) listener(store); };
  const channel = typeof BroadcastChannel === 'function' ? new BroadcastChannel(`openheygen.store.${name}`) : null;
  if (channel) channel.onmessage = (e) => { if (typeof e.data === 'string') notify(e.data); };

  function collection<T extends { id: string; createdAt: number; updatedAt?: number }>(store: CollectionName, read: (raw: T) => T = (v) => v): Collection<T> {
    const write = async (action: (s: IDBObjectStore) => void) => {
      const tx = (await connection()).transaction(store, 'readwrite');
      await new Promise<void>((resolve, reject) => {
        tx.oncomplete = () => resolve();
        tx.onabort = () => reject(writeError(tx.error));
        action(tx.objectStore(store));
      });
      notify(store);
      try { channel?.postMessage(store); } catch { /* channel closed */ }
    };
    const reader = async () => (await connection()).transaction(store).objectStore(store);
    return {
      async list() {
        const rows = await request((await reader()).getAll() as IDBRequest<T[]>);
        return rows.flatMap((row) => {
          // One unreadable document must not hide the others.
          try { return [read(row)]; } catch (e) { console.warn(`Skipped ${store} item ${row.id}.`, e); return []; }
        }).sort((a, b) => (b.updatedAt ?? b.createdAt) - (a.updatedAt ?? a.createdAt));
      },
      async get(id) {
        const row = await request((await reader()).get(id) as IDBRequest<T | undefined>);
        return row && read(row);
      },
      put: (value) => write((s) => s.put(value)),
      remove: (id) => write((s) => s.delete(id)),
    };
  }

  const assets = collection<Asset>('assets');
  return {
    projects: collection<Project>('projects', migrateProject), avatars: collection<Avatar>('avatars'), assets,
    brandKits: collection<BrandKit>('brandKits'), exports: collection<ExportedVideo>('exports'), jobs: collection<PendingJob>('jobs'),
    async addAsset({ kind, name: assetName, blob }) {
      const asset: Asset = { id: crypto.randomUUID(), kind, name: assetName, blob, ...await probeMedia(kind, blob), createdAt: Date.now() };
      await assets.put(asset);
      return asset;
    },
    subscribe(listener) { listeners.add(listener); return () => { listeners.delete(listener); }; },
  };
}
