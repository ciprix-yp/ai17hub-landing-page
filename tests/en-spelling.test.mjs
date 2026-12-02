import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildConfirmEmail } from '../server/confirm-email.js';
import { DATA_PUBLICARII_EN } from '../src/lib/firm.js';

// Conventia EN: engleza internationala, ortografie americana. Textele RO nu se ating.
const read = (rel) => readFileSync(new URL(rel, import.meta.url), 'utf8');
const SOURCES = {
  'src/i18n/en.json': read('../src/i18n/en.json'),
  'src/i18n/legal.en.js': read('../src/i18n/legal.en.js'),
  'public/llms.txt': read('../public/llms.txt'),
  'confirm-email EN (text)': buildConfirmEmail('en').text,
  'confirm-email EN (html)': buildConfirmEmail('en').html,
};

// Forme britanice uzuale. Verbele/substantivele în -ise/-isation au sufixe explicite (e/ed/es/ing/ation(s)/er(s)), ca să nu prindă
// „realistic”, „organism”, „finalist”, „de minimis”. `grey` e verificat și el: în sursele scanate aici (texte EN) nu are ce căuta
// (tokenul Tailwind/clasa CSS `grey` stă în alte fișiere, nescanate). „license” (US) nu e alarmă; doar „licence”.
const IS_STEMS = 'recognis|organis|realis|optimis|minimis|utilis|authoris|personalis|customis|specialis|summaris|prioritis|standardis|anonymis|pseudonymis|categoris|finalis|initialis|digitis|apologis';
const BRITISH = new RegExp(
  [
    `\\b(?:${IS_STEMS})(?:e|ed|es|ing|ation|ations|er|ers)\\b`,
    '\\b(?:colour|behaviour|favour|neighbour|honour|labour)\\w*',
    '\\b(?:centre|metre|theatre|litre)s?\\b',
    '\\bfulfil\\b',
    '\\blicence\\b',
    '\\bwhilst\\b',
    '\\benquir(?:y|ies)\\b',
    '\\bcatalogues?\\b',
    '\\bprogrammes?\\b',
    '\\bjudgement\\b',
    '\\bcheques?\\b',
    '\\bgrey\\b',
    '\\b(?:travell|cancell|modell|labell)(?:ed|ing|er)\\b',
    '\\bamongst\\b',
    '\\bageing\\b',
    '\\bdefence\\b',
    '\\boffence\\b',
    '\\bsceptic\\w*',
    '\\banalyse[sd]?\\b',
  ].join('|'),
  'gi',
);

test('EN: regex-ul prinde formele britanice, dar nu „license”, „realistic”, „organism”, „finalist”, „de minimis”', () => {
  for (const bad of ['recognised', 'organisation', 'Optimising', 'licence', 'grey', 'centre', 'colour', 'cancelled', 'enquiries', 'analysed']) {
    assert.ok(new RegExp(BRITISH.source, 'i').test(bad), bad);
  }
  for (const ok of ['recognized', 'license', 'realistic', 'organism', 'finalist', 'de minimis', 'specialists', 'organization', 'center', 'gray']) {
    assert.ok(!new RegExp(BRITISH.source, 'i').test(ok), ok);
  }
});

test('EN: fara ortografie britanica in en.json, legal.en.js, llms.txt si emailul EN', () => {
  for (const [name, text] of Object.entries(SOURCES)) {
    assert.deepEqual(text.match(BRITISH) ?? [], [], name);
  }
});

test('EN: „recognized” (fost „recognised”) in politica de confidentialitate; data politicii neschimbata', () => {
  assert.ok(SOURCES['src/i18n/legal.en.js'].includes('EU-US Data Privacy Framework, recognized by an adequacy decision'));
  assert.equal(DATA_PUBLICARII_EN, '2 December 2026');
});
