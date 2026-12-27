import type { Aspect } from '@openheygen/contracts';
import { buildSrt } from '@openheygen/studio-core';
import { BrandMark, Button, IconButton, MenuItem, Modal, Notice, Popover } from '@openheygen/ui-theme';
import { Captions, Check, CircleHelp, CloudAlert, CloudCheck, CloudUpload, Copy, FileDown, Languages, Menu, MessageSquare, PanelLeft, Pencil, Redo2, Trash2, Undo2, UserRoundPlus } from 'lucide-react';
import { useState } from 'react';
import { download, fileName } from '../pages/common/format.ts';
import { duplicateProject, openNew, patchProjects } from '../pages/common/projects.ts';
import { ASPECTS } from '../pages/common/ui.tsx';
import { messageOf } from '../pages/common/use-task.ts';
import { go } from '../router.ts';
import { useApp, useCollection } from '../services.tsx';
import { StubButton, useStub } from '../stubs/ui.tsx';
import { useEditor } from './context.tsx';
import { KitDots } from './controls.tsx';
import type { Generator } from './generator.tsx';
import { ShareDialog } from './share.tsx';
import type { SaveStatus } from './state.ts';

const SAVED: Record<SaveStatus, { text: string; icon: typeof CloudCheck }> = {
  saved: { text: 'Saved', icon: CloudCheck }, unsaved: { text: 'Saving', icon: CloudUpload }, saving: { text: 'Saving', icon: CloudUpload }, failed: { text: 'Not saved', icon: CloudAlert },
};

/** Upright first, the way the shapes stand from narrow to wide. */
const SHAPES = (['9:16', '16:9', '1:1'] as const satisfies Aspect[]).map((v) => ASPECTS.find((a) => a.value === v)!);
const KEYS: Array<[keys: string, what: string]> = [['Space', 'Play or pause'], ['Ctrl or Cmd + Z', 'Undo'], ['Shift + Ctrl or Cmd + Z', 'Redo'], ['Arrow keys', 'Move the selected layer'], ['Alt + arrow keys', 'Resize it'], ['Shift + arrow keys', 'Bigger steps'], ['Enter', 'Edit the selected text'], ['Delete', 'Remove the layer'], ['Escape', 'Select nothing']];

function Title() {
  const { state, project } = useEditor();
  return <label className="ed-title"><span aria-hidden="true">{project.title || 'Untitled video'}</span><input id="ed-title" data-doc aria-label="Video title" title="Rename" placeholder="Untitled video" maxLength={120} value={project.title}
    onChange={(e) => state.update((p) => ({ ...p, title: e.target.value }), { key: 'title' })} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }}
    onBlur={() => { if (!project.title.trim()) state.update((p) => ({ ...p, title: 'Untitled video' }), { key: 'title' }); }} /></label>;
}

