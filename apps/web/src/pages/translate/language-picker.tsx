import { Popover } from '@openheygen/ui-theme';
import { ChevronDown } from 'lucide-react';
import { useState } from 'react';
import { LANGUAGES } from '../common/languages.ts';
import { line } from '../common/local.ts';
import { SearchBox } from '../common/ui.tsx';

/** Several languages at once. One that is not in the list can be typed. */
export function LanguagePicker({ value, onChange }: { value: string[]; onChange: (v: string[]) => void }) {
  const text = value.length ? value.join(', ') : 'Choose languages';
  return <Popover label={`Translate to: ${text}`} className="tr-field" width={404} trigger={<><span>{text}</span><ChevronDown size={16} aria-hidden="true" /></>}>{() => <List value={value} onChange={onChange} />}</Popover>;
}
function List({ value, onChange }: { value: string[]; onChange: (v: string[]) => void }) {
  const [query, setQuery] = useState(''); const typed = line(query, 60); const words = typed.toLowerCase();
  const own = value.filter((v) => !LANGUAGES.includes(v)); const shown = [...own, ...LANGUAGES].filter((l) => l.toLowerCase().includes(words));
  const isNew = typed && ![...own, ...LANGUAGES].some((l) => l.toLowerCase() === words);
  const toggle = (l: string) => onChange(value.includes(l) ? value.filter((x) => x !== l) : [...value, l]);
  return <div className="tr-langs"><SearchBox label="Search languages" maxLength={60} value={query} onChange={setQuery} />
    <div role="group" aria-label="Languages">{shown.map((l) => <label key={l} className="pg-check"><input type="checkbox" checked={value.includes(l)} onChange={() => toggle(l)} />{l}</label>)}{isNew ? <button type="button" className="btn btn-quiet btn-block" onClick={() => { toggle(typed); setQuery(''); }}>Use "{typed}"</button> : null}</div></div>;
}
