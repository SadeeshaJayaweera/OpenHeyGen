import { expect, it } from 'vitest';
import { fal } from '../src/adapters/fal.ts';
import { advance, blob, bytes, context, failure, json, server, settle, useFastClock } from './helpers.ts';

useFastClock();
const Q = 'https://queue.fal.run'; const KEY = 'SECRET-fal'; const JOB = `${Q}/veed/fabric-1.0/requests/r1`;
const queued = json({ status: 'IN_QUEUE', request_id: 'r1', response_url: JOB, status_url: `${JOB}/status`, cancel_url: `${JOB}/cancel`, queue_position: 0 });
const status = (s: string, extra = {}) => json({ status: s, request_id: 'r1', ...extra });
const routes = () => ({
  'POST https://rest.fal.ai/storage/upload/initiate': (c: { body: unknown }) => { const n = (c.body as { file_name: string }).file_name; return json({ upload_url: `https://v3b.fal.media/put/${n}?sig=1`, file_url: `https://v3b.fal.media/files/b/${n}` }); },
  'PUT https://v3b.fal.media/': new Response(''),
  [`POST ${Q}/`]: queued,
  [`GET ${JOB}/status`]: (_: unknown, n: number) => [status('IN_QUEUE'), status('IN_PROGRESS')][n - 1] ?? status('COMPLETED'),
  [`GET ${JOB}`]: json({ video: { url: 'https://v3.fal.media/files/out.mp4', content_type: 'video/mp4' } }),
  'GET https://v3.fal.media/': bytes('video/mp4', 50),
  [`PUT ${JOB}/cancel`]: json({ status: 'CANCELLATION_REQUESTED' }, 202),
});
const animate = (over: Record<string, unknown> = {}, req = {}, creds = {}) => {
  const s = server({ ...routes(), ...over } as Parameters<typeof server>[0]); const c = context(s.fetch, { apiKey: KEY, ...creds });
  return { ...s, ...c, run: fal.talkingPhoto!.animate({ photo: blob('image/jpeg'), audio: blob('audio/wav'), durationSec: 10, resolution: '480p', ...req }, c.ctx) };
};

it('uploads, queues, polls and downloads', async () => {
  const t = animate({}, { motionPrompt: 'waves' });
  expect((await settle(t.run)).video.size).toBe(50);
  expect(t.to(`POST ${Q}`)[0]!.body).toEqual({ image_url: 'https://v3b.fal.media/files/b/photo.jpeg', audio_url: 'https://v3b.fal.media/files/b/voice.wav', resolution: '480p' });
  expect(t.to('POST https://rest.fal.ai')[0]!.headers.get('x-fal-object-lifecycle')).toBe('{"expiration_duration_seconds":86400}');
});
it('sends the key to fal APIs only, never to file hosts', async () => {
  const t = animate(); await settle(t.run);
  for (const c of t.calls) { expect(c.url).not.toContain(KEY); expect(c.headers.get('authorization')).toBe(/^https:\/\/(queue\.fal\.run|rest\.fal\.ai)\//.test(c.url) ? `Key ${KEY}` : null); }
});
it('does not follow job links to another host', async () => {
  const t = animate({ [`POST ${Q}/`]: json({ request_id: 'r1', status_url: 'https://evil.test/s', response_url: JOB, cancel_url: JOB }) });
  await failure(t.run); expect(t.calls.some((c) => c.url.includes('evil'))).toBe(false);
});
it('uses another model with only the shared inputs', async () => {
  const t = animate({}, { motionPrompt: 'waves', durationSec: 90 }, { endpoint: 'fal-ai/some/avatar' }); await settle(t.run);
  expect(t.to(`POST ${Q}/fal-ai/some/avatar`)[0]!.body).toEqual({ image_url: expect.any(String) as string, audio_url: expect.any(String) as string, prompt: 'waves' });
  for (const endpoint of ['../../x', 'one', 'a/b?c=d', 'https://x.test/a']) expect((await failure(animate({}, {}, { endpoint }).run)).code).toBe('invalid-input');
});
it('refuses more than a minute before uploading', async () => { const t = animate({}, { durationSec: 61 }); await failure(t.run); expect(t.calls).toEqual([]); });
it.each([
  [401, { detail: 'No user found' }, 'auth'], [403, { detail: 'User is locked. Reason: Exhausted balance.' }, 'balance'], [403, { detail: 'nope' }, 'auth'],
  [422, { detail: [{ type: 'content_policy_violation', msg: 'flagged' }] }, 'rejected'], [429, { detail: 'busy' }, 'rate-limit'], [404, { detail: 'x' }, 'invalid-input'],
] as const)('maps %i %j to %s', async (code, body, want) => {
  const e = await failure(animate({ [`POST ${Q}/`]: json(body, code, { 'Retry-After': '4' }) }).run);
  expect(e.code).toBe(want); expect(e.message).not.toContain(KEY); if (want === 'rate-limit') expect(e.retryAfterSec).toBe(4);
});
it('spots a failed job that reports COMPLETED', async () => {
  const t = animate({ [`GET ${JOB}/status`]: status('COMPLETED', { error: 'Runner crashed', error_type: 'runner_disconnected' }) });
  expect((await failure(t.run)).message).toMatch(/Runner crashed/); expect(t.to('GET https://v3.fal.media')).toEqual([]);
});
it('reports a rejection that arrives with the result', async () => {
  expect((await failure(animate({ [`GET ${JOB}`]: json({ detail: [{ type: 'content_policy_violation', msg: 'x' }] }, 422), [`GET ${JOB}/status`]: status('COMPLETED') }).run)).code).toBe('rejected');
});
it('cancels the job at fal', async () => {
  const t = animate({ [`GET ${JOB}/status`]: status('IN_PROGRESS') }); t.run.catch(() => {});
  await advance(10_000); t.stop.abort();
  expect((await failure(t.run)).code).toBe('cancelled'); await advance(500);
  expect(t.to(`PUT ${JOB}/cancel`)).toHaveLength(1);
});
it('keeps the job ticket on polling timeout so a late completion can be collected', async () => {
  let cleared = false;
  const s = server({ ...routes(), [`GET ${JOB}/status`]: status('IN_PROGRESS') });
  const c = context(s.fetch, { apiKey: KEY });
  const job = { resume: undefined, sending: async () => {}, accepted: async () => {}, over: async () => { cleared = true; } };
  const run = fal.talkingPhoto!.animate({ photo: blob('image/jpeg'), audio: blob('audio/wav'), durationSec: 10, resolution: '480p' }, { ...c.ctx, job });
  run.catch(() => {});
  await advance(3_610_000);
  const err = await failure(run);
  expect(err.code).toBe('timeout');
  expect(cleared).toBe(false);
  expect(s.to(`PUT ${JOB}/cancel`)).toHaveLength(0);
});
