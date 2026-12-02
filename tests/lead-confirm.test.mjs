// Confirmarea catre vizitator, calea FARA D1 (lansarea): dupa o notificare reusita, best-effort prin waitUntil,
// text fix RO/EN, dedupe prin cheia de idempotenta Resend (24 h). Nicio cerere reala: fetch e fals.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { handleLead, normalizeEmail, confirmEmail } from '../server/lead.js';
import { buildConfirmEmail, confirmIdempotencyKey, CONFIRM_FIRM, CONFIRM_COLORS, CONFIRM_PHONE_LABEL } from '../server/confirm-email.js';
import { firmFileValues, FIRMA_SEDIU_EN } from '../src/lib/firm.js';
import { decodeEntities, stripElements } from './html-helpers.mjs';

const ORIGIN = 'https://ai17hub.ro';
const NOW = new Date('2026-12-02T10:00:00.000Z');
const RO = JSON.parse(readFileSync(new URL('../src/i18n/ro.json', import.meta.url), 'utf8'));
const EN = JSON.parse(readFileSync(new URL('../src/i18n/en.json', import.meta.url), 'utf8'));
const VISITOR = 'ion@firmata.ro';

const body = (over = {}) => ({
  name: 'Ion Popescu', email: VISITOR, interest: 'incubare', company: 'MASSTUDIO SRL', gdpr: true, turnstileToken: 'tok', hp_x7: '', ...over,
});
const req = (payload = body(), origin = ORIGIN) =>
  new Request(`${origin}/api/lead`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: origin, 'CF-Connecting-IP': '203.0.113.7' },
    body: JSON.stringify(payload),
  });
/** D1 pe node:sqlite cu migratia reala (interogarile serverului ruleaza pe SQL adevarat). */
function newDb() {
  const raw = new DatabaseSync(':memory:');
  raw.exec(readFileSync(new URL('../migrations/0001_lead.sql', import.meta.url), 'utf8'));
  return {
    prepare(sql) {
      const st = raw.prepare(sql);
      return {
        bind: (...a) => ({
          first: async () => st.get(...a) ?? null,
          run: async () => ({ meta: { changes: st.run(...a).changes } }),
        }),
      };
    },
  };
}
const hostOf = (url) => new URL(String(url)).hostname;
const sha = (s) => createHash('sha256').update(s).digest('hex');

/** `resend(call)`: call = { to, kind, key, body }; intoarce Response sau arunca. kind = 'notify' | 'confirm'. */
function setup({ env = {}, resend, captchaHost = 'ai17hub.ro' } = {}) {
  const calls = [];
  const fetchFn = async (url, init) => {
    if (hostOf(url) === 'challenges.cloudflare.com') {
      return new Response(JSON.stringify({ success: true, hostname: captchaHost }), { status: 200 });
    }
    if (hostOf(url) !== 'api.resend.com') throw new Error(`fetch neasteptat: ${url}`);
    const parsed = JSON.parse(init.body);
    const call = {
      body: parsed,
      raw: init.body,
      key: init.headers['Idempotency-Key'],
      kind: parsed.to[0] === 'office@ai17hub.ro' ? 'notify' : 'confirm',
    };
    calls.push(call);
    return resend ? resend(call) : new Response('{}', { status: 200 });
  };
  const pending = [];
  const sleeps = [];
  let n = 0;
  const fullEnv = { TURNSTILE_SECRET_KEY: 's', RESEND_API_KEY: 'k', LEAD_NOTIFY_TO: 'office@ai17hub.ro', ...env };
  const deps = { fetchFn, now: () => NOW, randomId: () => `id-${(n += 1)}`, waitUntil: (p) => pending.push(p), sleep: async (ms) => void sleeps.push(ms) };
  /** Intoarce raspunsul DUPA handleLead, fara sa astepte waitUntil; `settle()` asteapta lucrul din fundal. */
  const run = async (request = req()) => {
    const res = await handleLead(request, fullEnv, deps);
    return { res, json: await res.json(), settle: () => Promise.all(pending) };
  };
  return { calls, run, sleeps, env: fullEnv };
}

