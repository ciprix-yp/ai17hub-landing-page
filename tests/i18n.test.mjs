import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { t, segments, tSegments, alternateUrl, EN_ENABLED } from '../src/lib/i18n.ts';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const read = (p) => readFileSync(join(ROOT, p), 'utf8');
const RO = JSON.parse(read('src/i18n/ro.json'));
const EN = JSON.parse(read('src/i18n/en.json'));

function walk(dir, out = []) {
  for (const name of readdirSync(join(ROOT, dir))) {
    const rel = join(dir, name);
    if (statSync(join(ROOT, rel)).isDirectory()) walk(rel, out);
    else if (/\.(astro|ts)$/.test(name)) out.push(rel);
  }
  return out;
}
const SOURCES = walk('src').filter((f) => f !== 'src/lib/i18n.ts');

// Chei folosite în cod: t(lang, 'cheie'), tf(lang, 'cheie', {…}), k="cheie" (RichText), differs('cheie') (StatsBar).
const KEY_PATTERNS = [/\bt\(\s*(?:lang|'ro'|'en')\s*,\s*'([^']+)'\s*\)/g, /\btf\(\s*lang\s*,\s*'([^']+)'/g, /\bk="([^"]+)"/g, /\bdiffers\('([^']+)'\)/g];
function usedKeys() {
  const used = new Map();
  for (const f of SOURCES) {
    const src = read(f);
    for (const re of KEY_PATTERNS) for (const m of src.matchAll(re)) used.set(m[1], [...(used.get(m[1]) ?? []), f]);
  }
  return used;
}

test('i18n: toate cheile folosite în cod există în ro.json (și în en.json)', () => {
  const used = usedKeys();
  assert.ok(used.size > 50, `prea puține chei găsite (${used.size})`);
  for (const [key, files] of used) {
    assert.ok(key in RO, `„${key}” (${files[0]}) lipsește din ro.json`);
    assert.ok(key in EN, `„${key}” (${files[0]}) lipsește din en.json`);
  }
});

test('i18n: nicio cheie din ro.json nu e nefolosită', () => {
  const used = usedKeys();
  const unused = Object.keys(RO).filter((k) => !used.has(k));
  assert.deepEqual(unused, [], `chei nefolosite: ${unused.join(', ')}`);
});

// Fraze-sentinelă: textul românesc de la care s-a plecat; nu mai au ce căuta în componentele extrase.
const SENTINELS = {
  'src/layouts/BaseLayout.astro': ['Sari la conținut', 'Prima infrastructură mixtă', 'Fațada clădirii', 'ro_RO', 'Un hub pentru Constanța de mâine'],
  'src/components/NavBar.astro': ['Navigare principală', 'Aplică', 'Acasă', 'Selectează limba'],
  'src/components/HeroSlideshow.astro': ['SMART URBAN', 'Un hub pentru', 'Un ecosistem', 'Vreau să fiu', 'Descoperă proiectul', 'Prima infrastructură'],
  'src/components/StatsBar.astro': ['Anul clădirii', 'Investiție', 'Profesioniști', 'Suprafață totală', 'Niveluri funcționale', 'Cifre cheie'],
  'src/components/WhatIsAI17.astro': ['PROIECTUL', 'Nu e un coworking', 'Nu vindem metri', 'A city is not made'],
  'src/components/SectionDivider.astro': ['Fațada clădirii', 'Smart Urban Regeneration'],
  'src/components/FourVerticals.astro': ['Mai mulți specialiști', 'INCUBAT', 'Spațiul tău', 'Hai să vorbim', 'primul pas', 'PENTRU CINE'],
  'src/components/WhatsAppButton.astro': ['Bună!', 'Contactează-ne', 'WhatsApp —'],
  'src/components/MotionToggle.astro': ['Pauză animații'],
  'src/components/Footer.astro': ['Proiectul 1906', 'Politica de', 'Termeni și', 'Social media', 'Sediu:', 'Registrul Comerțului', 'Capital social', 'Toate drepturile', 'Secțiuni site', 'Telefon AI17'],
  'src/components/Spaces.astro': ['SPAȚIILE', 'Trei niveluri', 'Nivelurile clădirii', 'Programează un tur', 'Săli de ședință', 'Bistro', 'Grinzi de lemn', 'AI17 HUB —'],
  'src/components/Timeline1906.astro': ['POVESTEA CLĂDIRII', 'Din 1906, până', 'Construcție inițială', 'Preluare SAS', 'Reabilitare termică', 'Welcome Day', 'Clădirile vechi', 'Stebingăr'],
  'src/components/JournalSection.astro': ['JURNALUL DE PROIECT', 'Șantierul în timp real', 'Urmărește transformarea', 'Jurnal șantier', 'Mai multe actualizări', 'Instagram →', 'LinkedIn →'],
  'src/components/MassStudio.astro': ['CINE CONSTRUIEȘTE', 'Proiect SAS Group', 'Experiență națională', 'AI17 Hub este', 'Urmărește jurnalul', 'Proiect MASSTUDIO'],
  'src/components/CaptureForm.astro': [
    'FII PRINTRE PRIMII', 'Aplicațiile pentru', 'Lasă-ne datele', 'Scrie-ne', 'Formular de contact', 'Prenume și Nume', 'Ion Popescu', 'Email profesional',
    'ion@firmata.ro', 'Mă interesează', 'Incubare —', 'Parteneriat B2B', 'Digital Lab —', 'Sunt curios', 'Companie / Firmă', '>(opțional)<', 'Numele firmei',
    'Sunt de acord', 'Cum folosim', 'Politica de confidențialitate', 'Trimite —', 'Mulțumim', 'Am primit datele', 'Între timp',
  ],
  'src/components/CaptureFormScript.astro': [
    "'Trimite —", "'Trimitere…'", "'Verificare anti-spam", 'nu s-a putut încărca', 'A apărut o eroare', 'Am primit deja', 'TEST: nimic', 'Te rugăm să', "'Este necesar acordul",
  ],
  'src/pages/404.astro': ['Pagina nu există', 'Adresa e greșită', 'Înapoi la pagina'],
  'src/pages/index.astro': ['Avram Iancu 17', 'Prima infrastructură'],
  'src/components/HomePage.astro': ['Avram Iancu 17', 'Prima infrastructură'],
};

