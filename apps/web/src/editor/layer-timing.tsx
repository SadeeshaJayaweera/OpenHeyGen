import type { LayerCue, SceneElement, WordAnchor } from '@openheygen/contracts';
import { cueForTiming, layerTiming, scriptTrack, setLayerCue, type ScriptTrack } from '@openheygen/studio-core';
import { IconButton, Notice, Popover, Segmented, Slider } from '@openheygen/ui-theme';
import { Check, ChevronDown, ChevronLeft, ChevronRight, Timer } from 'lucide-react';
import { useLayoutEffect, useRef, useState } from 'react';
import { useEditor } from './context.tsx';
import { percent } from './controls.tsx';
import { clock } from './geometry.ts';

const sourceLabels = {
  provider: 'Voice timestamps', estimated: 'Estimated timing', mixed: 'Partly estimated timing', saved: 'Saved timestamps',
};
export const preciseTime = (sec: number) => {
  const ticks = Math.round(sec * 10);
  return clock(ticks / 10) + '.' + ticks % 10;
};

type Edge = keyof LayerCue;
const PAGE_SIZE = 40;
function WordList({ track, edge, cue, choose }: {
  track: ScriptTrack; edge: Edge; cue: LayerCue; choose: (word: number | null) => void;
}) {
  const { words } = track;
  const selected = cue[edge];
  const list = useRef<HTMLDivElement>(null);
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(() => typeof selected === 'number' ? Math.floor(selected / PAGE_SIZE) : 0);
  const match = query.trim().toLowerCase();
  const options = words.flatMap((word, i) => !match || word.text.toLowerCase().includes(match) ? [i] : []);
  const last = Math.max(0, Math.ceil(options.length / PAGE_SIZE) - 1);
  const current = Math.min(page, last);
  const offset = current * PAGE_SIZE;
  useLayoutEffect(() => {
    const box = list.current;
    if (!box) return;
    const word = box.querySelector<HTMLElement>('[aria-pressed=true]');
    box.scrollTop = word ? word.offsetTop - (box.clientHeight - word.offsetHeight) / 2 : 0;
  }, [current, match, selected]);
  const start = edge === 'start';
  const boundary = start ? 'Scene start' : 'Scene end';
  return <div className="ed-word-picker">
    {words.length > 18 && <input id={`word-search-${edge}`} type="search" className="input" aria-label="Find a script word" placeholder="Find a word" value={query}
      onChange={(event) => { setQuery(event.target.value); setPage(0); }} />}
    <button type="button" className="ed-boundary" aria-pressed={selected === null} onClick={() => choose(null)}>
      {boundary} {selected === null && <Check size={14} />}
    </button>
    <div ref={list} className="ed-words" dir="auto">
      {options.slice(offset, offset + PAGE_SIZE).map((index) => {
        const word = words[index]!;
        const label = word.text + ', word ' + (index + 1) + ', ' + preciseTime(word[edge]);
        return <button type="button" key={index} aria-label={label}
          aria-pressed={index === selected} onClick={() => choose(index)}>{word.text}
          {match && <small dir="ltr">{preciseTime(word[edge])}</small>}
        </button>;
      })}
      {!options.length && <span className="muted small">No matching words</span>}
    </div>
    {last > 0 && <div className="ed-row ed-between">
      <IconButton label="Previous words" disabled={!current} onClick={() => setPage(current - 1)}><ChevronLeft size={16} /></IconButton>
      <span className="small muted" aria-live="polite">{offset + 1}–{Math.min(offset + PAGE_SIZE, options.length)} of {options.length}</span>
      <IconButton label="Next words" disabled={current === last} onClick={() => setPage(current + 1)}><ChevronRight size={16} /></IconButton>
    </div>}
  </div>;
}

function WordField({ track, edge, cue, update }: {
  track: ScriptTrack; edge: Edge; cue: LayerCue; update: (cue: LayerCue) => void;
}) {
  const start = edge === 'start';
  const label = start ? 'Show on' : 'Hide after';
  const selected = cue[edge];
  const word = typeof selected === 'number' ? track.words[selected] : undefined;
  const text = word ? word.text : selected === null ? (start ? 'Scene start' : 'Scene end') : 'Pick a new word';
  const time = word ? word[edge] : start ? 0 : track.duration;
  const timestamp = selected === 'missing' ? '' : preciseTime(time);
  const pick = (word: WordAnchor) => {
    const next = { ...cue, [edge]: word };
    if (typeof next.start === 'number' && typeof next.end === 'number' && next.start > next.end) {
      // Moving an edge past its partner makes a one-word cue. The other edge can be extended again.
      next[start ? 'end' : 'start'] = word;
    }
    update(next);
  };
  return <div className="ed-cue-field">
    <span>{label}</span>
    <Popover label={label + ': ' + text + (timestamp ? ' ' + timestamp : '')} className="ed-word-field" width={340}
      trigger={<><b dir="auto">{text}</b> {timestamp && <time>{timestamp}</time>}<ChevronDown size={14} /></>}>
      {(close) => <WordList track={track} edge={edge} cue={cue} choose={(word) => { pick(word); close(); }} />}
    </Popover>
  </div>;
}

/** One inspector for both the Elements and Layers tools, including imported pictures. */
export function LayerTiming({ layer }: { layer: SceneElement }) {
  const { state, live, sceneIndex, setView } = useEditor();
  const scene = live.scenes[sceneIndex]!;
  const track = scriptTrack(scene);
  const { cue } = layer;
  const { from, to, needsReview } = layerTiming(scene, layer);
  const update = (value?: LayerCue) => {
    const { cue, from, to } = setLayerCue(scene, layer, value);
    state.updateElement(scene.id, layer.id, { cue, from, to });
  };
  const format = (v: number) => preciseTime(v * track.duration) + ' · ' + percent(v);
  return <div className="ed-timing">
    <h3><Timer size={15} />Layer timing</h3>
    <Segmented label="Layer timing" value={cue ? 'script' : 'manual'}
      options={[{ value: 'manual', label: 'Manual' }, { value: 'script', label: 'Script words' }]}
      onChange={(mode) => {
        if ((mode === 'script') !== !!cue) update(mode === 'script' ? cueForTiming(scene, layer) : undefined);
      }} />
    {cue ? <>
      {needsReview && <Notice tone="warn">A script word changed. The previous timing stays in place until you choose a new word or switch to Manual.</Notice>}
      {track.words.length ? <>
        <WordField track={track} cue={cue} edge="start" update={update} />
        <WordField track={track} cue={cue} edge="end" update={update} />
        <p className="muted small">{sourceLabels[track.source]} · {preciseTime((to - from) * track.duration)} on screen</p>
      </> : <button type="button" className="btn" onClick={() => {
        setView('script'); requestAnimationFrame(() => document.getElementById('ed-script-' + scene.id)?.focus());
      }}>Add script words</button>}
    </> : <>
      <Slider label="Appears at" value={from} min={0} max={0.99} step={0.01} format={format}
        onChange={(v) => state.updateElement(scene.id, layer.id, { from: v, to: Math.max(to, Math.min(1, v + 0.01)) }, { key: 'from:' + layer.id })} />
      <Slider label="Hides at" value={to} min={0.01} max={1} step={0.01} format={format}
        onChange={(v) => state.updateElement(scene.id, layer.id, { to: v, from: Math.min(from, Math.max(0, v - 0.01)) }, { key: 'to:' + layer.id })} />
    </>}
  </div>;
}