/** Captureaza tot ce se scrie in console in timpul rularii. */
async function capture(fn) {
  const lines = [];
  const saved = { log: console.log, warn: console.warn, error: console.error };
  for (const k of Object.keys(saved)) console[k] = (...a) => lines.push([k, a.map(String).join(' ')]);
  try {
    return { result: await fn(), lines };
  } finally {
    Object.assign(console, saved);
  }
}

test('confirmarea pleaca DUPA notificare, in fundal: raspunsul nu asteapta confirmarea', async () => {
  const s = setup();
  const { res, json, settle } = await s.run();
  assert.equal(res.status, 200);
  assert.deepEqual(json, { ok: true });
  assert.deepEqual(s.calls.map((c) => c.kind), ['notify'], 'la momentul raspunsului a plecat doar notificarea');
  await settle();
  assert.deepEqual(s.calls.map((c) => c.kind), ['notify', 'confirm']);
});

test('confirmare: un singur destinatar (vizitatorul), Reply-To office@, antete anti-raspuns, text + html, RO implicit', async () => {
  const s = setup();
  const { settle } = await s.run();
  await settle();
  const c = s.calls[1].body;
  assert.deepEqual(c.to, [VISITOR]);
  assert.equal(c.reply_to, 'office@ai17hub.ro');
  assert.deepEqual(c.headers, { 'Auto-Submitted': 'auto-generated', 'X-Auto-Response-Suppress': 'All' });
  assert.equal(c.subject, 'Îți mulțumim că ne-ai contactat – AI17 HUB');
  assert.ok(c.text.split('\n').includes('Îți mulțumim că ne-ai contactat! Am primit datele trimise prin formularul de pe ai17hub.ro.'));
  assert.ok(c.text && c.html);
  assert.ok(!('cc' in c) && !('bcc' in c));
});

test('lang=en => subiect si corp in engleza', async () => {
  const s = setup();
  const { settle } = await s.run(req(body({ lang: 'en' })));
  await settle();
  const c = s.calls[1].body;
  assert.equal(c.subject, 'Thank you for contacting us – AI17 HUB');
  const lines = c.text.split('\n');
  assert.equal(lines[0], 'Hello,');
  assert.ok(lines.includes('Thank you for contacting us! We received the details you sent through the form on ai17hub.ro.'));
  assert.ok(c.html.startsWith('<!doctype html>\n<html lang="en">'));
  assert.ok(lines.some((l) => l === 'Privacy policy: https://ai17hub.ro/en/legal/privacy/'));
});

test('notificarea esueaza => 500 si confirmarea NU pleaca (nici 4xx, nici 5xx)', async () => {
  for (const status of [401, 422, 500]) {
    const s = setup({ resend: () => new Response('{"name":"x"}', { status }) });
    const out = await capture(() => s.run());
    await out.result.settle();
    assert.equal(out.result.res.status, 500, `status ${status}`);
    assert.ok(s.calls.every((c) => c.kind === 'notify'), `status ${status}: nicio confirmare`);
  }
});

test('preview: nu pleaca nimic spre Resend (nici notificare, nici confirmare)', async () => {
  const s = setup({ env: { TURNSTILE_SECRET_KEY: `1x${'0'.repeat(30)}AA` }, captchaHost: 'example.com' });
  const origin = 'https://abc.ai17hub-landing-page.pages.dev';
  const out = await capture(async () => {
    const r = await s.run(req(body(), origin));
    await r.settle();
    return r;
  });
  assert.equal(out.result.res.status, 200);
  assert.deepEqual(out.result.json, { ok: true, simulated: true });
  assert.equal(s.calls.length, 0);
});

test('LEAD_CONFIRM: off|false|0|no (trim, litere mici) opresc confirmarea; notificarea pleaca; restul nu opreste', async () => {
  for (const value of ['off', 'OFF', ' Off ', 'false', 'FALSE', '0', 'no', ' No\n']) {
    const off = setup({ env: { LEAD_CONFIRM: value } });
    await (await off.run()).settle();
    assert.deepEqual(off.calls.map((c) => c.kind), ['notify'], `LEAD_CONFIRM=${JSON.stringify(value)}`);
  }
  for (const value of [undefined, '', 'on', 'true', '1', 'yes', 'offf']) {
    const s = setup({ env: { LEAD_CONFIRM: value } });
    await (await s.run()).settle();
    assert.deepEqual(s.calls.map((c) => c.kind), ['notify', 'confirm'], `LEAD_CONFIRM=${String(value)}`);
  }
});

