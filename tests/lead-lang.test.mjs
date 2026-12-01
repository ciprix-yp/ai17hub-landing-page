// Câmpul opțional `lang` din corpul cererii: 'ro' sau 'en' (sensibil la majuscule); lipsă sau null => 'ro'; orice
// altceva => 400 invalid, înainte de siteverify (tokenul nu se consumă). Notificarea către echipă rămâne în română
// și adaugă rândul „Limba formularului: RO|EN”. Fără D1 (ca la lansare) și cu LEAD_CONFIRM=off: aici nu se testează confirmarea
// (limba ei: tests/lead-confirm.test.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { handleLead, notifyEmail, parseLead } from '../server/lead.js';

const ORIGIN = 'https://ai17hub.ro';
const NOW = new Date('2026-11-25T10:00:00.000Z');

const validBody = () => ({
  name: 'Ion Popescu',
  email: 'ion@firmata.ro',
  interest: 'incubare',
  company: 'Firma SRL',
  gdpr: true,
  turnstileToken: 'tok',
  hp_x7: '',
});

const makeRequest = (body) =>
  new Request(`${ORIGIN}/api/lead`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: ORIGIN, 'CF-Connecting-IP': '203.0.113.7' },
    body: JSON.stringify(body),
  });

const hostOf = (url) => new URL(String(url)).hostname;

function setup() {
  const calls = [];
  const fetchFn = async (url, init) => {
    calls.push({ url: String(url), init });
    if (hostOf(url) === 'challenges.cloudflare.com') return new Response(JSON.stringify({ success: true, hostname: 'ai17hub.ro' }), { status: 200 });
    if (hostOf(url) === 'api.resend.com') return new Response('{}', { status: 200 });
    throw new Error(`fetch neasteptat: ${url}`);
  };
  const env = { TURNSTILE_SECRET_KEY: 's', RESEND_API_KEY: 'k', LEAD_NOTIFY_TO: 'office@ai17hub.ro', LEAD_CONFIRM: 'off' };
  const run = async (body) => {
    const res = await handleLead(makeRequest(body), env, { fetchFn, now: () => NOW, randomId: () => 'id-1', waitUntil: () => {}, sleep: async () => {} });
    return { res, json: await res.json() };
  };
  const siteverify = () => calls.filter((c) => hostOf(c.url) === 'challenges.cloudflare.com');
  const mails = () => calls.filter((c) => hostOf(c.url) === 'api.resend.com').map((c) => JSON.parse(c.init.body));
  return { run, siteverify, mails };
}

test('lang lipsă sau null => ro: rândul „Limba formularului: RO” în notificare', async () => {
  for (const patch of [{}, { lang: null }, { lang: undefined }]) {
    const { run, mails } = setup();
    const { res, json } = await run({ ...validBody(), ...patch });
    assert.equal(res.status, 200, JSON.stringify(patch));
    assert.deepEqual(json, { ok: true });
    const [mail] = mails();
    assert.ok(mail.text.split('\n').includes('Limba formularului: RO'), JSON.stringify(patch));
  }
});

test('lang "ro" și "en": rândul pe limbă, în română; subiectul neschimbat; un singur email, către echipă (fără confirmare către vizitator)', async () => {
  const subjects = [];
  for (const lang of ['ro', 'en']) {
    const { run, mails } = setup();
    const { res } = await run({ ...validBody(), lang });
    assert.equal(res.status, 200);
    const sent = mails();
    assert.equal(sent.length, 1, `${lang}: doar notificarea`);
    assert.deepEqual(sent[0].to, ['office@ai17hub.ro']);
    assert.ok(!JSON.stringify(sent).includes('"ion@firmata.ro"]'), 'vizitatorul nu e destinatar');
    const lines = sent[0].text.split('\n');
    assert.ok(lines.includes(`Limba formularului: ${lang.toUpperCase()}`), lang);
    assert.ok(lines.includes('Lead nou de pe site') && lines.includes('Nume: Ion Popescu'), 'restul corpului, în română');
    assert.ok(!lines.includes(`Limba formularului: ${lang === 'ro' ? 'EN' : 'RO'}`));
    subjects.push(sent[0].subject);
  }
  assert.deepEqual(subjects, ['[ai17hub] Lead nou (incubare): Ion Popescu', '[ai17hub] Lead nou (incubare): Ion Popescu']);
});

test('lang invalid ("EN", "fr", "", 123, {}, [], true, " en") => 400 invalid, fără apel la siteverify, fără email', async () => {
  for (const lang of ['EN', 'Ro', 'fr', '', ' en', 'en ', 123, 0, false, true, {}, [], ['en']]) {
    const { run, siteverify, mails } = setup();
    const { res, json } = await run({ ...validBody(), lang });
    assert.equal(res.status, 400, JSON.stringify(lang));
    assert.deepEqual(json, { ok: false, error: 'invalid' }, JSON.stringify(lang));
    assert.equal(siteverify().length, 0, `${JSON.stringify(lang)}: tokenul nu se consumă`);
    assert.equal(mails().length, 0);
  }
});

test('parseLead: lang normalizat în lead; notifyEmail fără lang (apel direct) cade pe RO', () => {
  const base = { name: 'A', email: 'a@b.ro', interest: 'lab', gdpr: true };
  assert.equal(parseLead({ ...base, lang: 'en' }).lead.lang, 'en');
  assert.equal(parseLead(base).lead.lang, 'ro');
  assert.equal(parseLead({ ...base, lang: null }).lead.lang, 'ro');
  assert.deepEqual(parseLead({ ...base, lang: 'EN' }), { ok: false, error: 'invalid' });
  const { subject, text } = notifyEmail({ name: 'a', interest: 'lab', email: 'a@b.ro', company: null, consentAt: 'x', id: 'i' });
  assert.ok(text.includes('Limba formularului: RO'));
  assert.equal(subject, '[ai17hub] Lead nou (lab): a');
});

test('un câmp nevalid mai înainte (nume) rămâne cu codul lui, nu "invalid" din cauza lang', () => {
  assert.deepEqual(parseLead({ name: '', email: 'a@b.ro', interest: 'lab', gdpr: true, lang: 'xx' }), { ok: false, error: 'name' });
});
