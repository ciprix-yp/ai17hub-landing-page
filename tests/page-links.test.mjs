import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { ROUTES } from '../src/i18n/routes.ts';
import { resolveLink, splitGaps, isGap, formatAmount, formatTaken } from '../src/lib/page-links.ts';

const L = (route, extra = {}) => ({ label: 'Eticheta', route, ...extra });

test('resolveLink: ruta construită în build (preview cu drafts) primește adresa limbii', () => {
  assert.deepEqual(resolveLink(L('spaces'), 'ro', true), { href: '/spatii/', label: 'Eticheta' });
  assert.deepEqual(resolveLink(L('spaces'), 'en', true), { href: '/en/spaces/', label: 'Eticheta' });
  assert.deepEqual(resolveLink(L('events'), 'en', false), { href: '/en/events/', label: 'Eticheta' });
});

test('resolveLink: ruta preview fără drafts și rutele planned se ascund', () => {
  assert.equal(resolveLink(L('spaces'), 'ro', false), undefined);
  for (const route of ['venue', 'lab', 'partners']) {
    assert.equal(resolveLink(L(route), 'ro', true), undefined, route);
    assert.equal(resolveLink(L(route), 'en', true), undefined, route);
  }
});

test('resolveLink: contact (planned) cade pe pagina principală, la formularul existent', () => {
  assert.equal(resolveLink(L('contact'), 'ro', true)?.href, '/#aplica');
  assert.equal(resolveLink(L('contact'), 'en', true)?.href, '/en/#aplica');
  assert.equal(resolveLink(L('contact', { query: 'subiect=vizita' }), 'ro', true)?.href, '/?subiect=vizita#aplica');
});

test('resolveLink: ancora și parametrul se adaugă', () => {
  assert.equal(resolveLink(L('home', { hash: 'aplica' }), 'ro', false)?.href, '/#aplica');
  assert.equal(resolveLink(L('incubation', { hash: 'aplica' }), 'en', true)?.href, '/en/incubation/#aplica');
  assert.equal(resolveLink(L('incubation', { hash: 'aplica' }), 'ro', false), undefined);
});

test('splitGaps / isGap: marcajele RO și EN se despart de restul textului', () => {
  assert.deepEqual(splitGaps('Condiții: [de completat].'), [
    { text: 'Condiții: ', gap: false },
    { text: '[de completat]', gap: true },
    { text: '.', gap: false },
  ]);
  assert.deepEqual(splitGaps('[to be completed]'), [{ text: '[to be completed]', gap: true }]);
  assert.deepEqual(splitGaps('fără'), [{ text: 'fără', gap: false }]);
  assert.ok(isGap(' [de completat] ') && !isGap('altceva'));
});

test('Incubare nu poate deveni `live` fără formularul de incubare (pasul 3)', () => {
  const live = ['ro', 'en'].filter((lang) => ROUTES.incubation[lang].status === 'live');
  if (live.length === 0) return;
  const form = fileURLToPath(new URL('../src/components/IncubationForm.astro', import.meta.url));
  assert.ok(
    existsSync(form),
    `Ruta „incubation” e live (${live.join(', ')}), dar src/components/IncubationForm.astro nu există: pagina Incubare trimite la formularul de pe pagina principală, doar pentru preview. Adaugă formularul cu PDF-uri (pasul 3) înainte de lansare.`,
  );
});

test('formatAmount / formatTaken: după limbă', () => {
  assert.equal(formatAmount('ro', 200), '200');
  assert.equal(formatAmount('en', 950, 1600), '950–1,600');
  assert.equal(formatTaken('ro', '2026-05'), 'mai 2026');
  assert.equal(formatTaken('en', '2026-05'), 'May 2026');
});