test('LEAD_CONFIRM opreste confirmarea si pe calea CU D1 (inainte de shouldConfirm)', async () => {
  const s = setup({ env: { LEADS_DB: newDb(), LEAD_CONFIRM: ' OFF ' } });
  await (await s.run()).settle();
  assert.deepEqual(s.calls.map((c) => c.kind), ['notify']);
  const on = setup({ env: { LEADS_DB: newDb() } });
  await (await on.run()).settle();
  assert.deepEqual(on.calls.map((c) => c.kind), ['notify', 'confirm']);
});

test('adrese din domeniul propriu (@ai17hub.ro, orice litere): fara confirmare, cu si fara D1; alt subdomeniu/domeniu nu e exceptat', async () => {
  for (const email of ['test@ai17hub.ro', 'Office@AI17HUB.RO', 'x+tag@ai17hub.ro']) {
    for (const env of [{}, { LEADS_DB: newDb() }]) {
      const s = setup({ env });
      await (await s.run(req(body({ email })))).settle();
      assert.deepEqual(s.calls.map((c) => c.kind), ['notify'], `${email} ${Object.keys(env).length ? 'D1' : 'fara D1'}`);
    }
  }
  for (const email of ['x@mail.ai17hub.ro', 'x@ai17hub.com', 'x@notai17hub.ro']) {
    const s = setup();
    await (await s.run(req(body({ email })))).settle();
    assert.deepEqual(s.calls.map((c) => c.kind), ['notify', 'confirm'], email);
  }
});

test('notificarea are exact cheile de azi (fara html/headers): from, to, reply_to, subject, text', async () => {
  const s = setup();
  await (await s.run()).settle();
  assert.deepEqual(Object.keys(s.calls[0].body).sort(), ['from', 'reply_to', 'subject', 'text', 'to']);
});

test('D1 prezent dar INSERT esueaza: NU se confirma (calea fara D1 e doar pentru !db)', async () => {
  const db = newDb();
  const broken = { ...db, prepare: (sql) => { if (sql.startsWith('INSERT')) throw new Error('D1 insert jos'); return db.prepare(sql); } };
  const s = setup({ env: { LEADS_DB: broken } });
  const out = await capture(async () => {
    const r = await s.run();
    await r.settle();
    return r;
  });
  assert.equal(out.result.res.status, 200);
  assert.deepEqual(s.calls.map((c) => c.kind), ['notify']);
});

test('payload fara campuri de la vizitator: nume/companie ostile nu apar in corp, subiect, antete sau cheie', async () => {
  const hostile = { name: 'ZQXNAME <img src=x onerror=alert(1)> Bcc: evil@example.org', company: 'ZQXCOMP&"\'<script>' };
  const s = setup();
  await (await s.run(req(body(hostile)))).settle();
  const confirm = s.calls[1];
  for (const needle of ['ZQXNAME', 'ZQXCOMP', 'evil@example.org', 'onerror', '<script', 'incubare', 'id-1']) {
    assert.ok(!confirm.raw.includes(needle), `${needle} in confirmare`);
    assert.ok(!confirm.key.includes(needle), `${needle} in cheie`);
  }
  // emailul vizitatorului apare DOAR ca destinatar (campul `to`), nu in text/html/subiect/antete
  const { to, ...rest } = confirm.body;
  assert.deepEqual(to, [VISITOR]);
  assert.ok(!JSON.stringify(rest).includes(VISITOR));
  assert.ok(!confirm.key.includes(VISITOR));
  // corpul e identic indiferent de ce a scris vizitatorul
  const other = setup();
  await (await other.run(req(body({ name: 'Altcineva', company: null, interest: 'lab' })))).settle();
  assert.equal(other.calls[1].raw, confirm.raw);
});

