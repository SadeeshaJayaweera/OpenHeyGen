/** Video agent: a brief goes in, a storyboard comes out that you can change, and the studio opens with it. */
import type { VoiceChoice } from '@openheygen/contracts';
import { estimateSpeechSeconds, hasConsent } from '@openheygen/studio-core';
import { Button, IconButton, MenuItem, Notice, Popover } from '@openheygen/ui-theme';
import { ArrowDown, ArrowRight, ArrowUp, Copy, Ellipsis, ListPlus, Plus, Scissors, Trash2, Undo2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { AppPage } from '../modules/frame.tsx';
import { useApp, useCollection } from '../services.tsx';
import { StubButton } from '../stubs/ui.tsx';
import { forgetBrief, LENGTHS, planScenes, STYLES, waitingBrief } from './agent/brief.ts';
import { AvatarPart, BrandPart, ModePart, SettingsPart, VoicePart, type Choices } from './agent/parts.tsx';
import { plural } from './common/format.ts';
import { draftProject, openNew } from './common/projects.ts';
import { titleFrom } from './common/script-text.ts';
import { movePanel, panel, splitPanel, type Panel } from './common/storyboard.ts';
import { useTabDraft } from './common/tab-draft.ts';
import { DataNote } from './common/sources.tsx';
import { progressText, useTask } from './common/use-task.ts';
import './agent/agent.css';

const IDEAS: Array<[string, string]> = [
  ['Short lesson', 'Make a short lesson about one topic, with a question at the end. The topic is '], ['Product tour', 'Show how a product works in three steps. The product is '], ['Team update', 'Make a one minute update for my team about '],
  ['Explain a page', 'Explain this text in simple words, one idea per scene: '], ['Welcome video', 'Welcome new people and tell them what to do first. They are joining '],
];
interface Draft extends Choices {
  text: string; title: string; rows: Panel[]; avatarId: string; kitId: string; voice: VoiceChoice | null;
}
const initial: Draft = { text: '', title: '', rows: [], avatarId: '', kitId: '', voice: null, aspect: '16:9', seconds: 60, style: 'explainer', split: 'auto' };
function validDraft(d: Draft): boolean {
  const v = d.voice;
  return STYLES.some((s) => s.id === d.style) && LENGTHS.some((s) => s === d.seconds)
    && ['16:9', '9:16', '1:1'].includes(d.aspect) && ['auto', 'paragraph', 'sentence'].includes(d.split)
    && d.rows.every((r) => r && typeof r.id === 'string' && typeof r.text === 'string')
    && (v === null || (typeof v.voiceId === 'string' && typeof v.providerId === 'string' && typeof v.name === 'string' && Number.isFinite(v.speed) && Number.isFinite(v.volume)));
}

export default function VideoAgent() {
  const app = useApp();
  const { store } = app;
  const source = app.bound('script');
  const writes = Boolean(source?.adapter.script);
  const task = useTask();
  const ideaField = useRef<HTMLTextAreaElement>(null);
  const avatars = useCollection('avatars')?.filter(hasConsent) ?? []; const kits = useCollection('brandKits') ?? [];
  const [given] = useState(waitingBrief);
  useEffect(forgetBrief, []);
  const { draft, patch, clear } = useTabDraft('agent', initial, validDraft, given ? {
    text: given.text, seconds: given.seconds ?? 60, aspect: given.aspect ?? '16:9',
    avatarId: given.avatarId ?? '', kitId: given.brandKitId ?? '', voice: given.voice ?? null,
  } : undefined);
  const { text, title, voice, avatarId, kitId, rows: plan } = draft;
  const [history, setHistory] = useState<Array<Pick<Draft, 'rows' | 'title'>>>([]);
  // What gets the focus once the list has changed, so that the keyboard does not lose its place.
  const next = useRef<string | null>(null);
  useEffect(() => {
    if (!next.current) return;
    const target = document.getElementById(next.current);
    next.current = null;
    target?.focus({ preventScroll: true });
    target?.scrollIntoView({ block: 'nearest' });
  }, [plan]);
  const avatar = avatars.find((a) => a.id === avatarId); const kit = kits.find((k) => k.id === kitId);
  const change = (rows: Panel[], focus: string, nextTitle = title) => {
    next.current = focus;
    if (plan.length) setHistory((previous) => [...previous.slice(-19), { rows: plan, title }]);
    patch({ rows, title: nextTitle });
  };
  const undo = () => {
    const previous = history.at(-1);
    if (!previous) return;
    next.current = 'ag-plan';
    setHistory(history.slice(0, -1));
    patch(previous);
  };
  const insert = (i: number, content = '') => {
    const added = panel(content);
    change(plan.toSpliced(i + 1, 0, added), added.id);
  };
  const splitAt = (i: number) => {
    const field = document.getElementById(plan[i]!.id);
    if (!(field instanceof HTMLTextAreaElement)) return;
    const rows = splitPanel(plan, i, field.selectionStart);
    if (rows === plan) { app.toast('Place the cursor between two words first.'); field.focus(); return; }
    change(rows, rows[i + 1]!.id);
  };

  const make = () => task.run(async (ctx) => {
    const scenes = await planScenes(draft, source, ctx);
    if (!ctx.signal.aborted) change(scenes.map(panel), 'ag-plan', titleFrom(text));
  });
  const open = () => task.run(async () => {
    const scripts = plan.map((r) => r.text.trim()).filter(Boolean);
    if (!scripts.length) throw new Error('Write something in at least one scene first.');
    await openNew(store, { ...draftProject({ title: title.trim() || titleFrom(scripts[0]!), aspect: draft.aspect, avatarId: avatar?.id ?? null, voice, scripts }), brandKitId: kit?.id ?? null });
    clear();
  });
  const remove = (index: number) => {
    const neighbour = plan[index + 1] ?? plan[index - 1];
    if (neighbour) change(plan.toSpliced(index, 1), neighbour.id);
  };
  const edit = (i: number, text: string) => {
    setHistory([]);
    patch({ rows: plan.with(i, { ...plan[i]!, text }) });
  };
  const move = (i: number, by: -1 | 1) => change(movePanel(plan, i, by), plan[i]!.id);
  const seconds = Math.round(plan.reduce((n, r) => n + (r.text.trim() ? estimateSpeechSeconds(r.text, voice?.speed) : 0), 0));

  return <AppPage title="What should we make?" name="Video agent" className="ag">
    <p className="ag-under">Write a brief or paste a script. You can edit each scene before opening the studio.</p>
    <form className="ag-card" inert={task.busy} onSubmit={(e) => { e.preventDefault(); if (text.trim() && !task.busy) void make(); }}>
      <div className="ag-parts">
        <AvatarPart avatars={avatars} value={avatar} onChange={(id) => patch({ avatarId: id ?? '' })} />
        <VoicePart value={voice} onChange={(voice) => patch({ voice })} />
        <BrandPart kits={kits} value={kit} onChange={(id) => patch({ kitId: id ?? '' })} />
      </div>
      <textarea id="agent-idea" dir="auto" ref={ideaField} aria-label="Your idea" maxLength={20_000} placeholder="What is it about, who is it for, and how long should it be?"
        value={text} disabled={task.busy} onChange={(e) => patch({ text: e.target.value })}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
            e.preventDefault();
            e.currentTarget.form?.requestSubmit();
          }
        }} />
      <div className="ag-foot">
        <StubButton stub="agent-files" className="ag-round ag-grey" aria-label="Add a file"><Plus size={18} aria-hidden="true" /></StubButton>
        <SettingsPart value={draft} onChange={patch} writes={writes} />
        <ModePart />
        <button type="submit" className="ag-round ag-send" aria-label="Make the storyboard" title="Make the storyboard" disabled={!text.trim() || task.busy}><ArrowUp size={18} aria-hidden="true" /></button>
      </div>
    </form>
    {task.busy ? <div className="ag-busy"><span role="status">{progressText(task.progress, 'Working on it')}</span><Button variant="quiet" onClick={task.cancel}>Cancel</Button></div> : null}
    {task.error ? <Notice tone="danger">{task.error}</Notice> : null}{task.warning ? <Notice tone="warn">{task.warning}</Notice> : null}
    {plan.length ? null : <div inert={task.busy} className="ag-ideas" role="group" aria-label="Ideas to start from">
      {IDEAS.map(([name, idea]) =>
        <button key={name} type="button" onClick={() => { patch({ text: idea }); ideaField.current?.focus(); }}>{name}</button>)}
    </div>}
    <div className="ag-note">{writes ? <><DataNote stage="script" /><p className="small muted">The cost is not known before it runs, because script sources do not report a price.</p></>
      : <p className="small muted">This browser splits your text into scenes. <a href="#/settings?stage=script">Choose a script source</a> to have the scenes written for you.</p>}
      {plan.length ? <p className="small muted">Making another storyboard replaces the scenes below. You can undo this until you edit the text.</p> : null}</div>
    {plan.length ? <section inert={task.busy} className="ag-plan" aria-labelledby="ag-plan">
      <header><h2 id="ag-plan" tabIndex={-1}>Storyboard</h2><span>{plural(plan.length, 'scene')}{seconds ? `, about ${plural(seconds, 'second')}` : ''}</span>
        <IconButton label="Undo scene change" disabled={!history.length} onClick={undo}><Undo2 size={16} /></IconButton>
      </header>
      <label className="field"><span>Title</span><input id="storyboard-title" className="input" maxLength={120} value={title} onChange={(e) => { setHistory([]); patch({ title: e.target.value }); }} /></label>
      <ol>{plan.map((r, i) => <li key={r.id}>
        <div>
          <b>Scene {i + 1}</b>
          <IconButton label={`Move scene ${i + 1} up`} disabled={!i} onClick={() => move(i, -1)}><ArrowUp size={16} aria-hidden="true" /></IconButton>
          <IconButton label={`Move scene ${i + 1} down`} disabled={i === plan.length - 1} onClick={() => move(i, 1)}><ArrowDown size={16} aria-hidden="true" /></IconButton>
          <Popover menu label={`Actions for scene ${i + 1}`} className="icon-btn" trigger={<Ellipsis size={16} />}>
            {(close) => <>
              <MenuItem icon={<Scissors size={16} />} onClick={() => { close(); splitAt(i); }}>Split at cursor</MenuItem>
              <MenuItem icon={<ListPlus size={16} />} onClick={() => { close(); insert(i); }}>Insert after</MenuItem>
              <MenuItem icon={<Copy size={16} />} onClick={() => { close(); insert(i, r.text); }}>Duplicate</MenuItem>
            </>}
          </Popover>
          <IconButton label={`Remove scene ${i + 1}`} disabled={plan.length === 1} onClick={() => remove(i)}><Trash2 size={16} aria-hidden="true" /></IconButton>
        </div>
        <textarea dir="auto" id={r.id} className="input" rows={3} maxLength={20_000} aria-label={`Script of scene ${i + 1}`} value={r.text} onChange={(e) => edit(i, e.target.value)} />
      </li>)}</ol>
      <footer>
        <Button onClick={() => insert(plan.length - 1)}><Plus size={16} aria-hidden="true" />Add a scene</Button>
        <Button variant="primary" disabled={task.busy} onClick={() => void open()}>Open in the studio<ArrowRight size={16} aria-hidden="true" /></Button>
      </footer>
    </section> : null}
  </AppPage>;
}
