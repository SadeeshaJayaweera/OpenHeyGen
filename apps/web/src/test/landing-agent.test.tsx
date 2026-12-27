// @vitest-environment jsdom
/** The public page at the bare address, and the video agent it hands its prompt to. */
import 'fake-indexeddb/auto';
import { existsSync, readFileSync } from 'node:fs';
import type { ProviderAdapter } from '@openheygen/contracts';
import { createProject, openStore, type StudioStore } from '@openheygen/studio-core';
import { act } from 'react';
import { createRoot, type Root as ReactRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { features } from '../features.ts';
import { Root } from '../root.tsx';
import { AppProvider } from '../services.tsx';
import { setUpBrowser } from './browser.ts';

const fake = vi.hoisted(() => ({ asked: [] as Array<{ instruction: string; targetSeconds?: number }>, scenes: [] as string[] }));
vi.mock('@openheygen/providers', async (load) => {
  const real = await load<typeof import('@openheygen/providers')>();
  const writer: ProviderAdapter = {
    manifest: { id: 'writer', name: 'Writer', tagline: 'Test source.', location: 'remote', stages: ['script'], worksInBrowser: true, dataSent: 'Your brief.', credentials: [{ key: 'apiKey', label: 'API key', secret: true, required: true }] },
    check: async () => ({ ok: true, message: 'Works.' }),
    script: { write: async (request) => { fake.asked.push(request); return { scenes: fake.scenes }; } },
  };
  const speaker: ProviderAdapter = { ...writer, manifest: { ...writer.manifest, id: 'speaker', name: 'Speaker', stages: ['voice'] }, voice: { maxChars: 5000, listVoices: async () => [], estimate: () => ({ usd: 0, note: '' }), speak: async () => { throw new Error('Not used here.'); } } };
  const providers = [...real.providers, writer, speaker];
  return { ...real, providers, getProvider: (id: string) => providers.find((p) => p.manifest.id === id) };
});

let store: StudioStore; let root: ReactRoot; let n = 0; const errors = vi.spyOn(console, 'error');
beforeEach(async () => {
  setUpBrowser(); localStorage.clear(); sessionStorage.clear(); errors.mockClear(); document.body.innerHTML = '<div id="root"></div>'; delete document.documentElement.dataset.theme;
  Object.assign(fake, { asked: [], scenes: [] }); store = await openStore(`landing-${n++}`);
});
afterEach(async () => { await act(async () => root.unmount()); });

async function open(hash: string): Promise<void> {
  location.hash = hash; root = createRoot(document.getElementById('root')!);
  await act(async () => root.render(<AppProvider store={store}><Root /></AppProvider>));
}
async function until<T>(what: string, find: () => T | null | undefined | false | Promise<T | null | undefined | false>): Promise<T> {
  for (let i = 0; i < 400; i++) { const hit = await find(); if (hit) return hit; await act(async () => { await new Promise((r) => { setTimeout(r, 10); }); }); }
  throw new Error(`Never found: ${what} on ${location.hash}. On screen: ${document.body.textContent?.slice(0, 1000)}`);
}
const one = <T extends Element = HTMLElement>(css: string) => until<T>(css, () => document.querySelector<T>(css));
const press = async (name: string) => { const b = await until(`button ${name}`, () => [...document.querySelectorAll('button')].find((e) => (e.getAttribute('aria-label') ?? e.textContent ?? '').trim() === name)); expect(b.disabled).toBe(false); await act(async () => b.click()); };
async function type(e: Element, value: string): Promise<void> {
  const proto = e instanceof HTMLTextAreaElement ? HTMLTextAreaElement : e instanceof HTMLSelectElement ? HTMLSelectElement : HTMLInputElement;
  await act(async () => { Object.getOwnPropertyDescriptor(proto.prototype, 'value')!.set!.call(e, value); e.dispatchEvent(new Event(e instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true })); });
}
const scripts = () => [...document.querySelectorAll<HTMLTextAreaElement>('.ag-plan textarea')].map((t) => t.value);
const saved = () => until('the project', async () => (await store.projects.list())[0]);
const useWriter = () => { localStorage.setItem('ov.settings', JSON.stringify({ sources: { script: 'writer' } })); sessionStorage.setItem('ov.keys.writer', '{"apiKey":"k"}'); };

