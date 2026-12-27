import type { Aspect } from '@openheygen/contracts';
import { BRAND, IconButton, Segmented } from '@openheygen/ui-theme';
import { ArrowLeft, Check, RectangleHorizontal, RectangleVertical, Search, Square, X } from 'lucide-react';
import { useEffect, useId, useState, type ReactNode } from 'react';
import { useFocusBack } from './focus.ts';
import './pages.css';

export const ASPECTS: Array<{ value: Aspect; name: string; icon: typeof Square }> = [
  { value: '16:9', name: 'Landscape', icon: RectangleHorizontal }, { value: '9:16', name: 'Portrait', icon: RectangleVertical }, { value: '1:1', name: 'Square', icon: Square },
];
export function AspectPicker({ value, onChange }: { value: Aspect; onChange: (a: Aspect) => void }) {
  return <Segmented label="Video shape" value={value} onChange={onChange} options={ASPECTS.map(({ value: v, name, icon: Icon }) => ({ value: v, title: `${name} ${v}`, label: <Icon size={17} style={{ display: 'block' }} /> }))} />;
}
interface PageProps {
  title: string; /** Shown instead of the title, for renaming. */ heading?: ReactNode; intro?: ReactNode; className?: string;
  /** Goes before the title. */ back?: { href: string; label: string };
  /** Shares the row with the title and ends before the buttons of the frame. */ beside?: ReactNode;
  /** Search and filters in a row of their own. */ toolbar?: ReactNode; /** Buttons at the right end of the same row. */ actions?: ReactNode; children: ReactNode;
}
/** The top right corner belongs to the frame, so nothing here goes past the end of the title row. */
export function Page({ title, heading, intro, className = '', back, beside, toolbar, actions, children }: PageProps) {
  useEffect(() => { document.title = `${title} - ${BRAND.name}`; }, [title]);
  const top = heading ?? <h1>{title}</h1>;
  return <div className={`pg ${className}`}><header className="pg-head">{back || beside ? <div className="pg-title-row">{back ? <a className="icon-btn" href={back.href} aria-label={back.label} title={back.label}><ArrowLeft size={18} aria-hidden="true" /></a> : null}{top}{beside}</div> : top}{intro ? <p className="muted">{intro}</p> : null}</header>
    {toolbar || actions ? <div className="pg-bar">{toolbar}{actions ? <div className="pg-actions">{actions}</div> : null}</div> : null}{children}</div>;
}
export function Loading({ label = 'Loading' }: { label?: string }) {
  return <div className="pg-loading" role="status"><i aria-hidden="true" />{label}</div>;
}
export function SearchBox({ label, value, onChange, maxLength }: { label: string; value: string; onChange: (v: string) => void; maxLength?: number }) {
  const id = useId();
  return <label className="pg-search"><span className="sr-only">{label}</span><Search size={16} aria-hidden="true" /><input id={id} className="input" type="search" placeholder={label} maxLength={maxLength} value={value} onChange={(e) => onChange(e.target.value)} /></label>;
}
export function Select({ label, value, onChange, children }: { label: string; value: string; onChange: (v: string) => void; children: ReactNode }) {
  const id = useId();
  return <label className="pg-select"><span className="sr-only">{label}</span><select id={id} className="input" value={value} onChange={(e) => onChange(e.target.value)}>{children}</select></label>;
}
/** Enter or the tick saves, Escape cancels. back finds what gets the focus afterwards, when the button that opened this is made anew. */
export function RenameForm({ label, value, back, onSave, onCancel }: { label: string; value: string; back?: () => HTMLElement | null; onSave: (v: string) => void; onCancel: () => void }) {
  const [text, setText] = useState(value); useFocusBack(back);
  return <form className="pg-rename" onSubmit={(e) => { e.preventDefault(); if (text.trim()) onSave(text.trim()); }} onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); onCancel(); } }}>
    <input className="input" aria-label={label} maxLength={120} autoFocus onFocus={(e) => e.target.select()} value={text} onChange={(e) => setText(e.target.value)} />
    <IconButton type="submit" label="Save name" disabled={!text.trim()}><Check size={16} /></IconButton><IconButton label="Cancel" onClick={onCancel}><X size={16} /></IconButton>
  </form>;
}