test('cheia de idempotenta: lead-confirm- + sha256(email normalizat); identica pentru variante, diferita pentru alte adrese', async () => {
  const keyFor = async (email) => {
    const s = setup();
    await (await s.run(req(body({ email })))).settle();
    return s.calls[1].key;
  };
  const base = await keyFor('ion.popescu@gmail.com');
  assert.equal(base, `lead-confirm-${sha('ionpopescu@gmail.com')}`);
  assert.match(base, /^lead-confirm-[0-9a-f]{64}$/);
  for (const variant of ['Ion.Popescu@Gmail.com', 'ionpopescu+qr@gmail.com', 'i.o.n.p.o.p.e.s.c.u@gmail.com', 'ionpopescu@googlemail.com', ' ionpopescu@gmail.com ']) {
    assert.equal(await keyFor(variant), base, variant);
  }
  assert.notEqual(await keyFor('altcineva@gmail.com'), base);
  assert.notEqual(await keyFor('ion.popescu@firmata.ro'), base);
  // punctele conteaza in afara gmail
  assert.notEqual(await keyFor('a.b@firmata.ro'), await keyFor('ab@firmata.ro'));
  // functia de baza, direct
  assert.equal(await confirmIdempotencyKey(normalizeEmail('A+x@Gmail.com')), `lead-confirm-${sha('a@gmail.com')}`);
});

test('409 invalid_idempotent_request pe confirmare = deja confirmat: 200, fara reincercare, fara log de eroare, fara adresa', async () => {
  const s = setup({
    resend: (c) =>
      c.kind === 'confirm' ? new Response('{"name":"invalid_idempotent_request","message":"x ion@firmata.ro"}', { status: 409 }) : new Response('{}', { status: 200 }),
  });
  const out = await capture(async () => {
    const r = await s.run();
    await r.settle();
    return r;
  });
  assert.equal(out.result.res.status, 200);
  assert.equal(s.calls.filter((c) => c.kind === 'confirm').length, 1, 'fara reincercare');
  assert.deepEqual(s.sleeps, []);
  // singurul avertisment permis e cel vechi, fara legatura cu confirmarea (lipsa LEADS_DB la lansare)
  const noisy = out.lines.filter(([level, text]) => (level === 'error' || level === 'warn') && !text.includes('LEADS_DB'));
  assert.deepEqual(noisy, []);
  assert.ok(out.lines.some(([level, text]) => level === 'log' && text.includes('a primit deja una')), 'log informativ');
  assert.ok(!out.lines.some(([, text]) => text.includes(VISITOR)));
});

/** Ruleaza o cerere cu raspunsul dat pe confirmare; intoarce { status, confirmCalls, lines } (zgomotul LEADS_DB filtrat). */
async function confirmWith(resendResponse) {
  const s = setup({ resend: (c) => (c.kind === 'confirm' ? resendResponse() : new Response('{}', { status: 200 })) });
  const out = await capture(async () => {
    const r = await s.run();
    await r.settle();
    return r;
  });
  return {
    status: out.result.res.status,
    confirmCalls: s.calls.filter((c) => c.kind === 'confirm').length,
    lines: out.lines.filter(([, text]) => !text.includes('LEADS_DB')),
  };
}

test('409 concurrent_idempotent_requests: silentios (fara eroare, fara reincercare), log „stare necunoscuta”, nu „a primit deja una”', async () => {
  const r = await confirmWith(() => new Response('{"name":"concurrent_idempotent_requests"}', { status: 409 }));
  assert.equal(r.status, 200);
  assert.equal(r.confirmCalls, 1);
  assert.deepEqual(r.lines.filter(([level]) => level !== 'log'), []);
  assert.ok(r.lines.some(([, text]) => text.includes('stare necunoscuta')));
  assert.ok(!r.lines.some(([, text]) => text.includes('a primit deja una')));
});

test('alt 409 (resource_locked / fara nume): eroare logata, fara reincercare, raspuns 200', async () => {
  for (const payload of ['{"name":"resource_locked"}', '{}', 'nu e json']) {
    const r = await confirmWith(() => new Response(payload, { status: 409 }));
    assert.equal(r.status, 200, payload);
    assert.equal(r.confirmCalls, 1, payload);
    assert.ok(r.lines.some(([level, text]) => level === 'error' && text.includes('409')), payload);
  }
});

