import test from 'node:test';
import assert from 'node:assert/strict';
import { firm, FIRM_FIELDS, DATA_PUBLICARII, DATA_PUBLICARII_RO, DATA_PUBLICARII_EN } from '../src/lib/firm.js';

// firm() citește mediul la fiecare apel, deci testele pot seta și restaura variabilele.
const KEYS = ['CF_PAGES', 'CF_PAGES_BRANCH', 'AI17_FIRM_TEST', ...FIRM_FIELDS.map((f) => `FIRM_${f}`)];

function withRawEnv(env, fn) {
  const saved = Object.fromEntries(KEYS.map((k) => [k, process.env[k]]));
  for (const k of KEYS) delete process.env[k];
  Object.assign(process.env, env);
  try {
    return fn();
  } finally {
    for (const k of KEYS) {
      if (saved[k] === undefined) delete process.env[k];
      else process.env[k] = saved[k];
    }
  }
}

// Testele nu depind de ce e completat în src/lib/firm.js: pornesc de la o stare „câmpuri goale” impusă prin
// AI17_FIRM_TEST=1 + FIRM_<CÂMP>='' (FIRMA_SCURT = „SAS Group”, ca în fișier), peste care aplică `env`.
const EMPTY_BASE = { AI17_FIRM_TEST: '1', ...Object.fromEntries(FIRM_FIELDS.map((f) => [`FIRM_${f}`, ''])), FIRM_FIRMA_SCURT: 'SAS Group' };
function withEnv(env, fn) {
  return withRawEnv({ ...EMPTY_BASE, ...env }, fn);
}

test('non-producție: câmp gol => {{NUME}}; FIRMA_SCURT = SAS Group', () => {
  withEnv({}, () => {
    assert.equal(firm('FIRMA_DENUMIRE'), '{{FIRMA_DENUMIRE}}');
    assert.equal(firm('ZOHO_ENTITATE'), '{{ZOHO_ENTITATE}}');
    assert.equal(firm('FIRMA_SCURT'), 'SAS Group');
  });
});

test('producție (CF_PAGES=1 + branch main): aruncă și numește câmpurile lipsă, fără valori', () => {
  withEnv({ CF_PAGES: '1', CF_PAGES_BRANCH: 'main' }, () => {
    assert.throws(
      () => firm('FIRMA_SCURT'),
      (e) => {
        const m = String(e.message);
        for (const f of FIRM_FIELDS.filter((f) => f !== 'FIRMA_SCURT')) assert.ok(m.includes(f), f);
        assert.ok(!m.includes('SAS Group'), 'valorile completate nu apar în mesaj');
        return true;
      },
    );
  });
});

test('alt branch sau fără CF_PAGES nu e producție', () => {
  withEnv({ CF_PAGES: '1', CF_PAGES_BRANCH: 'fix/site-londra' }, () => assert.equal(firm('FIRMA_CUI'), '{{FIRMA_CUI}}'));
  withEnv({ CF_PAGES_BRANCH: 'main' }, () => assert.equal(firm('FIRMA_CUI'), '{{FIRMA_CUI}}'));
});

test('suprascriere din FIRM_* doar cu AI17_FIRM_TEST=1', () => {
  // Fără AI17_FIRM_TEST=1 suprascrierea e ignorată: valoarea rămâne cea din fișier (oricare ar fi ea).
  const fromFile = withRawEnv({}, () => firm('FIRMA_CUI'));
  assert.notEqual(fromFile, 'zz-override');
  withRawEnv({ FIRM_FIRMA_CUI: 'zz-override' }, () => assert.equal(firm('FIRMA_CUI'), fromFile));
  withRawEnv({ FIRM_FIRMA_CUI: 'zz-override', AI17_FIRM_TEST: '0' }, () => assert.equal(firm('FIRMA_CUI'), fromFile));
  withRawEnv({ FIRM_FIRMA_CUI: 'zz-override', AI17_FIRM_TEST: '1' }, () => assert.equal(firm('FIRMA_CUI'), 'zz-override'));
});

test('producție cu toate câmpurile completate (override de test) nu aruncă', () => {
  const env = { CF_PAGES: '1', CF_PAGES_BRANCH: 'main', AI17_FIRM_TEST: '1' };
  for (const f of FIRM_FIELDS) env[`FIRM_${f}`] = `v-${f}`;
  withEnv(env, () => assert.equal(firm('FIRMA_RC'), 'v-FIRMA_RC'));
});

test('câmp necunoscut aruncă', () => {
  assert.throws(() => firm('NU_EXISTA'), /necunoscut/);
});

test('data publicării: ISO coerent cu formele RO și EN', () => {
  assert.match(DATA_PUBLICARII, /^\d{4}-\d{2}-\d{2}$/);
  const [y, m, d] = DATA_PUBLICARII.split('-').map(Number);
  const ro = ['ianuarie', 'februarie', 'martie', 'aprilie', 'mai', 'iunie', 'iulie', 'august', 'septembrie', 'octombrie', 'noiembrie', 'decembrie'];
  const en = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  assert.equal(DATA_PUBLICARII_RO, `${d} ${ro[m - 1]} ${y}`);
  assert.equal(DATA_PUBLICARII_EN, `${d} ${en[m - 1]} ${y}`);
});