test('i18n: niciun text românesc hardcodat în componentele extrase', () => {
  for (const [file, phrases] of Object.entries(SENTINELS)) {
    const src = read(file);
    for (const p of phrases) assert.ok(!src.includes(p), `${file} conține încă „${p}”`);
  }
});

// {n}: număr (alt foto); {firm}: denumirea firmei (bifa); {mail}/{tel}/{wa}: linkurile construite în scriptul formularului.
const PARAMS = ['n', 'firm', 'mail', 'tel', 'wa'];

test('i18n: marcajele {link}/{strong} sunt echilibrate în fiecare valoare (RO și EN), iar parametrii sunt cei cunoscuți', () => {
  for (const [lang, dict] of [['ro', RO], ['en', EN]]) {
    for (const [key, value] of Object.entries(dict)) {
      assert.equal(typeof value, 'string', `${lang}:${key} nu e șir`);
      for (const tag of ['link', 'strong']) {
        const open = (value.match(new RegExp(`\\{${tag}\\}`, 'g')) ?? []).length;
        const close = (value.match(new RegExp(`\\{/${tag}\\}`, 'g')) ?? []).length;
        assert.equal(open, close, `${lang}:${key}: {${tag}} dezechilibrat`);
        assert.ok(!new RegExp(`\\{/${tag}\\}[\\s\\S]*?\\{${tag}\\}[\\s\\S]*?\\{/${tag}\\}`).test(value) || open > 1, `${lang}:${key}`);
      }
      const params = [...value.matchAll(/\{(?!\/?(?:link|strong)\})([^}]*)\}/g)].map((m) => m[1]);
      for (const p of params) assert.ok(PARAMS.includes(p), `${lang}:${key}: parametru necunoscut {${p}}`);
      assert.doesNotThrow(() => segments(value, { n: 1, firm: 'x', mail: 'x', tel: 'x', wa: 'x' }), `${lang}:${key}`);
    }
  }
});

test('i18n: ro.json și en.json au aceleași chei (valorile EN pot fi goale în pasul 1)', () => {
  assert.deepEqual(Object.keys(EN).sort(), Object.keys(RO).sort());
  if (EN_ENABLED) {
    // Cu EN activat: orice valoare EN goală e greșeală, cu excepția șirurilor goale intenționate din RO.
    const empty = Object.keys(EN).filter((k) => EN[k] === '' && RO[k] !== '');
    assert.deepEqual(empty, [], `valori EN goale: ${empty.join(', ')}`);
  }
});

test('i18n: regulile de text românesc (diacritice cu virgulă, fără „...”, NBSP între număr și monedă)', () => {
  for (const [key, value] of Object.entries(RO)) {
    assert.ok(!/[şţŞŢ]/.test(value), `${key}: diacritice cu sedilă`);
    assert.ok(!value.includes('...'), `${key}: „...” în loc de „…”`);
    assert.ok(!/\d €/.test(value), `${key}: spațiu obișnuit între număr și €`);
  }
  assert.equal(RO['verticals.incubAccent'], 'De la 200 €/lună');
});

test('i18n: t() și helperii de marcaje', () => {
  assert.equal(t('ro', 'nav.cta'), 'Aplică →');
  assert.throws(() => t('ro', 'nu.exista'), /lipsește din ro\.json/);
  // En neactivat: valoarea goală cade pe RO; un șir RO gol rămâne gol.
  assert.equal(EN_ENABLED, false);
  assert.equal(t('en', 'nav.cta'), 'Aplică →');
  assert.equal(t('en', 'stats.investmentPrefix'), '');
  assert.deepEqual(segments('a {link}b{/link} c {strong}d{/strong} {n}\ne', { n: 3 }), [
    { type: 'text', text: 'a ' },
    { type: 'link', text: 'b' },
    { type: 'text', text: ' c ' },
    { type: 'strong', text: 'd' },
    { type: 'text', text: ' 3' },
    { type: 'br', text: '' },
    { type: 'text', text: 'e' },
  ]);
  assert.deepEqual(tSegments('ro', 'project.title'), [
    { type: 'text', text: 'Nu e un coworking.' },
    { type: 'br', text: '' },
    { type: 'text', text: 'E un ecosistem.' },
  ]);
  assert.throws(() => segments('x {n}'), /parametrul/);
  assert.throws(() => segments('x {link}y'), /dezechilibrat/);
  assert.equal(alternateUrl('ro', '/'), '/en/');
  assert.equal(alternateUrl('en', '/en/'), '/');
  assert.equal(alternateUrl('ro', '/legal/termeni'), null);
});
