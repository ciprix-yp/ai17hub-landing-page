import test from 'node:test';
import assert from 'node:assert/strict';
import { parseLegalText } from '../src/lib/legal-text.js';
import { PRIVACY_EN, COOKIES_EN, LEGAL_EN_UI } from '../src/i18n/legal.en.js';

test('legal-text: text, câmp al firmei și link în același șir', () => {
  assert.deepEqual(parseLegalText('a {FIRMA_CUI} b [x](https://example.com/p) c [m](mailto:a@b.ro)'), [
    { type: 'text', text: 'a ' },
    { type: 'firm', name: 'FIRMA_CUI' },
    { type: 'text', text: ' b ' },
    { type: 'link', text: 'x', href: 'https://example.com/p', external: true },
    { type: 'text', text: ' c ' },
    { type: 'link', text: 'm', href: 'mailto:a@b.ro', external: false },
  ]);
});

test('legal-text: câmp necunoscut, href periculos sau neverificat aruncă eroare; `<` rămâne text', () => {
  assert.throws(() => parseLegalText('{NU_EXISTA}'), /câmp necunoscut/);
  for (const href of ['javascript:alert(1)', 'http://example.com', '/relativ', 'data:text/html,x']) {
    assert.throws(() => parseLegalText(`[x](${href})`), /href nepermis/, href);
  }
  assert.deepEqual(parseLegalText('<script>x</script>'), [{ type: 'text', text: '<script>x</script>' }]);
});

test('legal.en.js: toate șirurile se parsează, linkurile externe sunt https, fără acolade sau paranteze pătrate rămase', () => {
  const strings = [];
  for (const doc of [PRIVACY_EN, COOKIES_EN]) {
    for (const section of doc.sections) {
      strings.push(section.heading);
      for (const block of section.blocks) strings.push(...(Array.isArray(block) ? block : [block]));
    }
  }
  assert.equal(PRIVACY_EN.sections.length, 11);
  assert.equal(COOKIES_EN.sections.length, 7);
  for (const s of strings) {
    for (const seg of parseLegalText(s)) {
      if (seg.type === 'text') assert.ok(!/[{}[\]]/.test(seg.text), `rest de marcaj în „${s.slice(0, 50)}”`);
      if (seg.type === 'link') assert.ok(!seg.external || seg.href.startsWith('https://'));
    }
  }
  assert.ok(LEGAL_EN_UI.back.includes('Back'));
});