test('the bare address is the public page, always light, and the app takes over with the chosen theme', async () => {
  localStorage.setItem('ov.settings', JSON.stringify({ theme: 'dark' })); await open('');
  expect((await one('.site h1')).textContent).toBe('Turn your script into an avatar video'); expect(document.title).toMatch(/^OpenHeyGen: /);
  expect(document.documentElement.dataset.theme).toBe('light');
  await act(async () => { location.hash = '#/home'; }); await one('.sh-app[data-page=home]'); await until('the dark theme', () => document.documentElement.dataset.theme === 'dark');
  await act(async () => { location.hash = '#/'; }); await one('.site'); expect(document.documentElement.dataset.theme).toBe('light'); expect(errors.mock.calls).toEqual([]);
});

test('the header and footer use the mark and wordmark from the README brand kit', async () => {
  await open('#/');
  for (const [section, asset] of [['header', 'mark.svg'], ['footer', 'logo-on-light.svg']]) {
    const image = await one<HTMLImageElement>(`${section} .site-brand img`);
    expect(readFileSync(`apps/web/public/${image.getAttribute('src')}`, 'utf8')).toBe(readFileSync(`docs/brand/${asset}`, 'utf8'));
  }
});

test('every link of the public page leads to a page or a file that exists, and it says who it is not', async () => {
  await open('#/'); await one('.site'); const links = new Set<string>(); const pages = features.map((f) => f.page);
  const collect = () => document.querySelectorAll('a[href]').forEach((a) => links.add(a.getAttribute('href')!));
  collect(); for (const menu of ['Platform', 'Use cases', 'Developers', 'Resources', 'Open menu']) { await press(menu); collect(); }
  for (const href of links) {
    const page = /^#\/([\w-]*)/.exec(href)?.[1]; const file = /\/blob\/main\/([^#]+)/.exec(href)?.[1];
    if (page) expect(pages, href).toContain(page); if (file) expect(existsSync(file), href).toBe(true); if (!href.startsWith('#')) expect(href).toMatch(/^https:\/\/github\.com\/imagine-art\/OpenHeyGen/);
  }
  expect(links.size).toBeGreaterThan(20); expect(document.querySelector('footer')!.textContent).toContain('Not affiliated with HeyGen');
  for (const img of document.querySelectorAll('.site img')) expect(existsSync(`apps/web/public/${img.getAttribute('src')}`), img.outerHTML).toBe(true);
});

test('the prompt of the public page arrives at the agent, which divides it without a source and sends nothing', async () => {
  await open('#/'); await type(await one('#video-script'), 'Welcome to the team.\n\nHere is your first day.');
  await press('Aspect ratio: 16:9');
  const portrait = await until('the portrait option', () => [...document.querySelectorAll<HTMLButtonElement>('[role=menuitemradio]')].find((option) => option.textContent?.startsWith('9:16')));
  await act(async () => portrait.click());
  await press('Plan my video');
  const brief = await one<HTMLTextAreaElement>('.ag-card textarea'); expect(brief.value).toBe('Welcome to the team.\n\nHere is your first day.'); expect(location.hash).toBe('#/agent');
  await press('Make the storyboard'); await one('.ag-plan'); expect(scripts()).toEqual(['Welcome to the team.', 'Here is your first day.']); expect(fake.asked).toEqual([]); expect(document.activeElement?.id).toBe('ag-plan');
  await press('Move scene 2 up'); await press('Add a scene'); await type(document.querySelectorAll('.ag-plan textarea')[2]!, 'See you soon.'); await press('Remove scene 2');
  expect(scripts()).toEqual(['Here is your first day.', 'See you soon.']); await press('Open in the studio');
  const project = await saved(); expect(project).toMatchObject({ title: 'Welcome to the team', aspect: '9:16' }); expect(project.scenes.map((s) => s.script)).toEqual(['Here is your first day.', 'See you soon.']);
  await until('the studio', () => location.hash === `#/studio/${project.id}` && document.querySelector('textarea.ed-text'));
});

