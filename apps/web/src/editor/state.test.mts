import type { Project, Scene, SceneTake, TextElement } from '@openheygen/contracts';
import type { StudioStore } from '@openheygen/studio-core';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { move, resize } from './geometry.ts';
import { type EditorState, openProject } from './state.ts';

const text = (id: string): TextElement => ({ id, name: id, type: 'text', text: id, color: '#000', size: 40, weight: 600, align: 'left', x: 0, y: 0, w: 0.5, h: 0.1, from: 0, to: 1 });
const scene = (id: string, script = ''): Scene => ({ id, script, avatarId: null, voice: null, audioAssetId: null, motionPrompt: '', background: { kind: 'color', color: '#fff' }, layout: { mode: 'full', radius: 0, x: 0.5, y: 0.5, scale: 1 }, elements: [text(`${id}-t`)], take: null });
const project = (): Project => ({ schemaVersion: 1, id: 'p', title: 'T', aspect: '16:9', scenes: [scene('a'), scene('b')], captions: { enabled: true, styleId: 'x', y: 0.8 }, music: null, brandKitId: null, createdAt: 1, updatedAt: 1 });
const take = (inputHash: string): SceneTake => ({ inputHash, segments: [], words: [], durationSec: 1, createdAt: 1, talkingPhotoProviderId: null });

function memoryStore() {
  const rows = new Map<string, Project>([['p', project()]]);
  const store = { projects: {
    get: async (id: string) => rows.get(id), put: async (p: Project) => { rows.set(p.id, p); }, remove: async (id: string) => { rows.delete(id); }, list: async () => [...rows.values()],
  }, subscribe: () => () => {} } as unknown as StudioStore;
  return { store, rows };
}
let rows: Map<string, Project>; let store: StudioStore; let state: EditorState;
const current = () => state.getSnapshot();
beforeEach(async () => { ({ rows, store } = memoryStore()); state = (await openProject(store, 'p'))!; });

describe('history', () => {
  it('merges typing into one step, and starts a new step after a pause', () => {
    vi.useFakeTimers();
    try {
      for (const s of ['H', 'He', 'Hey']) state.updateScene('a', { script: s }, { key: 'script:a' });
      vi.advanceTimersByTime(1500);
      state.updateScene('a', { script: 'Hey you' }, { key: 'script:a' });
      state.undo(); expect(current().project.scenes[0]!.script).toBe('Hey');
      state.undo(); expect(current().project.scenes[0]!.script).toBe('');
      expect(current().canUndo).toBe(false);
      state.redo(); state.redo(); expect(current().project.scenes[0]!.script).toBe('Hey you');
      expect(current().canRedo).toBe(false);
    } finally { vi.useRealTimers(); }
  });
  it('drops redo after a new edit, and ignores edits that change nothing', () => {
    state.updateScene('a', { script: 'one' }); state.undo(); state.updateScene('a', { script: 'two' });
    expect(current().canRedo).toBe(false);
    state.moveScene('a', -1);
    state.undo(); expect(current().canUndo).toBe(false);
  });
  it('never loses a paid take to undo', () => {
    const before = current().project.scenes[0]!;
    state.updateScene('a', { background: { kind: 'color', color: '#000' } });
    state.setTake('a', before, take('h1'));
    state.undo(); expect(current().project.scenes[0]!).toMatchObject({ background: { color: '#fff' }, take: { inputHash: 'h1' } });
  });
  it('gives each script its own take back on undo', () => {
    state.setTake('a', current().project.scenes[0]!, take('old'));
    state.updateScene('a', { script: 'new' });
    state.setTake('a', current().project.scenes[0]!, take('new'));
    state.undo(); expect(current().project.scenes[0]!.take!.inputHash).toBe('old');
    state.redo(); expect(current().project.scenes[0]!.take!.inputHash).toBe('new');
  });
  it('does not overwrite the current take when inputs changed mid-generation', () => {
    const before = current().project.scenes[0]!;
    state.setTake('a', before, take('old'));
    state.updateScene('a', { script: 'edited while running' });
    state.setTake('a', before, take('stale'));
    expect(current().project.scenes[0]!.take!.inputHash).toBe('old');
  });
});