test('numele de eroare de dedupe cu alt status (422/429/400) = eroare, nu dedupe', async () => {
  for (const status of [400, 422, 429]) {
    for (const name of ['invalid_idempotent_request', 'concurrent_idempotent_requests']) {
      const r = await confirmWith(() => new Response(JSON.stringify({ name }), { status }));
      assert.equal(r.status, 200);
      assert.ok(r.lines.some(([level, text]) => level === 'error' && text.includes(String(status))), `${status} ${name}`);
      assert.ok(!r.lines.some(([level, text]) => level === 'log' && /omisa/.test(text)), `${status} ${name}`);
    }
  }
});

test('409 pe NOTIFICARE ramane eroare (nu e tratat ca dedupe): 500', async () => {
  const s = setup({ resend: () => new Response('{"name":"invalid_idempotent_request"}', { status: 409 }) });
  const out = await capture(() => s.run());
  assert.equal(out.result.res.status, 500);
  assert.ok(s.calls.every((c) => c.kind === 'notify'));
});

test('alt 4xx pe confirmare (422): se logheaza ca eroare, fara reincercare, raspunsul ramane 200', async () => {
  const s = setup({ resend: (c) => (c.kind === 'confirm' ? new Response('{"name":"validation_error"}', { status: 422 }) : new Response('{}', { status: 200 })) });
  const out = await capture(async () => {
    const r = await s.run();
    await r.settle();
    return r;
  });
  assert.equal(out.result.res.status, 200);
  assert.equal(s.calls.filter((c) => c.kind === 'confirm').length, 1);
  assert.ok(out.lines.some(([level, text]) => level === 'error' && text.includes('422')));
  assert.ok(!out.lines.some(([, text]) => text.includes(VISITOR)));
});

test('5xx pe confirmare: o reincercare (1 s, aceeasi cheie si acelasi corp), raspunsul ramane 200', async () => {
  const s = setup({ resend: (c) => (c.kind === 'confirm' ? new Response('{}', { status: 503 }) : new Response('{}', { status: 200 })) });
  const out = await capture(async () => {
    const r = await s.run();
    await r.settle();
    return r;
  });
  assert.equal(out.result.res.status, 200);
  assert.deepEqual(out.result.json, { ok: true });
  const confirms = s.calls.filter((c) => c.kind === 'confirm');
  assert.equal(confirms.length, 2);
  assert.equal(confirms[0].key, confirms[1].key);
  assert.equal(confirms[0].raw, confirms[1].raw);
  assert.deepEqual(s.sleeps, [1000]);
  assert.ok(!out.lines.some(([, text]) => text.includes(VISITOR)));
});

test('timeout / eroare de retea pe confirmare: 200, buget 2 incercari (8 s + 1 s + 8 s = 17 s < 30 s waitUntil), fara adresa in log', async () => {
  const s = setup({
    resend: (c) => {
      if (c.kind === 'confirm') throw Object.assign(new Error(`timeout pentru ${VISITOR}`), { name: 'TimeoutError' });
      return new Response('{}', { status: 200 });
    },
  });
  const out = await capture(async () => {
    const r = await s.run();
    await r.settle();
    return r;
  });
  assert.equal(out.result.res.status, 200);
  assert.equal(s.calls.filter((c) => c.kind === 'confirm').length, 2);
  assert.deepEqual(s.sleeps, [1000]);
  assert.ok(!out.lines.some(([, text]) => text.includes(VISITOR)), JSON.stringify(out.lines));
  const src = readFileSync(new URL('../server/lead.js', import.meta.url), 'utf8');
  assert.match(src, /FETCH_TIMEOUT_MS = 8000;/);
  assert.match(src, /RETRY_DELAY_MS = 1000;/);
});

