import test from 'node:test';
import assert from 'node:assert/strict';
import { firm, FIRM_FIELDS, FIRMA_SEDIU_EN, firmFileValues, DATA_PUBLICARII, DATA_PUBLICARII_RO, DATA_PUBLICARII_EN } from '../src/lib/firm.js';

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
// AI17_FIRM_TEST=1 + FIRM_<CÂMP>='', peste care aplică `env`.
const EMPTY_BASE = { AI17_FIRM_TEST: '1', ...Object.fromEntries(FIRM_FIELDS.map((f) => [`FIRM_${f}`, ''])) };
function withEnv(env, fn) {
  return withRawEnv({ ...EMPTY_BASE, ...env }, fn);
}

test('non-producție: câmp gol => {{NUME}}; FIRMA_SCURT nu mai există', () => {
  withEnv({}, () => {
    assert.equal(firm('FIRMA_DENUMIRE'), '{{FIRMA_DENUMIRE}}');
    assert.equal(firm('ZOHO_ENTITATE'), '{{ZOHO_ENTITATE}}');
    assert.throws(() => firm('FIRMA_SCURT'), /necunoscut/);
  });
});

test('producție (CF_PAGES=1 + branch main): aruncă și numește câmpurile lipsă, fără valori', () => {
  withEnv({ CF_PAGES: '1', CF_PAGES_BRANCH: 'main' }, () => {
    assert.throws(
      () => firm('FIRMA_CUI'),
      (e) => {
        const m = String(e.message);
        for (const f of FIRM_FIELDS) assert.ok(m.includes(f), f);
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

const SEDIU_RO = 'Str. Theodor Burada nr. 38A, et. 2, Constanța, jud. Constanța, România';
const SEDIU_EN = 'Str. Theodor Burada nr. 38A, et. 2, Constanța, Constanța County, Romania';

test('sediul: RO exact ca înainte, EN în forma internațională (strada rămâne în română)', () => {
  withRawEnv({}, () => {
    assert.equal(firmFileValues().FIRMA_SEDIU, SEDIU_RO);
    assert.equal(FIRMA_SEDIU_EN, SEDIU_EN);
    assert.equal(firm('FIRMA_SEDIU'), SEDIU_RO);
    assert.equal(firm('FIRMA_SEDIU', 'ro'), SEDIU_RO);
    assert.equal(firm('FIRMA_SEDIU', 'en'), SEDIU_EN);
    assert.ok(!SEDIU_EN.includes('România') && !SEDIU_EN.includes('jud.'));
    // limba nu schimbă celelalte câmpuri
    assert.equal(firm('FIRMA_CUI', 'en'), firm('FIRMA_CUI', 'ro'));
  });
});

test('sediul EN și override din mediu: FIRM_FIRMA_SEDIU suprascrie ambele limbi; FIRM_FIRMA_SEDIU_EN doar EN', () => {
  // Doar FIRMA_SEDIU suprascris: EN nu mai afișează adresa veche din fișier, ci valoarea suprascrisă ca atare.
  withRawEnv({ AI17_FIRM_TEST: '1', FIRM_FIRMA_SEDIU: 'Str. Test nr. 1, Oras Test' }, () => {
    assert.equal(firm('FIRMA_SEDIU', 'ro'), 'Str. Test nr. 1, Oras Test');
    assert.equal(firm('FIRMA_SEDIU', 'en'), 'Str. Test nr. 1, Oras Test');
  });
  // Ambele suprascrise: fiecare limbă ia valoarea ei.
  withRawEnv({ AI17_FIRM_TEST: '1', FIRM_FIRMA_SEDIU: 'RO val', FIRM_FIRMA_SEDIU_EN: 'EN val' }, () => {
    assert.equal(firm('FIRMA_SEDIU', 'ro'), 'RO val');
    assert.equal(firm('FIRMA_SEDIU', 'en'), 'EN val');
  });
  // Doar varianta EN suprascrisă: RO rămâne cel din fișier.
  withRawEnv({ AI17_FIRM_TEST: '1', FIRM_FIRMA_SEDIU_EN: 'EN val' }, () => {
    assert.equal(firm('FIRMA_SEDIU', 'ro'), SEDIU_RO);
    assert.equal(firm('FIRMA_SEDIU', 'en'), 'EN val');
  });
  // Fără AI17_FIRM_TEST=1 nimic nu se suprascrie.
  withRawEnv({ FIRM_FIRMA_SEDIU: 'zz', FIRM_FIRMA_SEDIU_EN: 'yy' }, () => {
    assert.equal(firm('FIRMA_SEDIU', 'en'), SEDIU_EN);
  });
  // FIRMA_SEDIU gol (suprascris gol) rămâne placeholder și în EN, ca garda de producție/check-deploy să-l prindă.
  withRawEnv({ AI17_FIRM_TEST: '1', FIRM_FIRMA_SEDIU: '' }, () => {
    assert.equal(firm('FIRMA_SEDIU', 'en'), '{{FIRMA_SEDIU}}');
  });
});

test('sediul: partea cu strada e aceeași în forma RO și în forma EN (doar județul și țara diferă)', () => {
  const ro = withRawEnv({}, () => firmFileValues().FIRMA_SEDIU);
  assert.ok(ro.endsWith(', jud. Constanța, România'), 'sufixul RO');
  assert.ok(FIRMA_SEDIU_EN.endsWith(', Constanța County, Romania'), 'sufixul EN');
  const streetRo = ro.slice(0, -', jud. Constanța, România'.length);
  const streetEn = FIRMA_SEDIU_EN.slice(0, -', Constanța County, Romania'.length);
  assert.equal(streetEn, streetRo);
  assert.ok(streetRo.length > 10);
});
