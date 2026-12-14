import test from 'node:test';
import assert from 'node:assert/strict';
import { PLACEHOLDER_RO, PLACEHOLDER_EN, PLACEHOLDERS, placeholderProblems } from '../src/lib/placeholders.js';
import { ROUTES, ROUTE_KEYS, ROUTE_LANGS } from '../src/i18n/routes.ts';

test('marcajele: exact [de completat] și [to be completed], într-un singur loc', () => {
  assert.equal(PLACEHOLDER_RO, '[de completat]');
  assert.equal(PLACEHOLDER_EN, '[to be completed]');
  assert.deepEqual([...PLACEHOLDERS], [PLACEHOLDER_RO, PLACEHOLDER_EN]);
});

test('placeholderProblems: găsește marcajele, indiferent de majuscule; text curat => listă goală', () => {
  assert.deepEqual(placeholderProblems('Preț: [de completat]'), [PLACEHOLDER_RO]);
  assert.deepEqual(placeholderProblems('Price: [To Be Completed]'), [PLACEHOLDER_EN]);
  assert.deepEqual(placeholderProblems('[de completat] și [to be completed]'), [PLACEHOLDER_RO, PLACEHOLDER_EN]);
  assert.deepEqual(placeholderProblems('Text final, fără marcaje. [alt marcaj]'), []);
  assert.deepEqual(placeholderProblems(''), []);
});

/**
 * Problemele unei hărți de conținut pe rute: orice rută `live` cu text-marcaj de completat. Funcția de legare de
 * conținutul real vine odată cu paginile (conținutul vine din colecții); aici regula e verificată pe o hartă sintetică.
 * @param {Record<string, { status: string }>} statusByTag  eticheta „cheie:limbă” -> stare
 * @param {Record<string, string>} contentByTag  eticheta -> text
 */
function liveContentProblems(statusByTag, contentByTag) {
  return Object.entries(contentByTag)
    .filter(([tag]) => statusByTag[tag]?.status === 'live')
    .flatMap(([tag, text]) => placeholderProblems(text).map((marker) => `${tag}: ${marker}`));
}

test('regula: o rută live cu placeholder pică; preview/planned cu placeholder nu pică (încă în lucru)', () => {
  const status = { 'a:ro': { status: 'live' }, 'a:en': { status: 'live' }, 'b:ro': { status: 'preview' }, 'c:ro': { status: 'planned' } };
  assert.deepEqual(
    liveContentProblems(status, { 'a:ro': 'Text final.', 'a:en': 'Price: [to be completed]', 'b:ro': '[de completat]', 'c:ro': '[de completat]' }),
    ['a:en: [to be completed]'],
  );
  assert.deepEqual(liveContentProblems(status, { 'a:ro': 'Text final.', 'a:en': 'Final text.', 'b:ro': '[de completat]' }), []);
});

test('regula pe harta reală de rute: etichetele live sunt cele din ROUTES', () => {
  const real = {};
  for (const key of ROUTE_KEYS) for (const lang of ROUTE_LANGS) real[`${key}:${lang}`] = { status: ROUTES[key][lang].status };
  const content = Object.fromEntries(Object.keys(real).map((tag) => [tag, real[tag].status === 'live' ? 'text final' : '[de completat]']));
  assert.deepEqual(liveContentProblems(real, content), []);
  assert.deepEqual(liveContentProblems(real, { ...content, 'home:ro': '[de completat]' }), ['home:ro: [de completat]']);
});
