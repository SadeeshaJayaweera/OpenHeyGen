import 'fake-indexeddb/auto';
import type { Project } from '@openheygen/contracts';
import { expect, test, vi } from 'vitest';
import type { StudioCore } from '../src/api.ts';
import * as core from '../src/index.ts';
import { openStore, type DbMigration } from '../src/store.ts';
import { createProject, createScene, migrateProject } from '../src/project.ts';

test('index exports the whole StudioCore contract', () => { const typed: StudioCore = core; expect(typed.CAPTION_STYLES.length).toBeGreaterThanOrEqual(6); });

test('saves, lists newest first, removes and notifies', async () => {
  const store = await openStore('basic'); const seen: string[] = [];
  const off = store.subscribe((c) => seen.push(c));
  await store.projects.put({ ...createProject(), id: 'old', updatedAt: 1 });
  await store.projects.put({ ...createProject(), id: 'new', updatedAt: 2 });
  expect((await store.projects.list()).map((p) => p.id)).toEqual(['new', 'old']);
  await store.projects.remove('old'); off(); await store.projects.remove('new');
  expect(seen).toEqual(['projects', 'projects', 'projects']);
  expect(await store.projects.get('new')).toBeUndefined();
});

test('blobs survive reopening', async () => {
  const a = await (await openStore('blobs')).addAsset({ kind: 'audio', name: 'a.wav', blob: new Blob(['abc'], { type: 'audio/wav' }) });
  const back = await (await openStore('blobs')).assets.get(a.id);
  expect(back?.name).toBe('a.wav'); expect(back?.blob.type).toBe('audio/wav'); expect(await back?.blob.text()).toBe('abc');
});

test('a database upgrade keeps data, and the older tab reconnects or fails clearly', async () => {
  const v1: DbMigration = (db) => { for (const n of ['projects', 'avatars', 'assets', 'brandKits', 'exports']) db.createObjectStore(n, { keyPath: 'id' }); };
  const v2 = vi.fn<DbMigration>((_db, tx) => { tx.objectStore('projects').createIndex('title', 'title'); });
  const old = await openStore('up', [v1]);
  await old.projects.put({ ...createProject(), id: 'p' });
  const next = await openStore('up', [v1, v2]);
  expect(v2).toHaveBeenCalledOnce(); expect((await next.projects.get('p'))?.id).toBe('p');
  await expect(old.projects.list()).rejects.toThrow();
});

test('permission for a recording from the first release moves to the recording', async () => {
  const v1: DbMigration = (db) => { for (const n of ['projects', 'avatars', 'assets', 'brandKits', 'exports']) db.createObjectStore(n, { keyPath: 'id' }); };
  const old = await openStore('consent', [v1]); const blob = new Blob(['abc'], { type: 'audio/wav' });
  const [asked, unasked] = [await old.addAsset({ kind: 'audio', name: 'a', blob }), await old.addAsset({ kind: 'audio', name: 'b', blob })];
  const scene = (audioAssetId: string, attestedAt: number) => ({ ...createScene(), audioAssetId, audioConsent: { basis: 'self', attestedAt } });
  await old.projects.put({ ...createProject(), scenes: [scene(asked.id, 5), scene(unasked.id, 0), scene('gone', 5)] });
  const next = await openStore('consent');
  expect((await next.assets.get(asked.id))).toMatchObject({ name: 'a', consent: { basis: 'self', attestedAt: 5 } }); expect(await (await next.assets.get(asked.id))!.blob.text()).toBe('abc');
  expect((await next.assets.get(unasked.id))!.consent).toBeUndefined(); expect(await next.projects.list()).toHaveLength(1);
});

test('one unreadable project does not hide the others', async () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  const store = await openStore('future');
  await store.projects.put({ ...createProject(), id: 'ok' });
  await store.projects.put({ ...createProject(), id: 'later', schemaVersion: 99 } as unknown as Project);
  expect((await store.projects.list()).map((p) => p.id)).toEqual(['ok']);
  await expect(store.projects.get('later')).rejects.toThrow(/newer version/); expect(warn).toHaveBeenCalled();
});

test('project migrations run in order', () => {
  const steps = { 1: (d: Record<string, unknown>) => ({ ...d, a: 1 }), 2: (d: Record<string, unknown>) => ({ ...d, b: d.a }) };
  expect(migrateProject({ schemaVersion: 1 }, steps, 3)).toEqual({ schemaVersion: 3, a: 1, b: 1 });
  expect(() => migrateProject({ schemaVersion: 0 })).toThrow(/cannot read/);
});

test('notes are cleaned when a project is opened, and are not part of a scene', async () => {
  const project = createProject(); const sceneId = project.scenes[0]!.id; const good = { id: 'n', sceneId, text: 'Check the date', createdAt: 5, done: false };
  expect('notes' in migrateProject(project)).toBe(false);
  const bad = [null, 7, 'x', { ...good, id: '' }, { ...good, id: 'other', sceneId: 'gone' }, { ...good, id: 'blank', text: ' ' }, { ...good, text: 'same id' }];
  expect(migrateProject({ ...project, notes: [good, ...bad] }).notes).toEqual([good]);
  expect(migrateProject({ ...project, notes: 'all of them' }).notes).toEqual([]);
  expect(migrateProject({ ...project, notes: [{ ...good, text: 'x'.repeat(9000), createdAt: Infinity, done: 'yes', extra: 1 }] }).notes).toEqual([{ ...good, text: 'x'.repeat(2000), createdAt: 0 }]);
  const store = await openStore('notes'); await store.projects.put({ ...project, notes: [good] }); expect((await store.projects.get(project.id))?.notes).toEqual([good]);
});

test('a damaged folder or trash mark is dropped when a project is opened', () => {
  const project = createProject();
  expect(migrateProject({ ...project, folderId: 'f', trashedAt: 7 })).toMatchObject({ folderId: 'f', trashedAt: 7 });
  for (const bad of ['', 5, {}, null]) expect(migrateProject({ ...project, folderId: bad }).folderId).toBeUndefined();
  for (const bad of [0, -1, NaN, '7', true, null]) expect(migrateProject({ ...project, trashedAt: bad }).trashedAt).toBeUndefined();
});

test('copying a scene gives new ids and shares nothing', () => {
  const from = { ...createScene(), elements: [{ id: 'e', name: 'Box', type: 'shape' as const, shape: 'rect' as const, color: '#000', x: 0, y: 0, w: 1, h: 1, from: 0, to: 1 }] };
  const copy = createScene(from);
  expect(copy.id).not.toBe(from.id); expect(copy.elements[0]!.id).not.toBe('e'); expect(copy.layout).toEqual(from.layout); expect(copy.layout).not.toBe(from.layout);
});

test('broadcasts writes to other tabs via BroadcastChannel', async () => {
  const [a, b] = [await openStore('sync'), await openStore('sync')];
  const seenB: string[] = [];
  const off = b.subscribe((c) => seenB.push(c));
  await a.projects.put({ ...createProject(), id: 'p1', updatedAt: 1 });
  await new Promise((r) => setTimeout(r, 20));
  off();
  expect(seenB).toEqual(['projects']);
});