export function TopBar({ generator, onGenerate }: { generator: Generator; onGenerate: () => void }) {
  const { state, snap, project, live, problems, openTool } = useEditor(); const stub = useStub(); const { store, toast } = useApp(); const kits = useCollection('brandKits');
  const [deleting, setDeleting] = useState(false); const [sharing, setSharing] = useState(false); const [unsaved, setUnsaved] = useState<string | null>(null); const [leaving, setLeaving] = useState<string | null>(null);
  const kit = kits?.find((k) => k.id === project.brandKitId);
  const { text, icon: SaveIcon } = snap.conflict ? SAVED.failed : SAVED[snap.save];
  const bad = text === 'Not saved'; const ready = generator.busy || !problems.size || project.scenes.some((s) => !problems.get(s.id)?.length);
  const leave = (path: string) => (generator.busy ? setLeaving(path) : snap.save === 'failed' || snap.conflict ? setUnsaved(path) : go(path));
  const rename = () => requestAnimationFrame(() => { const el = document.querySelector<HTMLInputElement>('#ed-title'); el?.focus(); el?.select(); });
  const duplicate = () => state.flush().then(() => openNew(store, duplicateProject(project))).catch((e: unknown) => toast(messageOf(e)));
  const captions = () => {
    const srt = buildSrt(live);
    if (!srt) { toast('There are no words to caption yet. Write a script first.'); return; }
    download(new Blob([srt], { type: 'application/x-subrip' }), fileName(project.title, 'srt'));
    if (live.scenes.some((s) => !s.take)) toast('Some scenes are not generated yet, so their caption timing is estimated.');
  };
  const remove = async () => {
    generator.cancel(); setDeleting(false);
    try { await state.flush(); await patchProjects(store, [project.id], { trashedAt: Date.now() }); await state.abandon(); toast(`Moved "${project.title}" to the trash`); go('projects'); } catch (e) { toast(messageOf(e)); }
  };
  return <header className="ed-top">
    <h1 className="sr-only" id="ed-project-title">{project.title || 'Untitled video'}</h1>
    <button type="button" className="ed-back" aria-label="Back to projects" title="Back to projects" onClick={() => leave('projects')}><BrandMark size={24} /><span>Projects</span><PanelLeft size={15} aria-hidden="true" /></button>
    <Popover menu label="Project menu" className="icon-btn ed-menu" width={250} trigger={<Menu size={18} />}>{(close) => { const then = (job: () => void) => () => { close(); job(); }; return <>
      <MenuItem icon={<Pencil size={15} />} onClick={then(rename)}>Rename</MenuItem>
      <MenuItem icon={<Copy size={15} />} onClick={then(() => { if (generator.busy) toast('Wait for the current work to finish, then duplicate.'); else void duplicate(); })}>Duplicate</MenuItem>
      <MenuItem icon={<Languages size={15} />} onClick={then(() => leave(`translate?project=${encodeURIComponent(project.id)}`))}>Make a translated copy</MenuItem>
      <MenuItem icon={<Captions size={15} />} onClick={then(captions)}>Export captions (SRT)</MenuItem>
      <MenuItem icon={<FileDown size={15} />} onClick={then(() => setSharing(true))}>Share project file</MenuItem>
      <MenuItem icon={<UserRoundPlus size={15} />} data-stub="invite-people" onClick={then(() => stub('invite-people'))}>Invite people</MenuItem>
      <MenuItem icon={<MessageSquare size={15} />} data-stub="studio-comments" onClick={then(() => stub('studio-comments'))}>Comments</MenuItem>
      <MenuItem icon={<Trash2 size={15} />} danger onClick={then(() => setDeleting(true))}>Move to trash</MenuItem>
    </>; }}</Popover>
    <Title />
    <div className="ed-shapes" role="group" aria-label="Video shape">{SHAPES.map(({ value, name, icon: Icon }) => <button key={value} type="button" aria-label={`${name} ${value}`} title={`${name} ${value}`} aria-pressed={value === project.aspect} onClick={() => state.update((p) => (p.aspect === value ? p : { ...p, aspect: value }))}><Icon size={17} aria-hidden="true" /></button>)}</div>
    <IconButton className="ed-round" label="Undo" disabled={!snap.canUndo} onClick={() => state.undo()}><Undo2 size={16} /></IconButton>
    <IconButton className="ed-round" label="Redo" disabled={!snap.canRedo} onClick={() => state.redo()}><Redo2 size={16} /></IconButton>
    <IconButton className={`ed-save ${bad ? 'bad' : ''}`} label={text === 'Saved' ? 'Saved in this browser. Save now' : text + '. Save now'} aria-busy={text === 'Saving'} onClick={() => void state.saveNow()}><SaveIcon size={16} /></IconButton><span className="sr-only" role="status">{text}</span>
    {snap.save === 'failed' && !snap.conflict ? <Button className="ed-again" onClick={() => void state.flush()}>Save again</Button> : null}
    {kit ? <button type="button" className="ed-brand" aria-label={`Brand system: ${kit.name}`} title={kit.name} onClick={() => openTool('brand')}><KitDots kit={kit} /><span>Brand system</span></button> : null}
    <div className="ed-top-end">
      <Popover label="Help" className="ed-round" width={300} trigger={<CircleHelp size={16} />}>{() => <div className="ed-form"><h3>Keyboard</h3><dl className="ed-keys">{KEYS.map(([keys, what]) => <div key={keys}><dt>{keys}</dt><dd>{what}</dd></div>)}</dl></div>}</Popover>
      <Button variant="primary" className={`ed-generate ${ready ? '' : 'pale'}`} title={ready ? undefined : 'Something is still missing. Press to see what.'} onClick={onGenerate}>{generator.label ? null : <Check size={16} />}{generator.label ?? 'Generate'}</Button>
      <StubButton stub="ask-assistant" className="ed-ask" aria-label="Ask Vee"><i><BrandMark /></i><span>Ask Vee</span></StubButton>
    </div>

    <ShareDialog open={sharing} onClose={() => setSharing(false)} />
    <Modal title="Move this project to the trash?" open={deleting} onClose={() => setDeleting(false)}>
      <p>"{project.title}" waits in the trash until you restore it or delete it for ever. Videos you already exported are kept.</p>
      {generator.busy ? <Notice tone="warn">This stops the current scene or export. A scene that was already sent may still be charged by your AI source.</Notice> : null}
      <div className="ed-row ed-end"><Button onClick={() => setDeleting(false)}>Keep it</Button><Button variant="danger" onClick={() => void remove()}>Move to trash</Button></div>
    </Modal>
    <Modal title="Leave without saving?" open={unsaved !== null} onClose={() => setUnsaved(null)}>
      <Notice tone="warn">Your latest changes are not saved in this browser. If you leave now, they are lost.</Notice>
      <div className="ed-row ed-end"><Button className="btn-danger" onClick={() => void state.abandon().then(() => go(unsaved ?? 'projects'))}>Leave and lose them</Button><Button variant="primary" onClick={() => setUnsaved(null)}>Stay here</Button></div>
    </Modal>
    <Modal title="Leave while work is running?" open={leaving !== null} onClose={() => setLeaving(null)}>
      <Notice tone="warn">Leaving stops the current scene or export. Finished scenes are kept. A scene that was already sent may still be charged by your AI source.</Notice>
      <div className="ed-row ed-end"><Button onClick={() => { generator.cancel(); go(leaving ?? 'projects'); }}>Stop and leave</Button><Button variant="primary" onClick={() => setLeaving(null)}>Stay here</Button></div>
    </Modal>
  </header>;
}
