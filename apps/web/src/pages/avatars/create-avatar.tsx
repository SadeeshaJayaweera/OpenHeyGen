import type { Avatar, VoiceChoice } from '@openheygen/contracts';
import { Button, Field, Notice, Popover } from '@openheygen/ui-theme';
import { ArrowLeft, AudioLines, CircleUserRound, ImagePlus, PenLine, Sparkles, UserRound, Video } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import { useApp } from '../../services.tsx';
import { StubButton } from '../../stubs/ui.tsx';
import { money } from '../common/format.ts';
import { cleanPicture, PICTURE_TYPES } from '../common/photo.ts';
import { DataNote, SetupNotice, sourceState } from '../common/sources.tsx';
import { progressText, useTask } from '../common/use-task.ts';
import { VoiceDialog } from '../voices/dialog.tsx';
import { PhotoScene } from './art.tsx';
import { ConsentFields, consentFrom, NO_CONSENT } from './consent.tsx';
import { starterPhoto, type Starter } from './starters.ts';
import './avatars.css';

/** Below this a face has too little detail to animate. */
const MIN_SIDE = 256;
const MAX_SCRIPT = 2000;
const SAMPLE = 'Hello, and welcome. In the next minute I will show you one idea, why it matters, and one thing you can try today.';
export interface FirstVideo { script: string; voice: VoiceChoice | null }
/** first = the words to start with. who = the photo is there, now its name and the permission. */
type Step = 'first' | 'generate' | 'who';