test('promisiunea waitUntil nu cade niciodata (chiar daca derivarea cheii arunca)', async () => {
  const s = setup();
  const realDigest = crypto.subtle.digest;
  crypto.subtle.digest = async () => {
    throw new Error('digest jos');
  };
  try {
    const out = await capture(async () => {
      const r = await s.run();
      await r.settle();
      return r;
    });
    assert.equal(out.result.res.status, 200);
  } finally {
    crypto.subtle.digest = realDigest;
  }
  assert.deepEqual(s.calls.map((c) => c.kind), ['notify']);
});

test('continut: html si text spun acelasi lucru; link-urile din html sunt si in text', () => {
  for (const lang of ['ro', 'en']) {
    const { text, html } = buildConfirmEmail(lang);
    // etichetele se scot cu stripElements (fara regex), apoi fiecare eticheta ramasa devine linie noua
    const plain = decodeEntities(stripElements(html, ['title', 'style']).split('<').map((part, i) => (i === 0 ? part : part.slice(part.indexOf('>') + 1))).join('\n'));
    const blocks = plain.split('\n').map((l) => l.trim()).filter(Boolean);
    const textTokens = new Set(text.split(/\s+/));
    // fiecare paragraf paragraf din html (in afara de etichetele linkurilor) apare in text
    for (const line of text.split('\n').filter((l) => l.length > 30 && !l.includes('http'))) {
      assert.ok(blocks.some((b) => b.includes(line.trim()) || line.includes(b)), `${lang}: lipseste din html: ${line}`);
    }
    for (const [, href] of html.matchAll(/href="([^"]+)"/g)) {
      const decoded = decodeEntities(href);
      if (decoded.startsWith('tel:')) assert.ok(text.split('\n').some((l) => l.endsWith(`: ${CONFIRM_PHONE_LABEL}`)));
      else assert.ok(textTokens.has(decoded), `${lang}: ${decoded} lipseste din text (token exact)`);
    }
    assert.ok(html.includes('max-width:560px'));
    assert.ok(!/<(img|link|script|style|iframe)\b/i.test(html), 'fara imagini, fonturi, scripturi sau urmarire');
    assert.ok(!/src=|url\(/i.test(html));
  }
});

test('continut: valorile firmei din email = src/lib/firm.js (SEDIU, RC, CUI, denumire)', () => {
  const f = firmFileValues();
  assert.equal(CONFIRM_FIRM.denumire, f.FIRMA_DENUMIRE);
  assert.equal(CONFIRM_FIRM.sediu, f.FIRMA_SEDIU);
  assert.equal(CONFIRM_FIRM.sediuEn, FIRMA_SEDIU_EN);
  assert.equal(CONFIRM_FIRM.sediuEn, 'Str. Theodor Burada nr. 38A, et. 2, Constanța, Constanța County, Romania');
  assert.equal(CONFIRM_FIRM.sediu, 'Str. Theodor Burada nr. 38A, et. 2, Constanța, jud. Constanța, România');
  assert.equal(CONFIRM_FIRM.rc, f.FIRMA_RC);
  assert.equal(CONFIRM_FIRM.cui, f.FIRMA_CUI);
  for (const lang of ['ro', 'en']) {
    const { text, html } = buildConfirmEmail(lang);
    const seat = lang === 'en' ? FIRMA_SEDIU_EN : f.FIRMA_SEDIU;
    for (const v of [f.FIRMA_DENUMIRE, seat, f.FIRMA_RC, f.FIRMA_CUI]) {
      assert.ok(text.includes(v), `${lang} text: ${v}`);
      assert.ok(html.includes(v.replace(/&/g, '&amp;')), `${lang} html: ${v}`);
    }
    // EN: nicio urma de forma RO a sediului; RO ramane exact.
    if (lang === 'en') {
      for (const out of [text, html]) assert.ok(!out.includes('România') && !out.includes('jud.'), 'EN fara România / jud.');
      assert.ok(text.includes(`Registered office: ${FIRMA_SEDIU_EN}`));
    } else {
      assert.ok(text.includes(`Sediu: ${f.FIRMA_SEDIU}`));
    }
  }
});

