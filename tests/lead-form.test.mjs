import test from 'node:test';
import assert from 'node:assert/strict';
import { submitLead, withTimeout, createSubmitButton, clearConsentErrorOnCheck, guardScriptLoad, turnstileFailure, CaptchaUnavailableError, SCRIPT_LOAD_TIMEOUT_MS, FIELD_CODES } from '../src/lib/lead-form.js';

const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

/** Timere false: nimic nu porneste singur; testul declanseaza explicit timerul dorit. */
function fakeTimers() {
  const list = [];
  return {
    list,
    setTimeoutFn: (fn, ms) => {
      list.push({ fn, ms, cleared: false });
      return list.length - 1;
    },
    clearTimeoutFn: (id) => {
      if (list[id]) list[id].cleared = true;
    },
  };
}

function run(overrides = {}) {
  const calls = { busy: 0, reenable: 0, reset: 0, fetch: [] };
  const timers = fakeTimers();
  const options = {
    payload: { name: 'Ion', email: 'ion@firma.ro' },
    getToken: async () => 'tok',
    fetchFn: async (url, init) => {
      calls.fetch.push({ url, init });
      return json(200, { ok: true });
    },
    busy: () => {
      calls.busy += 1;
    },
    reenable: () => {
      calls.reenable += 1;
    },
    resetWidget: () => {
      calls.reset += 1;
    },
    timers,
    ...overrides,
  };
  return { calls, timers, promise: submitLead(options) };
}

test('200 cu { ok: true } => succes; butonul NU se reactiveaza, widgetul se reseteaza', async () => {
  const { calls, promise } = run();
  assert.deepEqual(await promise, { kind: 'success' });
  assert.equal(calls.reenable, 0);
  assert.equal(calls.reset, 1);
  const { url, init } = calls.fetch[0];
  assert.equal(url, '/api/lead');
  assert.equal(init.redirect, 'error');
  assert.equal(init.method, 'POST');
  assert.deepEqual(JSON.parse(init.body), { name: 'Ion', email: 'ion@firma.ro', turnstileToken: 'tok' });
});

test('raspuns simulated fara allowSimulated => technical (productia nu poate arata succes fals); cu allowSimulated => succes simulat', async () => {
  const simulated = async () => json(200, { ok: true, simulated: true });
  const refused = run({ fetchFn: simulated });
  assert.equal((await refused.promise).kind, 'technical');
  assert.equal(refused.calls.reenable, 1);
  const allowed = run({ fetchFn: simulated, allowSimulated: true });
  assert.deepEqual(await allowed.promise, { kind: 'success', simulated: true });
  assert.equal(allowed.calls.reenable, 0);
  // fara simulated, allowSimulated nu schimba nimic
  assert.deepEqual(await run({ allowSimulated: true }).promise, { kind: 'success' });
});

test('200 fara ok:true (JSON gol, ok:false, ok:"true", HTML) => esec tehnic, buton reactivat', async () => {
  for (const make of [() => json(200, {}), () => json(200, { ok: false }), () => json(200, { ok: 'true' }), () => new Response('<html>', { status: 200 })]) {
    const { calls, promise } = run({ fetchFn: async () => make() });
    const result = await promise;
    assert.equal(result.kind, 'technical');
    assert.equal(calls.reenable, 1);
  }
});

test('429 { error: "rate" } => rate; 429 fara JSON => tehnic', async () => {
  assert.deepEqual(await run({ fetchFn: async () => json(429, { ok: false, error: 'rate' }) }).promise, { kind: 'rate' });
  assert.equal((await run({ fetchFn: async () => new Response('Too many', { status: 429 }) }).promise).kind, 'technical');
});

test('coduri de camp => field; cod necunoscut sau din prototip => tehnic', async () => {
  for (const code of FIELD_CODES) {
    const { calls, promise } = run({ fetchFn: async () => json(400, { ok: false, error: code }) });
    assert.deepEqual(await promise, { kind: 'field', code });
    assert.equal(calls.reenable, 1);
  }
  for (const code of ['server', 'captcha', 'invalid', 'origin', 'constructor', '__proto__', 'toString']) {
    const result = await run({ fetchFn: async () => json(code === 'server' ? 500 : 400, { ok: false, error: code }) }).promise;
    assert.equal(result.kind, 'technical', code);
  }
});

test('redirect (fetch cu redirect:"error" arunca) => esec tehnic', async () => {
  const fetchFn = async (_url, init) => {
    assert.equal(init.redirect, 'error');
    throw new TypeError('Failed to fetch');
  };
  const { calls, promise } = run({ fetchFn });
  assert.equal((await promise).kind, 'technical');
  assert.equal(calls.reenable, 1);
});

