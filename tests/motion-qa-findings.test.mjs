// Contracte descoperite la verificarea independentă a „Motion v1” (PR #49): formulare fără animații, titluri cu <br>
// ascuns fără split, anularea transformărilor la tipărire, `once: true` pe toate aparițiile. Măsurătorile în browser
// real (înălțimi la 5 lățimi, CLS) sunt în tests/motion-browser.mjs; aici doar contractele din sursă.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const read = (rel) => readFileSync(fileURLToPath(new URL(`../${rel}`, import.meta.url)), 'utf8');

test('formularele (CaptureForm) nu au niciun atribut de apariție pe câmpuri sau butoane', () => {
  const src = read('src/components/CaptureForm.astro');
  const form = src.slice(src.indexOf('<form'), src.indexOf('</form>'));
  assert.ok(form.length > 100, 'nu am găsit blocul <form>');
  assert.doesNotMatch(form, /data-reveal|reveal-(s|m|t|j|item)\b|class:list=\{\[[^\]]*reveal/);
});

test('revealTitle: un titlu cu <br> ascuns prin CSS trece pe apariția simplă, înainte de SplitText.create', () => {
  const src = read('src/lib/motion-system.ts');
  const start = src.indexOf('function revealTitle(');
  const body = src.slice(start, src.indexOf('\n}\n', start));
  const guard = body.indexOf('hasHiddenBreak(title)');
  assert.ok(guard > 0, 'revealTitle nu verifică <br>-urile ascunse');
  assert.ok(body.indexOf('revealPlainTitle(') > guard, 'revealTitle nu apelează apariția simplă');
  assert.ok(guard < body.indexOf('SplitText.create('), 'verificarea trebuie să vină înaintea split-ului');
  assert.match(src, /querySelectorAll\('br'\)[\s\S]{0,120}getComputedStyle\(br\)\.display === 'none'/);
});

test('la tipărire transformul și clip-path-ul inline ale imaginilor (E3, E6) și ale titlurilor sunt anulate', () => {
  const css = read('src/styles/global.css');
  const print = css.slice(css.lastIndexOf('@media print'));
  assert.match(print, /\[data-reveal-media\]\s+img/);
  assert.match(print, /\[data-parallax\]\s+img/);
  assert.match(print, /transform:\s*none\s*!important/);
  assert.match(print, /clip-path:\s*none\s*!important/);
  assert.match(print, /\[data-reveal-lines\]\s*\{[^}]*opacity:\s*1\s*!important/);
});

test('toate ScrollTrigger-ele de apariție au once: true (apariția se întâmplă o singură dată)', () => {
  const src = read('src/lib/motion-system.ts');
  // Intrări fixe, scrise de mână: începutul fiecărui apel și cât de departe trebuie să apară `once: true`.
  const sites = [
    ['ScrollTrigger.create({ trigger: el, start: REVEAL.start,', 80], // singles
    ['ScrollTrigger.batch(items, {', 80], // grupuri
    ['trigger: frame,\n      start: MOTION.media.start,', 80], // imagini E3
    ['trigger: line.parentElement ?? line,', 120], // hairline
    ['ScrollTrigger.create({ trigger: title, start: MOTION.lines.start,', 80], // titlu cu split
    ['trigger: title,\n    start: MOTION.lines.start,', 80], // titlu simplu
  ];
  for (const [marker, span] of sites) {
    const at = src.indexOf(marker);
    assert.ok(at >= 0, `nu găsesc apelul: ${marker}`);
    assert.ok(src.slice(at, at + marker.length + span).includes('once: true'), `lipsește once: true la: ${marker}`);
  }
});