describe('scenes and selection', () => {
  it('selects a neighbour when the selected scene goes, and keeps the last scene', () => {
    state.select('b'); state.removeScene('b'); expect(current().sceneId).toBe('a');
    state.removeScene('a'); expect(current().project.scenes).toHaveLength(1);
  });
  it('clears the selection when the element is gone after undo', () => {
    state.addElements('a', [text('n')]); expect(current().elementId).toBe('n');
    state.undo(); expect(current().elementId).toBeNull();
  });
  it('moves a layer in the paint order, and ignores places that do not exist', () => {
    state.addElements('a', [text('n'), text('m')]); const ids = () => current().project.scenes[0]!.elements.map((e) => e.id);
    state.moveElement('a', 'm', 0); expect(ids()).toEqual(['m', 'a-t', 'n']); state.undo(); expect(ids()).toEqual(['a-t', 'n', 'm']);
    state.moveElement('a', 'm', 3); state.undo(); expect(ids()).toEqual(['a-t']);
  });
  it('keeps notes in undo, and deletes them with their scene', () => {
    const note = { id: 'n', sceneId: 'b', text: 'Check', createdAt: 1, done: false };
    state.setNotes((notes) => [...notes, note]); state.setNotes((notes) => notes.map((n) => ({ ...n, done: true }))); state.undo(); expect(current().project.notes).toEqual([note]);
    state.removeScene('b'); expect(current().project.notes).toEqual([]); state.undo(); expect(current().project.notes).toEqual([note]);
  });
  it('inserts after the given scene', () => {
    state.addScene(scene('c'), 'a'); expect(current().project.scenes.map((s) => s.id)).toEqual(['a', 'c', 'b']);
  });
});

describe('saving', () => {
  it('saves, then reports saved', async () => {
    state.updateScene('a', { script: 'hi' }); expect(current().save).toBe('unsaved');
    await state.flush(); expect(current().save).toBe('saved'); expect(rows.get('p')!.scenes[0]!.script).toBe('hi');
    expect(rows.get('p')!.updatedAt).toBeGreaterThan(1);
  });
  it('does not overwrite a newer copy from another tab', async () => {
    const other = (await openProject(store, 'p'))!;
    other.updateScene('a', { script: 'theirs' }); await other.flush();
    state.updateScene('a', { script: 'mine' }); await state.flush();
    expect(current().conflict).toBe('newer'); expect(rows.get('p')!.scenes[0]!.script).toBe('theirs');
    await state.keepMine();
    expect(current().conflict).toBeNull(); expect(rows.get('p')!.scenes[0]!.script).toBe('mine');
    other.updateScene('b', { script: 'x' }); await other.flush();
    expect(other.getSnapshot().conflict).toBe('newer');
    expect(await other.loadLatest()).toBe(true); expect(other.getSnapshot().project.scenes[0]!.script).toBe('mine');
  });
  it('does not bring back a project deleted elsewhere', async () => {
    rows.delete('p'); state.updateScene('a', { script: 'mine' }); await state.flush();
    expect(current().conflict).toBe('deleted'); expect(rows.has('p')).toBe(false);
  });
  it('stops saving once abandoned', async () => {
    state.updateScene('a', { script: 'x' }); await state.abandon(); rows.delete('p'); await state.flush(); expect(rows.has('p')).toBe(false);
  });
  it('reports a failed save and recovers', async () => {
    const put = store.projects.put; store.projects.put = async () => { throw new Error('full'); };
    state.updateScene('a', { script: 'x' }); await state.flush(); expect(current().save).toBe('failed');
    store.projects.put = put; await state.flush(); expect(current().save).toBe('saved');
  });
});

describe('geometry', () => {
  const box = { x: 0.2, y: 0.2, w: 0.4, h: 0.2 };
  it('snaps the middle of a box to the middle of the frame', () => {
    expect(move(box, 0.095, 0, 0.01, 0.01)).toEqual({ box: { ...box, x: 0.3 }, guideX: true, guideY: false });
  });
  it('keeps part of the box on the frame', () => { const { box: b } = move(box, 5, -5); expect(b.x).toBeLessThan(1); expect(b.y + b.h).toBeGreaterThan(0); });
  it('holds the opposite corner still', () => {
    const b = resize(box, 'nw', 0.1, 0.1); expect(b.x + b.w).toBeCloseTo(0.6); expect(b.y + b.h).toBeCloseTo(0.4);
    expect(resize(box, 'e', -9, 0)).toMatchObject({ x: 0.2, w: 0.02 });
  });
  it('keeps the shape when asked', () => { const b = resize(box, 'se', 0.4, 0, true); expect(b.w / b.h).toBeCloseTo(2); });
});