test('continut: linkurile (WhatsApp, site, politica, telefon) = cele din site; mesajul WhatsApp = i18n', () => {
  for (const [lang, dict, site, policy] of [
    ['ro', RO, 'https://ai17hub.ro/', 'https://ai17hub.ro/legal/confidentialitate/'],
    ['en', EN, 'https://ai17hub.ro/en/', 'https://ai17hub.ro/en/legal/privacy/'],
  ]) {
    const { text, html } = buildConfirmEmail(lang);
    const wa = `https://wa.me/40746123553?text=${encodeURIComponent(dict['whatsapp.message'])}`;
    const hrefs = [...html.matchAll(/href="([^"]+)"/g)].map(([, h]) => decodeEntities(h));
    assert.deepEqual(hrefs, ['tel:+40746123553', wa, site, policy]);
    const lines = new Set(text.split('\n'));
    const labels = lang === 'ro' ? { site: 'Site', policy: 'Politica de confidențialitate' } : { site: 'Website', policy: 'Privacy policy' };
    for (const line of [`WhatsApp: ${wa}`, `${labels.site}: ${site}`, `${labels.policy}: ${policy}`]) assert.ok(lines.has(line), line);
    assert.ok(text.includes('+40 746 123 553'));
    assert.ok(text.includes('48'));
  }
});

test('continut: texte cerute (RO/EN), fara marketing; limba necunoscuta => RO', () => {
  const ro = buildConfirmEmail('ro');
  assert.ok(ro.text.includes('Dacă nu tu ai completat formularul, ignoră acest mesaj sau scrie-ne la office@ai17hub.ro și îți ștergem adresa din evidențele noastre.'));
  assert.ok(ro.text.includes('Echipa AI17 HUB'));
  assert.ok(ro.text.includes('Îți răspundem în cel mult 48 de ore, de la office@ai17hub.ro.'));
  const en = buildConfirmEmail('en');
  assert.ok(en.text.includes('If you did not fill in the form, please ignore this message or write to us at office@ai17hub.ro and we will delete your address from our records.'));
  for (const { html } of [ro, en]) {
    assert.ok(html.includes('<meta name="color-scheme" content="light"><meta name="supported-color-schemes" content="light">'));
    assert.ok(html.includes('>AI17 HUB</p>') && html.includes('height:3px') && html.includes('background:#00E676'));
    assert.equal(html.split('display:inline-block;padding:4px 0;').length - 1, 3, 'trei linkuri in lista cu tinta mai mare');
  }
  assert.ok(en.text.includes('The AI17 HUB team'));
  const enReply = 'We will reply within 48 hours from office@ai17hub.ro.';
  assert.ok(en.text.includes(enReply) && en.html.includes(enReply), 'EN: acelasi text in text si html');
  assert.deepEqual(buildConfirmEmail('xx'), ro);
  assert.deepEqual(confirmEmail(), ro);
});

test('continut: contrast WCAG AA pentru text si linkuri pe fundalul deschis', () => {
  const lum = (hex) => {
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const ratio = (a, b) => {
    const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
    return (hi + 0.05) / (lo + 0.05);
  };
  for (const fg of [CONFIRM_COLORS.INK, CONFIRM_COLORS.MUTED, CONFIRM_COLORS.LINK]) {
    for (const bg of [CONFIRM_COLORS.CARD_BG, CONFIRM_COLORS.PAGE_BG]) assert.ok(ratio(fg, bg) >= 4.5, `${fg} pe ${bg}: ${ratio(fg, bg).toFixed(2)}`);
  }
});

test('cu D1: confirmarea foloseste acelasi continut RO/EN, cheia pe id-ul lead-ului, nu pe email', async () => {
  const s = setup({ env: { LEADS_DB: newDb() } });
  await (await s.run(req(body({ lang: 'en' })))).settle();
  const confirm = s.calls.find((c) => c.kind === 'confirm');
  assert.ok(confirm);
  assert.equal(confirm.key, 'lead-confirm-id-1');
  const { headers, ...expected } = buildConfirmEmail('en');
  assert.equal(confirm.body.subject, expected.subject);
  assert.equal(confirm.body.text, expected.text);
  assert.equal(confirm.body.html, expected.html);
  assert.deepEqual(confirm.body.headers, headers);
});