/** The picture at the left, the questions at the right. withScript also asks for the first words and a voice. */
export function CreateAvatar({ withScript = false, startsVideo = false, begin = 'first', initial, saveLabel, onSaved }: { initial?: Starter; saveLabel?: string; withScript?: boolean; startsVideo?: boolean; begin?: 'first' | 'generate'; onSaved: (a: Avatar, first: FirstVideo) => void | Promise<void> }) {
  const nameId = useId();
  const app = useApp(); const file = useRef<HTMLInputElement>(null);
  const [step, setStep] = useState<Step>(begin); const [made, setMade] = useState(false); const [photo, setPhoto] = useState<Blob | null>(null); const [name, setName] = useState<string>(initial?.name ?? '');
  const [starter, setStarter] = useState(initial);
  const [consent, setConsent] = useState(NO_CONSENT); const [prompt, setPrompt] = useState(''); const [over, setOver] = useState(false);
  const [script, setScript] = useState(''); const [voice, setVoice] = useState<VoiceChoice | null>(null); const [choosing, setChoosing] = useState(false);
  const [url, setUrl] = useState<string>();
  useEffect(() => { if (!photo) return setUrl(undefined); const u = URL.createObjectURL(photo); setUrl(u); return () => URL.revokeObjectURL(u); }, [photo]);
  const making = useTask(); const saving = useTask();
  const image = app.bound('image'); const face = sourceState(app, 'talking-photo');

  // A new photo is a new person, so it needs a new confirmation.
  const accept = (b: Blob | undefined, generated: boolean) => { if (b) { setPhoto(b); setMade(generated); setConsent(NO_CONSENT); setStep('who'); } };
  const load = making.run;
  useEffect(() => {
    if (initial) void load(({ signal }) => starterPhoto(initial, signal)).then((blob) => accept(blob, true));
  }, [initial, load]);
  const upload = (picked: File | undefined) => { if (picked) void making.run(() => cleanPicture(picked, { minSide: MIN_SIDE })).then((b) => {
    if (b) { setStarter(undefined); accept(b, false); }
  }); };
  const generate = () => making.run(async (ctx) => {
    const stage = image?.adapter.image;
    if (!image || !stage) throw new Error('Choose an image source in AI sources first.');
    const result = await stage.create({ prompt: `Photo portrait of a fictional adult who does not exist. Head and shoulders, facing the camera, mouth closed, even light, plain background. ${prompt.trim()}`, aspect: '1:1' }, { credentials: image.credentials, ...ctx });
    return cleanPicture(result.image);
  }).then((b) => { if (b) { setStarter(undefined); accept(b, true); } });
  const save = () => saving.run(async () => {
    const agreed = consentFrom(consent);
    if (!photo || !agreed) return;
    const asset = await app.store.addAsset({ kind: 'image', name: name.trim(), blob: photo });
    const avatar: Avatar = { id: crypto.randomUUID(), name: name.trim(), photoAssetId: asset.id, consent: agreed, createdAt: Date.now(), ...(starter && { starterId: starter.id }) };
    await app.store.avatars.put(avatar);
    await onSaved(avatar, { script: script.trim(), voice });
  });
  const missing = !photo ? 'Add a photo to continue.' : !name.trim() ? 'Give the avatar a name.' : !consent.basis ? 'Say who is in the photo.' : !consent.ticked ? 'Tick the box to confirm.' : null;
  const next = () => { if (photo) setStep('who'); else file.current?.click(); };
  const back = () => { making.cancel(); setStep('first'); };
  const trouble = <>{making.error ? <Notice tone="danger">{making.error}</Notice> : null}{making.warning ? <Notice tone="warn">{making.warning}</Notice> : null}</>;

  return <div className="mk"><form className="mk-in" onSubmit={(e) => { e.preventDefault(); e.stopPropagation(); if (making.busy || saving.busy) return; if (step === 'who' ? !missing : step === 'first') { if (step === 'who') void save(); else next(); } }}>
    <label className={`mk-pic ${over ? 'mk-over' : ''}`} onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={(e) => { e.preventDefault(); setOver(false); upload(e.dataTransfer.files[0]); }}>
      {url ? <img src={url} alt={made ? 'Generated person' : 'Your photo'} /> : <PhotoScene />}
      <span className="mk-hint"><b>{making.busy ? 'Preparing the photo...' : photo ? 'Choose a different photo' : 'Choose a photo, or drop one here'}</b>{url ? null : <small>JPEG, PNG or WebP, up to 20 MB. Location and camera details are removed.</small>}</span>
      <i><ImagePlus size={16} aria-hidden="true" /></i>
      <input ref={file} type="file" className="sr-only" accept={PICTURE_TYPES.join(',')} onChange={(e) => { upload(e.target.files?.[0]); e.target.value = ''; }} /></label>
    <div className="mk-form"><h2>{starter ? 'Use this presenter' : <>Create your<em>own avatar</em></>}</h2>
      <p>{starter ? 'This portrait is AI-generated. Confirm that you want to use it in your videos.' : 'Choose a photo of yourself or someone who agreed to appear in your video.'}</p>
      <div className={`mk-card mk-${step}`}>
        {step === 'first' ? <>{withScript ? <label className="mk-script"><span>Your script</span><textarea maxLength={MAX_SCRIPT} value={script} onChange={(e) => setScript(e.target.value)} placeholder="Write the first words of your video..." /></label>
          : <div className="mk-script"><span>Photos that work well</span><ul><li>One person, looking at the camera.</li><li>Head and shoulders in view, mouth closed.</li><li>Even light, with nothing over the mouth.</li><li>At least 512 pixels on each side.</li></ul></div>}
          {trouble}
          {withScript ? <div className="mk-under"><button type="button" onClick={() => setScript(SAMPLE)}><PenLine size={14} aria-hidden="true" />Sample script</button><small aria-label={`${script.length} of ${MAX_SCRIPT} characters`}>{script.length}/{MAX_SCRIPT}</small></div> : null}
          <div className="mk-chips">
            {withScript ? <div><span>Voice</span><button type="button" className="mk-chip" aria-haspopup="dialog" aria-label={voice ? `Voice: ${voice.name}` : 'Choose a voice'} onClick={() => setChoosing(true)}><AudioLines size={16} aria-hidden="true" /><b>{voice?.name ?? 'Any voice'}</b></button></div> : null}
            <div><span>Presenter</span><Popover label="Where your avatar comes from" className="mk-chip mk-dashed" trigger={<><CircleUserRound size={16} aria-hidden="true" /><b>{name.trim() || 'Your avatar'}</b></>}>{(close) => <div className="ppl-menu">
              <button type="button" onClick={() => { close(); file.current?.click(); }}><ImagePlus size={18} aria-hidden="true" />Upload a photo</button>
              <button type="button" onClick={() => { close(); setStep('generate'); }}><Sparkles size={18} aria-hidden="true" />Generate a person</button>
              <StubButton stub="avatar-from-video"><Video size={18} aria-hidden="true" />Learn from a video</StubButton></div>}</Popover></div></div></>
          : <button type="button" className="mk-back" onClick={back}><ArrowLeft size={14} aria-hidden="true" />{withScript ? 'Back to the script' : 'Back'}</button>}
        {step === 'generate' ? <><SetupNotice stage="image" purpose="Generating a person" />
          {image ? <><Field label="Describe a made-up person" help="Do not name or describe a real person."><textarea className="input" rows={3} maxLength={1000} value={prompt} onChange={(e) => setPrompt(e.target.value)} placeholder="A friendly science teacher in her fifties, green cardigan" /></Field>
            <p className="small muted" aria-live="polite">{making.busy ? progressText(making.progress, 'Working...') : `Cost: ${money(image.adapter.image?.estimate() ?? { usd: null, note: 'not known' })}`}</p><DataNote stage="image" /></> : null}{trouble}</> : null}
        {step === 'who' ? <>{trouble}<Field label="Name"><input id={nameId} className="input" maxLength={80} value={name} onChange={(e) => setName(e.target.value)} /></Field>
          <ConsentFields key={String(made)} value={consent} onChange={setConsent} {...(made ? { only: 'synthetic' as const } : {})} />
          {face.kind !== 'none' ? <p className="small muted">Saving keeps the photo in this browser. What {face.provider.manifest.name} is sent when you create a video: {face.provider.manifest.dataSent}</p> : null}
          {made && !starter ? <button type="button" className="mk-back" onClick={() => setStep('generate')}><UserRound size={14} aria-hidden="true" />Generate another person</button> : null}</> : null}
      </div>
      {saving.error ? <Notice tone="danger">{saving.error}</Notice> : null}
      {step === 'first' ? <button type="submit" className="mk-go">{photo ? 'Continue' : 'Create my avatar'}</button>
        : step === 'generate' ? making.busy ? <Button className="mk-go mk-plain" onClick={making.cancel}>Cancel</Button> : <button type="button" className="mk-go" disabled={!image || !prompt.trim()} onClick={() => void generate()}>Generate picture</button>
          : <><button type="submit" className="mk-go" disabled={Boolean(missing) || saving.busy || making.busy}>{saveLabel ?? (startsVideo || script.trim() || voice ? 'Save and start a video' : 'Save avatar')}</button>{missing ? <p className="mk-missing">{missing}</p> : null}</>}</div>
  </form>{withScript ? <VoiceDialog open={choosing} value={voice} onClose={() => setChoosing(false)} onPick={(v) => { setVoice(v); setChoosing(false); }} /> : null}</div>;
}
