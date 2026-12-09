import test from 'node:test';
import assert from 'node:assert/strict';
import { handleLead, notifyEmail } from '../server/lead.js';
import { parsePhone, MAX_PHONE_LENGTH } from '../src/lib/phone.js';

// Cazuri-limită pentru telefonul opțional, adăugate la verificarea independentă (completează tests/phone.test.mjs):
// limita de 30 de caractere, 6/15 cifre cu prefix 00, NBSP și caractere bidi, tipuri non-string prin handler,
// valori ostile care nu trebuie să ajungă în notificare, idempotența normalizării.

const GOOD = { name: 'Ion Popescu', email: 'ion@firmata.ro', interest: 'incubare', gdpr: true };

test('limita de lungime: exact 30 de caractere trece (15 cifre + separatori), 31 pică', () => {
  const thirty = '+1-2-3-4-5-6-7-8-9-0-1-2-3-4-5';
  assert.equal(thirty.length, MAX_PHONE_LENGTH);
  assert.deepEqual(parsePhone(thirty), { ok: true, value: '+123456789012345' });
  const thirtyOne = `${thirty}-`;
  assert.equal(thirtyOne.length, MAX_PHONE_LENGTH + 1);
  assert.deepEqual(parsePhone(thirtyOne), { ok: false });
  // Spațiile de la margini nu se numără (trim înainte de limită).
  assert.deepEqual(parsePhone(`   ${thirty}   `), { ok: true, value: '+123456789012345' });
});

test('prefix 00: cifrele rămase după 00 contează (6..15), nu cele de dinainte de normalizare', () => {
  assert.deepEqual(parsePhone(`00${'1'.repeat(15)}`), { ok: true, value: `+${'1'.repeat(15)}` }); // 15 cifre după 00
  assert.deepEqual(parsePhone(`00${'1'.repeat(16)}`), { ok: false }); // 16 după 00
  assert.deepEqual(parsePhone(`00${'1'.repeat(6)}`), { ok: true, value: `+${'1'.repeat(6)}` }); // 6 după 00
  assert.deepEqual(parsePhone(`00${'1'.repeat(5)}`), { ok: false }); // 5 după 00 (7 cifre în total, dar prea puține)
  assert.deepEqual(parsePhone('000000'), { ok: false });
  assert.deepEqual(parsePhone('+00 40 722 123 456'), { ok: false }); // + urmat de 0: prefix de țară invalid
});

test('`+` dublu sau în afara poziției 0, inclusiv după spații sau paranteze, pică', () => {
  for (const bad of ['++40722123456', '+ +40722123456', '(+40) 722 123 456', '40+722123456', '+40722123456+', '+4 0+722123456']) {
    assert.deepEqual(parsePhone(bad), { ok: false }, bad);
  }
});

test('prefix de țară care începe cu 0 e respins; 0-urile de după +40 se elimină toate (idempotent)', () => {
  for (const bad of ['0000000000', '+0000000', '00 0722 123 456', '+0722 123 456']) {
    assert.deepEqual(parsePhone(bad), { ok: false }, bad);
  }
  assert.deepEqual(parsePhone('+40 00722123456'), { ok: true, value: '+40722123456' });
  const once = parsePhone('+40 00722123456');
  assert.deepEqual(parsePhone(once.value), once);
});

test('„+40 0722 …” (prefixul țării urmat de 0-ul național): 0-ul se elimină, doar pentru +40', () => {
  assert.deepEqual(parsePhone('+40 0722 123 456'), { ok: true, value: '+40722123456' });
  assert.deepEqual(parsePhone('0040 0722 123 456'), { ok: true, value: '+40722123456' });
  assert.deepEqual(parsePhone('+40 722 123 456'), { ok: true, value: '+40722123456' });
  assert.deepEqual(parsePhone('+44 0 20 7946 0958'), { ok: true, value: '+4402079460958' }); // alte țări: neatinse
});

test('spații Unicode: NBSP/NNBSP la margini se taie (trim), în interior pică; bidi/zero-width la margini pică', () => {
  assert.deepEqual(parsePhone('  0722 123 456  '), { ok: true, value: '+40722123456' });
  assert.deepEqual(parsePhone(' 0722123456 '), { ok: true, value: '+40722123456' });
  for (const ch of [' ', ' ', ' ', '　']) assert.deepEqual(parsePhone(`0722${ch}123456`), { ok: false }, `interior U+${ch.codePointAt(0).toString(16)}`);
  // `trim()` nu taie aceste caractere: ele ajung în lista albă și sunt respinse.
  for (const cp of [0x200e, 0x200f, 0x202a, 0x202c, 0x202d, 0x202e, 0x2066, 0x2069, 0x200b]) {
    const ch = String.fromCodePoint(cp);
    assert.deepEqual(parsePhone(`${ch}0722123456`), { ok: false }, `început U+${cp.toString(16)}`);
    assert.deepEqual(parsePhone(`0722123456${ch}`), { ok: false }, `sfârșit U+${cp.toString(16)}`);
  }
});