test('timeout pe fetch: abort la 30 s => esec tehnic, buton reactivat, timerul curatat', async () => {
  let signal;
  const fetchFn = (_url, init) => {
    signal = init.signal;
    return new Promise((_resolve, reject) => init.signal.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError'))));
  };
  const { calls, timers, promise } = run({ fetchFn });
  await new Promise((r) => setImmediate(r)); // getToken rezolvat, fetch pornit
  const fetchTimer = timers.list.find((t) => t.ms === 30_000);
  assert.ok(fetchTimer, 'exista timer de 30 s pe fetch');
  fetchTimer.fn();
  assert.equal(signal.aborted, true);
  assert.equal((await promise).kind, 'technical');
  assert.equal(calls.reenable, 1);
  assert.ok(fetchTimer.cleared);
});

test('token indisponibil (getToken respinge) => esec tehnic, fara fetch, buton reactivat', async () => {
  const { calls, promise } = run({ getToken: async () => Promise.reject(new Error('Turnstile indisponibil')) });
  assert.equal((await promise).kind, 'technical');
  assert.equal(calls.fetch.length, 0);
  assert.equal(calls.reenable, 1);
});

test('token care nu vine in 60 s (timerul porneste inainte de load) => esec tehnic, fara fetch', async () => {
  const { calls, timers, promise } = run({ getToken: () => new Promise(() => {}) });
  const tokenTimer = timers.list[0];
  assert.equal(tokenTimer.ms, 60_000, 'primul timer e cel al tokenului, pornit inainte de orice asteptare');
  tokenTimer.fn();
  assert.equal((await promise).kind, 'technical');
  assert.equal(calls.fetch.length, 0);
  assert.equal(calls.reenable, 1);
});

test('resetWidget care arunca => butonul tot reactivat, rezultatul pastrat', async () => {
  const quietError = console.error;
  console.error = () => {};
  try {
    const { calls, promise } = run({
      fetchFn: async () => json(500, { ok: false, error: 'server' }),
      resetWidget: () => {
        throw new Error('reset a aruncat');
      },
    });
    assert.equal((await promise).kind, 'technical');
    assert.equal(calls.reenable, 1);
    // si la succes, un reset care arunca nu transforma succesul in eroare
    const ok = await run({
      resetWidget: () => {
        throw new Error('reset a aruncat');
      },
    }).promise;
    assert.deepEqual(ok, { kind: 'success' });
  } finally {
    console.error = quietError;
  }
});

test('C2: butonul real (DOM fals) e reactivat cu eticheta de repaus chiar daca resetWidget arunca; la succes ramane blocat', async () => {
  const quietError = console.error;
  console.error = () => {};
  try {
    for (const [fetchFn, expectDisabled] of [
      [async () => json(500, { ok: false, error: 'server' }), false],
      [async () => json(200, { ok: true }), true],
    ]) {
      const button = { disabled: false, textContent: 'Trimite' };
      const submit = createSubmitButton(button, { label: 'Trimite', busyLabel: 'Trimitere…' });
      let busyDuringToken = null;
      await run({
        fetchFn,
        getToken: async () => {
          busyDuringToken = { ...button };
          return 'tok';
        },
        busy: submit.busy,
        reenable: submit.idle,
        resetWidget: () => {
          throw new Error('reset a aruncat');
        },
      }).promise;
      assert.deepEqual(busyDuringToken, { disabled: true, textContent: 'Trimitere…' }, 'submitLead pune butonul pe busy inainte de token');
      assert.equal(button.disabled, expectDisabled);
      assert.equal(button.textContent, expectDisabled ? 'Trimitere…' : 'Trimite');
    }
  } finally {
    console.error = quietError;
  }
});

test('withTimeout: rezolva cu valoarea, respinge la timeout, curata timerul', async () => {
  const t1 = fakeTimers();
  assert.equal(await withTimeout(Promise.resolve(7), 1000, 'x', t1), 7);
  assert.ok(t1.list[0].cleared);
  const t2 = fakeTimers();
  const p = withTimeout(new Promise(() => {}), 12_000, 'Turnstile: incarcare depasita', t2);
  t2.list[0].fn();
  await assert.rejects(p, /incarcare depasita/);
});

test('scriptul anti-spam blocat (onerror) => captcha_unavailable, fara fetch, buton reactivat, widget resetat', async () => {
  const { calls, promise } = run({
    getToken: async () => {
      await guardScriptLoad(Promise.reject(new Error('Turnstile indisponibil')));
      return 'tok';
    },
  });
  const result = await promise;
  assert.equal(result.kind, 'captcha_unavailable');
  assert.ok(result.error instanceof CaptchaUnavailableError);
  assert.equal(calls.fetch.length, 0);
  assert.equal(calls.reenable, 1);
  assert.equal(calls.reset, 1);
});

test('încărcarea scriptului nu vine în 12 s => captcha_unavailable (timer de 12 s), buton reactivat', async () => {
  const timers = fakeTimers();
  const never = new Promise(() => {});
  const { calls, promise } = run({ getToken: async () => guardScriptLoad(never, SCRIPT_LOAD_TIMEOUT_MS, timers) });
  await new Promise((r) => setImmediate(r));
  assert.equal(timers.list.length, 1);
  assert.equal(timers.list[0].ms, 12_000);
  timers.list[0].fn();
  const result = await promise;
  assert.equal(result.kind, 'captcha_unavailable');
  assert.equal(calls.fetch.length, 0);
  assert.equal(calls.reenable, 1);
});

test('guardScriptLoad: rezolvă cu valoarea când scriptul se încarcă la timp', async () => {
  assert.equal(await guardScriptLoad(Promise.resolve('ok'), 12_000, fakeTimers()), 'ok');
});

test('token expirat / eșec de execuție (eroare simplă din getToken) rămâne eroare tehnică, nu captcha_unavailable', async () => {
  const { calls, promise } = run({
    getToken: async () => {
      throw new Error('Turnstile a eșuat');
    },
  });
  assert.equal((await promise).kind, 'technical');
  assert.equal(calls.fetch.length, 0);
  assert.equal(calls.reenable, 1);
});

test('turnstileFailure: eroarea Turnstile din widget => captcha_unavailable (nu technical), doar codul in mesaj', async () => {
  const failure = turnstileFailure('110200');
  assert.ok(failure instanceof CaptchaUnavailableError);
  assert.equal(failure.code, '110200');
  assert.equal(failure.message, 'Turnstile: 110200');
  const { calls, promise } = run({
    getToken: async () => {
      throw turnstileFailure('300030');
    },
  });
  const result = await promise;
  assert.equal(result.kind, 'captcha_unavailable');
  assert.equal(calls.fetch.length, 0);
  assert.equal(calls.reenable, 1);
});

test('turnstileFailure: cod lipsa sau cu continut arbitrar => unknown (nimic personal in consola)', () => {
  for (const bad of [undefined, null, 42, '', 'ion@firma.ro', 'a'.repeat(33), 'două cuvinte']) {
    assert.equal(turnstileFailure(bad).code, 'unknown');
  }
  assert.equal(turnstileFailure('timeout').code, 'timeout');
});

test('busy se apeleaza o data, inaintea tokenului; reenable/resetWidget/busy lipsa => TypeError fara niciun efect', async () => {
  const order = [];
  await run({
    busy: () => order.push('busy'),
    getToken: async () => {
      order.push('token');
      return 'tok';
    },
  }).promise;
  assert.deepEqual(order, ['busy', 'token']);
  for (const name of ['busy', 'reenable', 'resetWidget']) {
    const { calls, promise } = run({ [name]: undefined });
    await assert.rejects(promise, new RegExp(`„${name}” e obligatoriu`));
    assert.equal(calls.fetch.length, 0, `fara ${name} nu pleaca nicio cerere`);
  }
  await assert.rejects(submitLead({ payload: {}, getToken: async () => 'tok' }), TypeError);
});

test('busy care arunca => esec tehnic, butonul reactivat', async () => {
  const quietError = console.error;
  console.error = () => {};
  try {
    const { calls, promise } = run({
      busy: () => {
        throw new Error('busy a aruncat');
      },
    });
    assert.equal((await promise).kind, 'technical');
    assert.equal(calls.reenable, 1);
    assert.equal(calls.fetch.length, 0);
  } finally {
    console.error = quietError;
  }
});

test('bifarea acordului curata eroarea GDPR (doar cand e bifat si marcat invalid)', () => {
  let listener = null;
  const box = { checked: false, attrs: { 'aria-invalid': 'true' }, getAttribute(n) { return this.attrs[n] ?? null; }, addEventListener: (_t, fn) => { listener = fn; } };
  let cleared = 0;
  clearConsentErrorOnCheck(box, () => { cleared += 1; });
  listener(); // inca nebifat
  assert.equal(cleared, 0);
  box.checked = true;
  listener();
  assert.equal(cleared, 1);
  box.attrs = {}; // eroarea a fost alta / deja curatata
  listener();
  assert.equal(cleared, 1);
});
