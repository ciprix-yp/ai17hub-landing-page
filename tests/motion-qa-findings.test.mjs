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

test('revealTitle: titlul se împachetează (copiii mutați, nu clonați), fără split pe rânduri, deci <br> ascuns nu schimbă înălțimea', () => {
  const src = read('src/lib/motion-system.ts');
  assert.doesNotMatch(src, /SplitText|hasHiddenBreak|revealPlainTitle/);
  assert.match(src, /inner\.append\(\.\.\.Array\.from\(title\.childNodes\)\)/);
  assert.match(src, /mask\.replaceWith\(\.\.\.Array\.from\(inner\.childNodes\)\)/);
});

test('revealTitle: gardă de idempotență (nu pune mască în mască) și focus păstrat la înveliș și la desfacere', () => {
  const src = read('src/lib/motion-system.ts');
  const body = src.slice(src.indexOf('function revealTitle('));
  // garda e prima instrucțiune: înaintea oricărei atingeri a DOM-ului
  const guard = body.indexOf("title.classList.contains('is-title-masked')");
  assert.ok(guard > -1 && guard < body.indexOf('createElement'), 'garda de idempotență lipsește sau vine prea târziu');
  assert.match(body, /:scope > \.reveal-title-mask/);
  // ambele mutări de noduri trec prin keepFocus, care restaurează fără scroll
  assert.match(body, /keepFocus\(title, \(\) => \{\s*inner\.append/);
  assert.match(body, /keepFocus\(title, \(\) => mask\.replaceWith\(/);
  assert.match(src, /function keepFocus\(/);
  assert.match(src, /focused\.focus\(\{ preventScroll: true \}\)/);
});

test('rezerva de font pentru Barlow acoperă și Linux (Liberation Sans) și Android (Roboto); toate stivele de font o includ (CLS la schimbul de font)', () => {
  const css = readFileSync(fileURLToPath(new URL('../src/styles/global.css', import.meta.url)), 'utf8');
  // Arial (Mac, Windows, iOS): exact ca în baza 8d49faa, fără Liberation în aceeași familie
  assert.match(css, /font-family: "Barlow Fallback";\s*font-weight: 400;\s*src: local\("Arial"\);\s*size-adjust: 97\.9%;/);
  assert.match(css, /font-family: "Barlow Fallback";\s*font-weight: 600;\s*src: local\("Arial Bold"\), local\("Arial-BoldMT"\);\s*size-adjust: 91\.9%;/);
  assert.match(css, /font-family: "Barlow Fallback";\s*font-weight: 700;\s*src: local\("Arial Bold"\), local\("Arial-BoldMT"\);\s*size-adjust: 92\.7%;/);
  // Linux și Android: familii separate, cu valorile lor
  assert.match(css, /font-family: "Barlow Fallback Liberation";\s*font-weight: 400;\s*src: local\("Liberation Sans"\)[^;]*;\s*size-adjust: 96\.5%;/);
  assert.match(css, /font-family: "Barlow Fallback Liberation";\s*font-weight: 700;\s*src: local\("Liberation Sans Bold"\)/);
  assert.match(css, /font-family: "Barlow Fallback Roboto";\s*font-weight: 400;\s*src: local\("Roboto"\)/);
  const stacks = css.match(/"Barlow", "Barlow Fallback"[^;]*;/g) ?? [];
  assert.ok(stacks.length >= 5, `stive de font găsite: ${stacks.length}`);
  for (const s of stacks) assert.match(s, /"Barlow Fallback", "Barlow Fallback Liberation", "Barlow Fallback Roboto", Arial, sans-serif/, s);
});

test('masca titlului: fallback hidden înaintea lui clip (Safari < 16), apoi taie doar pe verticală', () => {
  const css = readFileSync(fileURLToPath(new URL('../src/styles/global.css', import.meta.url)), 'utf8');
  const rule = css.match(/\.reveal-title-mask \{([^}]*)\}/)?.[1] ?? '';
  const order = ['overflow: hidden;', 'overflow: clip;', 'overflow-x: visible;', 'overflow-y: clip;'].map((d) => rule.indexOf(d));
  assert.ok(order.every((i) => i > -1), `declarații lipsă în regula măștii: ${order}`);
  assert.deepEqual(order, [...order].sort((a, b) => a - b), 'ordinea declarațiilor overflow s-a schimbat');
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
    ['ScrollTrigger.create({ trigger: title, start: MOTION.lines.start,', 80], // titlu
  ];
  for (const [marker, span] of sites) {
    const at = src.indexOf(marker);
    assert.ok(at >= 0, `nu găsesc apelul: ${marker}`);
    assert.ok(src.slice(at, at + marker.length + span).includes('once: true'), `lipsește once: true la: ${marker}`);
  }
});