test('with a script source the agent writes scenes from the brief, style and length, and uses the chosen avatar and brand system', async () => {
  useWriter(); fake.scenes = [' First scene. ', '', 'Second scene.'];
  const photo = await store.addAsset({ kind: 'image', name: 'p', blob: new Blob(['photo'], { type: 'image/png' }) });
  await store.avatars.put({ id: 'a', name: 'Ada', photoAssetId: photo.id, consent: { basis: 'self', attestedAt: 1 }, createdAt: 1 }); await store.avatars.put({ id: 'b', name: 'Unconfirmed', photoAssetId: photo.id, consent: { basis: 'permission', attestedAt: 0 }, createdAt: 1 });
  await store.brandKits.put({ id: 'k', name: 'Pine', colors: ['#17734a'], logoAssetId: null, createdAt: 1 });
  await open('#/agent'); await press('Avatar: Choose later'); await one('.ag-list'); expect(document.body.textContent).not.toContain('Unconfirmed'); await press('Ada');
  await press('Brand system: None'); await press('Pine'); await press('Video settings'); await press('Training'); await press('30 seconds'); await press('Square'); await press('Video settings');
  await type(await one('.ag-card textarea'), 'Teach people to make tea.'); expect(document.querySelector('.ag-note')!.textContent).toContain('Uses Writer. Your brief.'); await press('Make the storyboard'); await one('.ag-plan');
  expect(fake.asked).toEqual([{ instruction: expect.stringMatching(/^Style: Training \(.+\)\nBrief:\nTeach people to make tea\.$/), targetSeconds: 30 }]); expect(scripts()).toEqual(['First scene.', 'Second scene.']);
  await press('Open in the studio'); expect(await saved()).toMatchObject({ aspect: '1:1', brandKitId: 'k', scenes: [{ avatarId: 'a', script: 'First scene.' }, { avatarId: 'a', script: 'Second scene.' }] });
});

test('agent mode of the home page hands the idea and the choices to the agent', async () => {
  localStorage.setItem('ov.settings', JSON.stringify({ sources: { voice: 'speaker' } })); sessionStorage.setItem('ov.keys.speaker', '{"apiKey":"k"}');
  const photo = await store.addAsset({ kind: 'image', name: 'p', blob: new Blob(['photo'], { type: 'image/png' }) }); await store.projects.put(createProject());
  await store.avatars.put({ id: 'a', name: 'Ada', photoAssetId: photo.id, consent: { basis: 'self', attestedAt: 1 }, createdAt: 1 });
  await open('#/home'); await one('.hm-box'); await press('Mode: script'); const agent = await until('the agent mode', () => [...document.querySelectorAll<HTMLButtonElement>('.hm-box [role="menuitemradio"]')].find((b) => b.textContent!.startsWith('Agent'))); await act(async () => agent.click());
  await type(await one('.hm-box textarea'), 'Welcome our new people.'); await press('Send to the agent');
  expect((await one<HTMLTextAreaElement>('.ag-card textarea')).value).toBe('Welcome our new people.'); expect(location.hash).toBe('#/agent'); await until('the avatar', () => document.querySelector('.ag-part[aria-label="Avatar: Ada"]'));
});

test('an empty answer is an error, and the brief stays', async () => {
  useWriter(); await open('#/agent'); await type(await one('.ag-card textarea'), 'Something.'); await press('Make the storyboard');
  expect((await one('.ag [role=alert]')).textContent).toContain('No scenes came back'); expect(document.querySelector('.ag-plan')).toBeNull(); expect(document.querySelector<HTMLTextAreaElement>('.ag-card textarea')!.value).toBe('Something.');
});

test('the studio adds all scenes of a template after the open one, and asks for the chosen length', async () => {
  useWriter(); fake.scenes = ['Written.']; await open('#/agent'); await type(await one('.ag-card textarea'), 'Mine.'); await press('Make the storyboard'); await one('.ag-plan'); await press('Open in the studio');
  await one('textarea.ed-text'); await press('Templates'); await press('Quick update (3 scenes)');
  const project = await until('four scenes', async () => { const p = (await store.projects.list())[0]!; return p.scenes.length === 4 && p; }); expect(project.scenes[0]!.script).toBe('Written.'); expect(project.scenes[1]!.elements.length).toBeGreaterThan(0);
  fake.asked = []; await press('AI tools'); const tool = await until('the script tool', () => [...document.querySelectorAll<HTMLButtonElement>('.ed-toolcard')].find((e) => e.textContent!.startsWith('Write a script'))); await act(async () => tool.click());
  await type(await one('textarea[placeholder^="Who it is for"]'), 'Tea.'); await type(await one('input[aria-label="Target length"]'), '45'); await press('Write a script'); await until('the request', () => fake.asked.length);
  expect(fake.asked).toEqual([{ instruction: 'Tea.', targetSeconds: 45 }]);
}, 20_000);
