// Validarea emailului: o singura sursa (src/lib/email.js) pentru server si pentru client.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { isValidEmail, EMAIL_REGEX, MAX_EMAIL_LENGTH } from '../src/lib/email.js';
import { parseLead } from '../server/lead.js';

const GOOD = ['ion.popescu+tag@firma.ro', "o'neil@x.co.uk", 'a@b.ro', 'ION_P%x@sub.firma-mea.ro', 'a@xn--bcher-kva.example', 'a@b.XN--P1AI', 'a-b@c1.io'];

const BAD = [
  ['virgula', 'ion,popescu@firma.ro'],
  ['virgula in domeniu', 'ion@firma,ro'],
  ['punct si virgula', 'ion;x@firma.ro'],
  ['mai multe adrese', 'a@b.ro,c@d.ro'],
  ['semne mai mic/mai mare', '<ion@firma.ro>'],
  ['nume cu <>', 'Ion <ion@firma.ro>'],
  ['zero-width in local', 'io​n@firma.ro'],
  ['zero-width in domeniu', 'ion@fir​ma.ro'],
  ['BOM', '﻿ion@firma.ro'],
  ['NUL', 'ion\u0000@firma.ro'],
  ['CR/LF', 'ion@firma.ro\r\nBcc: x@y.ro'],
  ['spatiu', 'ion @firma.ro'],
  ['doua puncte consecutive in local', 'ion..popescu@firma.ro'],
  ['doua puncte consecutive in domeniu', 'ion@firma..ro'],
  ['punct la inceputul localului', '.ion@firma.ro'],
  ['punct la sfarsitul localului', 'ion.@firma.ro'],
  ['punct final', 'ion@firma.ro.'],
  ['fara domeniu de nivel superior', 'ion@firma'],
  ['TLD de o litera', 'ion@firma.r'],
  ['TLD numeric', 'ion@firma.123'],
  ['eticheta incepe cu cratima', 'ion@-firma.ro'],
  ['eticheta se termina cu cratima', 'ion@firma-.ro'],
  ['doua @', 'a@b@c.ro'],
  ['fara @', 'firma.ro'],
  ['local gol', '@firma.ro'],
  ['local peste 64', `${'a'.repeat(65)}@firma.ro`],
  ['eticheta peste 63', `ion@${'a'.repeat(64)}.ro`],
  ['peste 254 de caractere', `ion@${`${'a'.repeat(60)}.`.repeat(5)}ro`],
  ['ghilimele', '"ion"@firma.ro'],
  ['non-ASCII', 'ionel@fîrma.ro'],
];

test('adrese valide uzuale sunt acceptate', () => {
  for (const email of GOOD) assert.equal(isValidEmail(email), true, email);
});

test('adresele cu caractere sau forme nepermise sunt respinse', () => {
  for (const [why, email] of BAD) assert.equal(isValidEmail(email), false, why);
  for (const value of [undefined, null, 5, {}, ['a@b.ro']]) assert.equal(isValidEmail(value), false, String(value));
});

test('limita de 254 se aplica inainte de regex; 254 trece, 255 nu', () => {
  const domain = `${'b'.repeat(63)}.${'c'.repeat(63)}.ro`;
  const local = 'a'.repeat(64);
  const email = `${local}@${domain}`;
  assert.ok(email.length < MAX_EMAIL_LENGTH);
  assert.equal(isValidEmail(email), true);
  assert.equal(isValidEmail(`${'x'.repeat(MAX_EMAIL_LENGTH)}@a.ro`), false);
  // un sir lung si patologic se respinge repede (fara backtracking exploziv)
  const started = Date.now();
  assert.equal(isValidEmail(`${'a-'.repeat(120)}@${'a.'.repeat(5)}`), false);
  assert.ok(Date.now() - started < 200);
});

test('serverul foloseste aceeasi regula: parseLead respinge ce respinge isValidEmail', () => {
  const base = { name: 'Ion', interest: 'incubare', gdpr: true };
  for (const email of GOOD) assert.equal(parseLead({ ...base, email }).ok, true, email);
  for (const [why, email] of BAD) {
    // parseLead taie spatiile de la capete (trim include si BOM-ul): acolo regexul nu mai e cel care decide
    if (email !== email.trim()) continue;
    const r = parseLead({ ...base, email });
    assert.deepEqual(r.ok === false && r.error, 'email', why);
  }
});

test('sursa unica: nicio alta regula de email in server/lead.js sau in script; clientul importa modulul comun', () => {
  const server = readFileSync(new URL('../server/lead.js', import.meta.url), 'utf8');
  const script = readFileSync(new URL('../src/components/CaptureFormScript.astro', import.meta.url), 'utf8');
  assert.match(server, /import \{ isValidEmail \} from '\.\.\/src\/lib\/email\.js'/);
  assert.match(script, /import \{ isValidEmail \} from '\.\.\/lib\/email\.js'/);
  assert.ok(!/EMAIL_REGEX/.test(server));
  assert.ok(!/\[\^\\s@\]/.test(server + script), 'vechiul regex permisiv a ramas');
  assert.ok(EMAIL_REGEX instanceof RegExp);
});
