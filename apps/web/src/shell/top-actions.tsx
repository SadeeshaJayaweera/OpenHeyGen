import type { Stage } from '@openheygen/contracts';
import { BrandMark } from '@openheygen/ui-theme';
import { AudioLines, Blocks, SmilePlus, type LucideIcon } from 'lucide-react';
import { sourceState } from '../pages/common/sources.tsx';
import { useApp } from '../services.tsx';
import { StubButton } from '../stubs/ui.tsx';

const JOBS: Array<{ stage: Stage; label: string; Icon: LucideIcon }> = [{ stage: 'voice', label: 'Voice', Icon: AudioLines }, { stage: 'talking-photo', label: 'Animation', Icon: SmilePlus }];
export function useSourceRows() {
  const app = useApp();
  return JOBS.map(({ stage, label, Icon }) => {
    const s = sourceState(app, stage);
    return { stage, label, Icon, ok: s.kind === 'ready', text: s.kind === 'none' ? 'Set up' : s.kind === 'incomplete' ? 'Add key' : s.provider.manifest.name };
  });
}
export function AskPill() {
  return <StubButton stub="ask-assistant" className="sh-pill sh-ask"><i><BrandMark /></i><span>Ask Vee</span></StubButton>;
}
export function SourcesPill({ current }: { current: boolean }) {
  const rows = useSourceRows(); const summary = rows.map((r) => `${r.label}: ${r.text}`).join('. ');
  return <a className="sh-pill sh-sources" href="#/settings" aria-current={current ? 'page' : undefined} aria-label={`AI sources. ${summary}`} title={summary}>
    <Blocks className={rows.every((r) => r.ok) ? 'sh-ok' : 'sh-todo'} size={18} aria-hidden="true" /><span>Sources</span></a>;
}
/** Top right on every page, and stays there while it scrolls. The room it takes is in --sh-actions, so titles can stay clear of it. */
export function TopActions({ current }: { current: boolean }) {
  return <nav className="sh-actions" aria-label="Workspace tools"><AskPill /><SourcesPill current={current} /></nav>;
}
