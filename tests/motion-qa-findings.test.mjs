// Contracte descoperite la verificarea independentă a „Motion v1” (PR #49). Cele marcate `todo` descriu defecte
// confirmate în browser real (Chromium și WebKit); nu pică suita (node:test le raportează ca „todo”) și devin
// obligatorii când se scoate `todo`, după remediere. Cel fără `todo` păzește criteriul „fără animații pe formulare”.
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

test(
  'titlu cu data-reveal-lines fără <br> ascuns pe mobil: SplitText îl face salt de rând forțat (+34 px sub 768 px, CLS la revert)',
  { todo: 'defect: #form-title (Acasă/EN) are RichText cu brClass="hidden md:block" în h2 cu data-reveal-lines' },
  () => {
    const src = read('src/components/CaptureForm.astro');
    const start = src.indexOf('id="form-title"');
    const h2 = src.slice(start, src.indexOf('</h2>', start));
    assert.ok(h2.includes('data-reveal-lines'), 'titlul nu mai e data-reveal-lines');
    assert.doesNotMatch(h2, /brClass=/, 'un h2 cu data-reveal-lines nu are voie să conțină <br> condiționat (display:none sub md)');
  },
);

test(
  'la tipărire scale-ul inline al imaginilor (E3 pe cele în așteptare, E6 pe hero) este anulat',
  { todo: 'defect: gsap.set lasă transform inline pe img; în @media print rămâne scale 1,14 / 1,1 (imagine tăiată)' },
  () => {
    const css = read('src/styles/global.css');
    const print = css.slice(css.lastIndexOf('@media print'));
    assert.match(print, /\[data-reveal-media\]\s+img|\[data-parallax\]\s+img/);
    assert.match(print, /transform:\s*none\s*!important/);
  },
);
