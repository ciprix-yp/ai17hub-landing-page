import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildConfirmEmail } from '../server/confirm-email.js';
import { LEGAL_EN_UI } from '../src/i18n/legal.en.js';

// Conventia EN: engleza internationala, ortografie americana. Textele RO nu se ating.
const read = (rel) => readFileSync(new URL(rel, import.meta.url), 'utf8');
const SOURCES = {
  'src/i18n/en.json': read('../src/i18n/en.json'),
  'src/i18n/legal.en.js': read('../src/i18n/legal.en.js'),
  'public/llms.txt': read('../public/llms.txt'),
  'confirm-email EN (text)': buildConfirmEmail('en').text,
  'confirm-email EN (html)': buildConfirmEmail('en').html,
};

// Forme britanice uzuale. `grey` nu e verificat aici (token Tailwind/clasa CSS in alte fisiere); in textele de mai sus nu apare.
const BRITISH =
  /\b(?:recognis|organis|realis|optimis|minimis|utilis|authoris|personalis|customis|specialis(?!t)|summaris|prioritis|standardis|anonymis|pseudonymis|categoris|finalis|initialis|digitis|apologis)\w*|\b(?:colour|behaviour|favour|neighbour|honour|labour)\w*|\b(?:centre|metre|theatre|litre)s?\b|\bfulfil\b|\blicen[cs]e\b|\bwhilst\b|\benquir(?:y|ies)\b|\bcatalogues?\b|\bprogrammes?\b|\bjudgement\b|\bcheques?\b|\bgrey\b|\b(?:travell|cancell|modell|labell)(?:ed|ing|er)\b|\bamongst\b|\bageing\b|\bdefence\b|\boffence\b|\bsceptic\w*|\banalyse[sd]?\b/gi;

test('EN: fara ortografie britanica in en.json, legal.en.js, llms.txt si emailul EN', () => {
  for (const [name, text] of Object.entries(SOURCES)) {
    assert.deepEqual(text.match(BRITISH) ?? [], [], name);
  }
});

test('EN: „recognized” (fost „recognised”) in politica de confidentialitate; data politicii neschimbata', () => {
  assert.ok(SOURCES['src/i18n/legal.en.js'].includes('EU-US Data Privacy Framework, recognized by an adequacy decision'));
  assert.ok(typeof LEGAL_EN_UI.updated === 'string');
  assert.ok(read('../src/lib/firm.js').includes("DATA_PUBLICARII_EN = '2 December 2026'"));
});