test('normalizarea e idempotentă: valoarea normalizată se re-validează la ea însăși', () => {
  for (const input of ['0722 123 456', '0040722123456', '+44 20 7946 0958', '123456', '(021) 123.45.67', '07221234567', '+40 0722 123 456']) {
    const once = parsePhone(input);
    assert.equal(once.ok, true, input);
    assert.deepEqual(parsePhone(once.value), { ok: true, value: once.value }, input);
  }
});

function e2e() {
  const resend = [];
  const pending = [];
  const fetchFn = async (url, init) => {
    const host = new URL(String(url)).hostname;
    if (host === 'challenges.cloudflare.com') return new Response(JSON.stringify({ success: true, hostname: 'ai17hub.ro' }), { status: 200 });
    if (host === 'api.resend.com') {
      resend.push(JSON.parse(init.body));
      return new Response('{}', { status: 200 });
    }
    throw new Error(`fetch neasteptat: ${url}`);
  };
  const env = { TURNSTILE_SECRET_KEY: 's', RESEND_API_KEY: 'k', LEAD_NOTIFY_TO: 'office@ai17hub.ro' };
  const run = async (payload, rawBody) => {
    const request = new Request('https://ai17hub.ro/api/lead', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: 'https://ai17hub.ro', 'CF-Connecting-IP': '203.0.113.8' },
      body: rawBody ?? JSON.stringify({ ...GOOD, turnstileToken: 'tok', hp_x7: '', ...payload }),
    });
    const res = await handleLead(request, env, {
      fetchFn,
      now: () => new Date('2026-12-09T10:00:00.000Z'),
      randomId: () => 'id-edge',
      waitUntil: (p) => pending.push(p),
      sleep: async () => {},
    });
    await Promise.all(pending);
    return { res, json: await res.json() };
  };
  return { resend, run };
}

test('handler: `phone` de alt tip decât string (obiect, array, număr, boolean) => 400 phone, nimic trimis', async () => {
  for (const phone of [{ n: '0722123456' }, ['0722123456'], 722123456, 0, true, false]) {
    const { resend, run } = e2e();
    const { res, json } = await run({ phone });
    assert.equal(res.status, 400, JSON.stringify(phone));
    assert.deepEqual(json, { ok: false, error: 'phone' }, JSON.stringify(phone));
    assert.equal(resend.length, 0, JSON.stringify(phone));
  }
});

test('handler: telefon ostil (rând nou, antet, bidi, foarte lung) nu ajunge în niciun email: 400 phone', async () => {
  const hostile = [
    '0722123456\r\nBcc: evil@x.ro',
    '0722123456\nInteres: lab',
    `0722123456${String.fromCodePoint(0x202e)}`,
    `+${'1'.repeat(40)}`,
    '1'.repeat(500),
  ];
  for (const phone of hostile) {
    const { resend, run } = e2e();
    const { res, json } = await run({ phone });
    assert.equal(res.status, 400, JSON.stringify(phone).slice(0, 40));
    assert.equal(json.error, 'phone');
    assert.equal(resend.length, 0);
  }
});

test('handler: corp peste limită cu un telefon uriaș nu e acceptat și nu trimite emailuri', async () => {
  const { resend, run } = e2e();
  const { res } = await run({ phone: '1'.repeat(20_000) });
  assert.notEqual(res.status, 200);
  assert.ok(res.status >= 400 && res.status < 500);
  assert.equal(resend.length, 0);
});

test('subiectul notificării nu conține telefonul, nici măcar pe un singur rând cu nume lung', () => {
  const lead = { name: 'N'.repeat(120), email: 'a@b.ro', phone: '+40722123456', interest: 'lab', lang: 'ro', consentAt: 'x', id: 'i' };
  const { subject, text } = notifyEmail(lead);
  assert.ok(!subject.includes('722123456'));
  assert.ok(subject.length <= 180);
  assert.equal(text.split('\n').filter((l) => l.startsWith('Telefon:')).length, 1);
});
