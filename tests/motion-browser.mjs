// Test în browser real: comportamentul sistemului comun de mișcare (src/lib/motion-system.ts, InfiniteLine, global.css).
// Completează tests/motion-system.test.mjs (contract pe sursă) cu măsurători reale:
//   a. la tipărire (emulare `print`) nimic nu rămâne ascuns: toate [data-reveal*] au opacity 1, liniile sunt desenate;
//   b. un element apărut nu revine sub opacity 1 (fără „dispariție în lot”), eșantionat la fiecare cadru;
//   c. ce e în viewport la încărcare nu trece niciodată prin opacity 0 (nici liniile infinite din viewport); după salt la #premii (c2) cardurile ajung vizibile;
//   d. cu prefers-reduced-motion: reduce nu se pune js-motion, totul are opacity 1, nu rulează nicio animație;
//   e. cu pauza apăsată (MotionToggle), aparițiile sunt instant (niciun element la jumătate) și liniile nu mai au tranziție.
//
// NU are sufixul .test.mjs: cere un build (dist/) și Chrome/Chromium, deci nu intră în `node --test tests/*.test.mjs`.
// Fără dependențe noi: Chrome pornit direct, controlat prin Chrome DevTools Protocol (aceeași schemă ca în
// tests/recognition-browser.mjs). Portul de depanare îl alege sistemul (listen(0)); nu se citește din fișiere.
// Rulare:
//   pnpm build && node --test tests/motion-browser.mjs
// Variabile opționale: AI17_DIST (alt director de build), CHROME_PATH (alt executabil Chrome/Chromium),
// AI17_MOTION_SCOPE=ci (set restrâns pentru CI: Acasă + Evenimente, un viewport), AI17_CHROME_NO_SANDBOX=1 (doar CI).
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { createServer as createTcpServer } from 'node:net';
import { tmpdir, homedir } from 'node:os';
import { extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const DIST = process.env.AI17_DIST || join(ROOT, 'dist');

/** Pagini cu mișcare: Evenimente RO/EN, o pagină legală RO și una EN, pagina principală. */
/** Paginile cu titluri pe rânduri (SectionHeading): există doar într-un build cu AI17_DRAFT_PAGES=1. */
const DRAFT_PAGES = ['/incubare/', '/spatii/'].filter((p) => existsSync(join(DIST, p, 'index.html')));
/**
 * AI17_MOTION_SCOPE=ci (jobul neobligatoriu din .github/workflows/motion-browser.yml): doar Acasă, Evenimente (RO/EN) și un
 * singur viewport (1440) acolo unde testul iterează pe viewporturi, ca durata să rămână sub ~8 minute. Fără variabilă,
 * comportamentul rămâne cel complet (toate paginile, 390 și 1440).
 */
const CI_SCOPE = process.env.AI17_MOTION_SCOPE === 'ci';
const PAGES = CI_SCOPE ? ['/evenimente/', '/en/events/', '/'] : ['/evenimente/', '/en/events/', '/legal/cookies/', '/en/legal/cookies/', '/', ...DRAFT_PAGES];
const VIEWPORTS = CI_SCOPE ? [[1440, 900]] : [
  [390, 844],
  [1440, 900],
];

const MIME = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.ico': 'image/x-icon', '.json': 'application/json', '.txt': 'text/plain' };

/** Sursele shift-urilor de layout (SAMPLER.shifts) pentru mesajele de eșec ale testelor de CLS. */
const shiftsOf = (m) => JSON.stringify(m.shifts ?? []);

/** Eșantionor injectat înainte de orice script al paginii: la fiecare cadru măsoară opacity-ul elementelor cu apariție și liniile. */
const SAMPLER = `(() => {
  const state = { dips: [], regress: [], earlyLines: [], enter: [], titleDips: [], midAnimation: 0, frames: 0, cls: 0, shifts: [], heroMax: 0, heroLast: null };
  window.__motion = state;
  state.errors = [];
  addEventListener('error', (e) => state.errors.push(String(e.message)));
  addEventListener('unhandledrejection', (e) => state.errors.push(String(e.reason)));
  const seen = new WeakMap();
  const describe = (el) => el.tagName.toLowerCase() + (el.id ? '#' + el.id : '') + '.' + String(el.className).slice(0, 40);
  try {
    new PerformanceObserver((list) => {
      for (const e of list.getEntries()) {
        if (!e.hadRecentInput) state.cls += e.value;
        // Diagnostic permanent: sursele fiecărui shift (nod, dreptunghi înainte -> după), ca un eșec în CI să arate ce s-a mutat.
        if (e.value > 0) {
          const r = (q) => (q ? [q.x, q.y, q.width, q.height].map((n) => Math.round(n * 10) / 10).join(',') : '?');
          state.shifts.push({ value: Math.round(e.value * 10000) / 10000, hadRecentInput: e.hadRecentInput, t: Math.round(e.startTime), sources: (e.sources || []).map((s) => (s.node && s.node.nodeType === 1 ? describe(s.node) : String(s.node && s.node.nodeName)) + ' [' + r(s.previousRect) + ' -> ' + r(s.currentRect) + ']') });
        }
      }
    }).observe({ type: 'layout-shift', buffered: true });
  } catch { /* fără layout-shift în acest Chrome */ }
  function frame() {
    state.frames++;
    // Titlurile pe rânduri (data-reveal-lines) deja în viewport la prima observare nu au voie să fie împărțite deloc.
    for (const t of document.querySelectorAll('[data-reveal-lines]')) {
      let s = seen.get(t);
      if (!s) { s = { inView: t.getBoundingClientRect().top < innerHeight }; seen.set(t, s); }
      if (s.inView && t.querySelector('.reveal-title-mask')) state.titleDips.push(describe(t));
    }
    for (const p of document.querySelectorAll('[data-line-hero] .infinite-line-path')) {
      const off = parseFloat(getComputedStyle(p).strokeDashoffset);
      state.heroMax = Math.max(state.heroMax, off);
      state.heroLast = off;
    }
    for (const el of document.querySelectorAll('[data-reveal],[data-reveal-item],[data-reveal-eyebrow]')) {
      const o = Number(getComputedStyle(el).opacity);
      let s = seen.get(el);
      if (!s) {
        const r = el.getBoundingClientRect();
        s = { inView: r.top < innerHeight, belowOne: false, backToOne: false };
        seen.set(el, s);
      }
      if (s.inView && o < 0.999) state.dips.push(describe(el) + ' o=' + o.toFixed(2));
      if (o < 0.999) { if (s.backToOne) state.regress.push(describe(el) + ' o=' + o.toFixed(2)); s.belowOne = true; }
      else if (s.belowOne) s.backToOne = true;
      if (o > 0.001 && o < 0.999) state.midAnimation++;
    }
    // Linia din hero se desenează din CSS la încărcare (offset 100 -> 0): urmărită separat (heroMax/heroLast).
    for (const w of document.querySelectorAll('.infinite-line-wrapper:not([data-line-hero])')) {
      let s = seen.get(w);
      if (!s) { s = { inView: w.getBoundingClientRect().top < innerHeight, parent: w.closest('[data-reveal]') }; seen.set(w, s); }
      const off = getComputedStyle(w.querySelector('.infinite-line-path')).strokeDashoffset;
      if (s.inView && off !== '0px') state.dips.push('linie ' + off);
      // O linie dintr-un container [data-reveal] ascuns nu se desenează înainte ca containerul să apară.
      if (s.parent && document.documentElement.classList.contains('js-motion') && !s.parent.classList.contains('is-revealed') && w.querySelector('.infinite-line-svg.revealed')) state.earlyLines.push('linie desenată în container ascuns');
    }
    // Intrarea paginii (page-enter) pornește imediat, fără delay, cu estompare: ajunge la opacity 1 și rămâne acolo.
    // Nu intră în state.dips (acolo e regula strictă pentru [data-reveal*]); are propria înregistrare.
    const now = performance.now();
    for (const el of document.querySelectorAll('.page-enter')) {
      let e = seen.get(el);
      if (!e) { e = { d: describe(el), t0: now, tOne: null, regress: 0, delay: 0 }; seen.set(el, e); state.enter.push(e); }
      for (const a of el.getAnimations()) {
        if (a.animationName === 'pageEnter') e.delay = Math.max(e.delay, a.effect.getComputedTiming().delay);
      }
      const o = Number(getComputedStyle(el).opacity);
      if (o >= 0.999) { if (e.tOne === null) e.tOne = now; }
      else if (e.tOne !== null) e.regress++;
    }
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
})();`;

function findChrome() {
  const candidates = [
    process.env.CHROME_PATH,
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
    '/usr/bin/google-chrome',
    '/usr/bin/google-chrome-stable',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/snap/bin/chromium',
  ];
  const cache = join(homedir(), 'Library/Caches/ms-playwright');
  if (existsSync(cache)) {
    for (const d of readdirSync(cache).filter((n) => n.startsWith('chromium-')).sort().reverse()) {
      candidates.push(join(cache, d, 'chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing'));
    }
  }
  return candidates.find((c) => c && existsSync(c));
}

function freePort() {
  return new Promise((resolve, reject) => {
    const s = createTcpServer();
    s.once('error', reject);
    s.listen(0, '127.0.0.1', () => {
      const { port } = s.address();
      s.close((err) => (err ? reject(err) : resolve(port)));
    });
  });
}

/** Întârziere (ms) aplicată fișierelor .woff2 de serverul de test; 0 = fără. Folosită de testul de CLS la schimbul de font. */
let fontDelayMs = 0;

function serve(dir) {
  const server = createServer((req, res) => {
    const url = new URL(req.url, 'http://localhost');
    const rel = normalize(decodeURIComponent(url.pathname)).replace(/^([/\\])+/, '');
    let file = join(dir, rel);
    if (!file.startsWith(dir + sep) && file !== dir) return res.writeHead(403).end();
    if (existsSync(file) && statSync(file).isDirectory()) file = join(file, 'index.html');
    if (!existsSync(file)) return res.writeHead(404).end('not found');
    const send = () => res.writeHead(200, { 'content-type': MIME[extname(file)] ?? 'application/octet-stream' }).end(readFileSync(file));
    if (fontDelayMs > 0 && file.endsWith('.woff2')) setTimeout(send, fontDelayMs);
    else send();
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server)));
}

async function connect(wsUrl) {
  const ws = new WebSocket(wsUrl);
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve, { once: true });
    ws.addEventListener('error', reject, { once: true });
  });
  let id = 0;
  const pending = new Map();
  const waiters = [];
  ws.addEventListener('message', (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) reject(new Error(`${msg.error.message}`));
      else resolve(msg.result);
    } else if (msg.method) {
      for (const w of [...waiters]) if (w.method === msg.method) { waiters.splice(waiters.indexOf(w), 1); w.resolve(msg.params); }
    }
  });
  return {
    send: (method, params = {}) => new Promise((resolve, reject) => { const i = ++id; pending.set(i, { resolve, reject }); ws.send(JSON.stringify({ id: i, method, params })); }),
    once: (method) => new Promise((resolve) => waiters.push({ method, resolve })),
    close: () => ws.close(),
  };
}

let server;
let chrome;
let profile;
let cdp;
let origin;

before(async () => {
  assert.ok(existsSync(join(DIST, 'index.html')), `lipsește ${DIST}/index.html: rulează întâi \`pnpm build\``);
  const exe = findChrome();
  assert.ok(exe, 'nu găsesc Chrome/Chromium în locurile uzuale (macOS, Linux, cache Playwright): setează CHROME_PATH la executabil');
  server = await serve(DIST);
  origin = `http://127.0.0.1:${server.address().port}`;
  profile = mkdtempSync(join(tmpdir(), 'ai17-motion-chrome-'));
  const port = await freePort();
  assert.ok(Number.isInteger(port) && port >= 1024 && port <= 65535, `port de depanare invalid: ${port}`);
  // AI17_CHROME_NO_SANDBOX=1: doar în CI (runner efemer; Ubuntu 24.04 restricționează user namespaces, deci sandbox-ul Chrome nu pornește).
  const sandboxArgs = process.env.AI17_CHROME_NO_SANDBOX === '1' ? ['--no-sandbox'] : [];
  chrome = spawn(exe, [...sandboxArgs, '--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check', `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, 'about:blank'], { stdio: 'ignore' });
  let spawnError;
  chrome.on('error', (err) => { spawnError = err; });
  let targets;
  for (let i = 0; i < 100 && !spawnError && targets === undefined; i++) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/json/list`);
      if (res.ok) targets = await res.json();
    } catch { /* Chrome încă pornește */ }
    if (targets === undefined) await new Promise((r) => setTimeout(r, 100));
  }
  assert.ok(!spawnError, `Chrome nu a putut fi pornit (${exe}): ${spawnError?.message}`);
  assert.ok(targets, `Chrome a pornit, dar endpoint-ul DevTools nu răspunde pe portul ${port} (${exe})`);
  const page = targets.find((t) => t.type === 'page');
  cdp = await connect(page.webSocketDebuggerUrl);
  await cdp.send('Page.enable');
  await cdp.send('Runtime.enable');
  await cdp.send('Page.addScriptToEvaluateOnNewDocument', { source: SAMPLER });
});

after(async () => {
  try { cdp?.close(); } catch { /* ignorat */ }
  if (chrome?.pid !== undefined && chrome.exitCode === null && chrome.signalCode === null) {
    const exited = new Promise((resolve) => chrome.once('exit', resolve));
    chrome.kill();
    const timeout = (ms) => new Promise((resolve) => setTimeout(resolve, ms, 'timeout'));
    if ((await Promise.race([exited, timeout(3000)])) === 'timeout') {
      chrome.kill('SIGKILL');
      await Promise.race([exited, timeout(3000)]);
    }
  }
  server?.close();
  if (profile) {
    try { rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); } catch { /* ignorat */ }
  }
});

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const evaluate = async (expression) => {
  const r = await cdp.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.text);
  return r.result.value;
};

async function open(pathAndHash, width, height) {
  await cdp.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
  // Printr-un about:blank intermediar: o navigare doar cu #hash pe aceeași pagină nu declanșează `load` și testul ar bloca.
  const blank = cdp.once('Page.loadEventFired');
  await cdp.send('Page.navigate', { url: 'about:blank' });
  await blank;
  const loaded = cdp.once('Page.loadEventFired');
  await cdp.send('Page.navigate', { url: `${origin}${pathAndHash}` });
  await loaded;
  await evaluate('document.fonts.ready.then(() => true)');
  await sleep(300);
}

/** Derulează pagina în pași (ca un cititor) și așteaptă ca aparițiile să se termine. */
async function scrollThrough(step = 300, pause = 90) {
  const height = await evaluate('document.documentElement.scrollHeight');
  for (let y = 0; y < height; y += step) {
    await evaluate(`window.scrollTo(0, ${y})`);
    await sleep(pause);
  }
  await sleep(1800);
}

const ALL_REVEAL = '[data-reveal],[data-reveal-item],[data-reveal-eyebrow]';
const hiddenCount = `[...document.querySelectorAll('${ALL_REVEAL}')].filter((e) => getComputedStyle(e).opacity !== '1').length`;
const undrawnLines = `[...document.querySelectorAll('.infinite-line-path')].filter((p) => getComputedStyle(p).strokeDashoffset !== '0px').length`;

test('a. tipărire: nimic nu rămâne ascuns (nici elementele nederulate, nici liniile)', { timeout: 120_000 }, async () => {
  await cdp.send('Emulation.setEmulatedMedia', { media: 'print' });
  try {
    for (const path of PAGES) {
      await open(path, 1440, 900);
      await sleep(500);
      assert.equal(await evaluate(`(${hiddenCount})`), 0, `${path}: elemente [data-reveal*] cu opacity ≠ 1 la tipărire`);
      assert.equal(await evaluate(`(${undrawnLines})`), 0, `${path}: linii nedesenate la tipărire`);
    }
  } finally {
    await cdp.send('Emulation.setEmulatedMedia', { media: '' });
  }
});

test('b. fără dispariție în lot: un element care a ajuns la opacity 1 nu revine sub 1', { timeout: 180_000 }, async () => {
  for (const [w, h] of VIEWPORTS) {
    for (const path of PAGES) {
      await open(path, w, h);
      await scrollThrough();
      const m = await evaluate('window.__motion');
      assert.ok(m.frames > 10, `${path}: eșantionorul rulează (${m.frames} cadre)`);
      assert.deepEqual(m.regress, [], `${path} @${w}: elemente care au revenit sub opacity 1`);
      assert.equal(await evaluate(`(${hiddenCount})`), 0, `${path} @${w}: după scroll toate elementele sunt vizibile`);
      assert.equal(await evaluate(`(${undrawnLines})`), 0, `${path} @${w}: după scroll toate liniile sunt desenate`);
    }
  }
});

test('c. ce e în viewport la încărcare nu trece prin opacity 0 (inclusiv ancora #premii)', { timeout: 120_000 }, async () => {
  for (const [w, h] of VIEWPORTS) {
    for (const path of PAGES) {
      await open(path, w, h);
      await sleep(1500);
      const m = await evaluate('window.__motion');
      assert.deepEqual(m.dips, [], `${path} @${w}: elemente din viewport care au scăzut sub opacity 1 (sau linii retrase)`);
    }
  }
});

test('c4. page-enter: pornește imediat (fără delay), ajunge la opacity 1 în ≤ 700 ms și rămâne la 1', { timeout: 120_000 }, async () => {
  for (const [w, h] of VIEWPORTS) {
    for (const path of PAGES.filter((p) => p !== '/')) {
      await open(path, w, h);
      await sleep(1500);
      const enter = await evaluate('window.__motion.enter');
      assert.ok(enter.length >= 3, `${path} @${w}: elemente page-enter observate (${enter.length})`);
      for (const e of enter) {
        assert.equal(e.delay, 0, `${path} @${w}: ${e.d} are delay`);
        assert.ok(e.tOne !== null, `${path} @${w}: ${e.d} nu a ajuns la opacity 1`);
        assert.ok(e.tOne - e.t0 <= 700, `${path} @${w}: ${e.d} a ajuns la opacity 1 după ${Math.round(e.tOne - e.t0)} ms`);
        assert.equal(e.regress, 0, `${path} @${w}: ${e.d} a revenit sub opacity 1`);
      }
      const notOne = await evaluate(`[...document.querySelectorAll('.page-enter')].filter((e) => getComputedStyle(e).opacity !== '1').length`);
      assert.equal(notOne, 0, `${path} @${w}: page-enter la final nu e la opacity 1`);
    }
  }
});

// Banda 88-100% din ecran: un element care la încărcare e vizibil acolo (între start-ul de 88% și marginea de jos) se
// vede la prima desenare, deci nu are voie să treacă prin opacity 0. Viewportul se alege astfel încât primul element
// de apariție de sub hero să cadă la 94% din înălțime.
test('c3. element în banda 88-100% la încărcare: nu trece prin opacity 0', { timeout: 120_000 }, async () => {
  for (const path of PAGES.filter((p) => p !== '/' && !DRAFT_PAGES.includes(p))) {
    await open(path, 1440, 900);
    const top = await evaluate(`(() => {
      const els = [...document.querySelectorAll('${ALL_REVEAL}')].map((e) => e.getBoundingClientRect().top).filter((t) => t > 300);
      return els.length ? Math.min(...els) : null;
    })()`);
    assert.ok(top !== null, `${path}: există un element de apariție sub 300 px`);
    const height = Math.ceil(top / 0.94);
    await open(path, 1440, height);
    await sleep(1500);
    const band = await evaluate(`(() => {
      const t = [...document.querySelectorAll('${ALL_REVEAL}')].map((e) => e.getBoundingClientRect().top).filter((x) => x > innerHeight * 0.88 && x < innerHeight);
      return t.length;
    })()`);
    assert.ok(band >= 1, `${path}: cel puțin un element în banda 88-100% (viewport ${height})`);
    const m = await evaluate('window.__motion');
    assert.deepEqual(m.dips, [], `${path}: elemente din banda 88-100% care au scăzut sub opacity 1`);
    assert.deepEqual(m.earlyLines, [], `${path}: linii desenate înaintea containerului`);
  }
});

// Salt la o ancoră: browserul derulează abia după încărcare, deci cardurile din #premii sunt încă sub pliu când rulează
// initMotion; ele apar (animat) la sosire. Contează că ajung vizibile și că nu se mai retrag.
test('c2. salt la #premii: cardurile ajung vizibile și nu revin sub opacity 1', { timeout: 120_000 }, async () => {
  for (const [w, h] of VIEWPORTS) {
    for (const path of ['/#premii', '/en/#premii']) {
      await open(path, w, h);
      await sleep(2200);
      // Doar elementele care încap în ecran la sosire: cardurile cu poză sunt înalte, iar cele rămase sub pliu apar abia la scroll.
      const hiddenInView = `[...document.querySelectorAll('#premii [data-reveal],#premii [data-reveal-item]')].filter((e) => e.getBoundingClientRect().top < innerHeight - 40 && getComputedStyle(e).opacity !== '1').length`;
      assert.equal(await evaluate(hiddenInView), 0, `${path} @${w}: premiile din ecran sunt vizibile după salt`);
      // Derulare până la capătul secțiunii: nimic din #premii nu mai are voie să rămână ascuns.
      await evaluate(`window.scrollTo(0, document.querySelector('#premii').getBoundingClientRect().bottom + scrollY - innerHeight + 40)`);
      await sleep(2200);
      const stillHidden = `[...document.querySelectorAll('#premii [data-reveal],#premii [data-reveal-item]')].filter((e) => getComputedStyle(e).opacity !== '1').length`;
      assert.equal(await evaluate(stillHidden), 0, `${path} @${w}: după derulare până la capătul #premii nu rămâne nimic ascuns`);
      const m = await evaluate('window.__motion');
      assert.deepEqual(m.regress, [], `${path} @${w}: elemente care au revenit sub opacity 1`);
    }
  }
});

test('d. reduced-motion: fără js-motion, totul vizibil, nicio animație în curs', { timeout: 120_000 }, async () => {
  await cdp.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
  try {
    for (const path of PAGES) {
      await open(path, 390, 844);
      await sleep(600);
      assert.equal(await evaluate(`document.documentElement.classList.contains('js-motion')`), false, `${path}: js-motion nu se pune`);
      assert.equal(await evaluate(`(${hiddenCount})`), 0, `${path}: elemente ascunse`);
      assert.equal(await evaluate(`(${undrawnLines})`), 0, `${path}: linii nedesenate`);
      const pageEnterHidden = await evaluate(`[...document.querySelectorAll('.page-enter')].filter((e) => getComputedStyle(e).opacity !== '1').length`);
      assert.equal(pageEnterHidden, 0, `${path}: text de intrare ascuns`);
      // Opacity 1 de la prima randare: nicio observație a eșantionorului nu a prins un page-enter sub 1.
      const enterLate = await evaluate(`window.__motion.enter.filter((e) => e.tOne !== e.t0 || e.regress > 0).length`);
      assert.equal(enterLate, 0, `${path}: page-enter nu e la opacity 1 de la prima randare`);
      if (path !== '/') {
        const running = await evaluate(`document.getAnimations().filter((a) => a.playState === 'running').length`);
        assert.equal(running, 0, `${path}: animații în curs cu reduced-motion`);
      }
    }
  } finally {
    await cdp.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }] });
  }
});

test('e. pauză apăsată: aparițiile sunt instant (niciun element la jumătate), liniile fără tranziție', { timeout: 120_000 }, async () => {
  for (const path of ['/evenimente/', ...(CI_SCOPE ? [] : ['/legal/cookies/'])]) {
    await open(path, 1440, 900);
    await evaluate(`document.getElementById('motion-toggle').click()`);
    await sleep(100);
    assert.equal(await evaluate(`document.documentElement.classList.contains('motion-paused')`), true, `${path}: pauza activă`);
    const before = await evaluate('window.__motion.midAnimation');
    await scrollThrough(250, 120);
    const after = await evaluate('window.__motion.midAnimation');
    assert.equal(after - before, 0, `${path}: elemente observate la jumătatea unei animații după pauză`);
    assert.equal(await evaluate(`(${hiddenCount})`), 0, `${path}: toate apar`);
    assert.equal(await evaluate(`(${undrawnLines})`), 0, `${path}: toate liniile sunt desenate`);
    const durations = await evaluate(`[...document.querySelectorAll('.infinite-line-path')].map((p) => getComputedStyle(p).transitionDuration)`);
    assert.ok(durations.length > 0 && durations.every((d) => d === '0s'), `${path}: linii cu tranziție în pauză: ${durations.join(',')}`);
  }
});

// ── Motion v1: titluri pe rânduri (E1) și linia infinită sincronizată / hero (E2) ─────────────────────────────────
// Rulează doar cu un build care conține paginile ciornă (AI17_DRAFT_PAGES=1 pnpm build; AI17_DIST către acel dist).

const TITLES = '[...document.querySelectorAll("[data-reveal-lines]")]';
/** Titlurile atinse de animație: cu aria-label (nu mai are voie să existe) + mășile rămase în DOM. */
// Titlurile cu RichText au copii legitimi (<br>, <em>), deci „atins” = aria-label sau mască în DOM.
const touchedTitles = `(${TITLES}.filter((t) => t.hasAttribute('aria-label')).length + document.querySelectorAll('.reveal-title-mask').length)`;
/** Titluri cu markup bogat (RichText): compararea înălțimii cu o clonă din text simplu nu are sens la ele. */
const RICH_TITLES = ['spaces-title', 'timeline-title', 'masstudio-title', 'form-title', 'what-is-title'];
/** Eyebrow-uri cu stil inline de la animație (opacity/transform rămase). */
const touchedEyebrows = `[...document.querySelectorAll('[data-reveal-eyebrow]')].filter((e) => e.style.opacity !== '' || e.style.transform !== '').length`;

function needDraftPages(t) {
  if (DRAFT_PAGES.length === 0) {
    t.skip('build fără paginile ciornă (AI17_DRAFT_PAGES=1): /incubare/ și /spatii/ lipsesc din AI17_DIST');
    return false;
  }
  return true;
}

/** Paginile cu titluri pe rânduri: cele ciornă (dacă există în build) plus Acasă și Evenimente (Motion v1, același sistem). */
const LINES_PAGES = [...DRAFT_PAGES, '/', '/evenimente/'];
/** Acasă nu are linie de hero (HeroSlideshow); Evenimentele și paginile ciornă au (PageHero / InfiniteLine hero). */
const hasHeroLine = (path) => path !== '/';

test('f1. tipărire din prima: titlurile și eyebrow-urile sunt neatinse (fără split, fără mască)', { timeout: 120_000 }, async () => {
  await cdp.send('Emulation.setEmulatedMedia', { media: 'print' });
  try {
    for (const path of LINES_PAGES) {
      await open(path, 1440, 900);
      await sleep(500);
      assert.ok((await evaluate(`${TITLES}.length`)) >= (DRAFT_PAGES.includes(path) ? 3 : 2), `${path}: titluri [data-reveal-lines] prezente`);
      assert.equal(await evaluate(touchedTitles), 0, `${path}: titluri atinse la tipărire`);
      assert.equal(await evaluate(touchedEyebrows), 0, `${path}: eyebrow-uri atinse la tipărire`);
      assert.equal(await evaluate(`document.documentElement.classList.contains('js-motion')`), false, `${path}: js-motion la tipărire`);
    }
  } finally {
    await cdp.send('Emulation.setEmulatedMedia', { media: '' });
  }
});

test('f2. tipărire după încărcarea pe ecran: titlurile împărțite se văd întregi (fără mască, fără transformare)', { timeout: 120_000 }, async () => {
  for (const path of LINES_PAGES) {
    await open(path, 1440, 900);
    await sleep(600);
    const split = await evaluate(`document.querySelectorAll('.reveal-title-inner').length`);
    assert.ok(split > 0, `${path}: titluri încă nedeclanșate (împărțite) sub pliu, ca testul să aibă sens`);
    await cdp.send('Emulation.setEmulatedMedia', { media: 'print' });
    try {
      await sleep(200);
      assert.equal(await evaluate(`[...document.querySelectorAll('.reveal-title-inner')].filter((l) => getComputedStyle(l).transform !== 'none').length`), 0, `${path}: rânduri translatate la tipărire`);
      assert.equal(await evaluate(`[...document.querySelectorAll('.reveal-title-mask')].filter((m) => getComputedStyle(m).overflow !== 'visible').length`), 0, `${path}: măști care taie la tipărire`);
      assert.equal(await evaluate(`[...document.querySelectorAll('[data-reveal-eyebrow]')].filter((e) => getComputedStyle(e).opacity !== '1' || getComputedStyle(e).transform !== 'none').length`), 0, `${path}: eyebrow ascuns la tipărire`);
      assert.equal(await evaluate(`(${undrawnLines})`), 0, `${path}: linii nedesenate la tipărire`);
    } finally {
      await cdp.send('Emulation.setEmulatedMedia', { media: '' });
    }
  }
});

test('f3. reduced-motion: titluri, eyebrow-uri și linii neatinse, totul vizibil', { timeout: 120_000 }, async () => {
  await cdp.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
  try {
    for (const path of LINES_PAGES) {
      await open(path, 390, 844);
      await sleep(600);
      assert.equal(await evaluate(touchedTitles), 0, `${path}: titluri atinse`);
      assert.equal(await evaluate(touchedEyebrows), 0, `${path}: eyebrow-uri atinse`);
      assert.equal(await evaluate(`(${hiddenCount})`), 0, `${path}: elemente ascunse`);
      assert.equal(await evaluate(`(${undrawnLines})`), 0, `${path}: linii nedesenate`);
      assert.equal(await evaluate(`document.getAnimations().filter((a) => a.playState === 'running').length`), 0, `${path}: animații în curs`);
    }
  } finally {
    await cdp.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }] });
  }
});

test('f4. pauză: titlurile ajung instant la text simplu, fără cadre la jumătate', { timeout: 120_000 }, async () => {
  for (const path of LINES_PAGES) {
    await open(path, 1440, 900);
    await evaluate(`document.getElementById('motion-toggle').click()`);
    await sleep(100);
    const before = await evaluate('window.__motion.midAnimation');
    await scrollThrough(250, 120);
    assert.equal((await evaluate('window.__motion.midAnimation')) - before, 0, `${path}: elemente la jumătatea unei animații după pauză`);
    assert.equal(await evaluate(touchedTitles), 0, `${path}: titluri rămase împărțite după pauză`);
    assert.equal(await evaluate(touchedEyebrows), 0, `${path}: eyebrow-uri cu stil inline după pauză`);
    assert.equal(await evaluate(`(${hiddenCount})`), 0, `${path}: elemente ascunse după pauză`);
    assert.equal(await evaluate(`(${undrawnLines})`), 0, `${path}: linii nedesenate după pauză`);
  }
});

test('f5. scroll normal: niciun titlu din viewport nu trece prin ascuns; masca nu schimbă înălțimea; fără CLS; coregrafia chiar rulează', { timeout: 180_000 }, async () => {
  for (const [w, h] of VIEWPORTS) {
    for (const path of LINES_PAGES) {
      await open(path, w, h);
      await sleep(1900); // linia din hero: delay 0,5 s + 1,1 s, plus coada expo.out
      const m0 = await evaluate('window.__motion');
      assert.deepEqual(m0.titleDips, [], `${path} @${w}: titluri din viewport împărțite (ar trece prin ascuns)`);
      assert.deepEqual(m0.dips, [], `${path} @${w}: elemente din viewport sub opacity 1`);
      if (hasHeroLine(path)) {
        assert.ok(m0.heroMax > 50 && m0.heroMax <= 100, `${path} @${w}: linia din hero pornește nedesenată (max offset ${m0.heroMax})`);
        assert.equal(m0.heroLast, 0, `${path} @${w}: linia din hero e desenată după ~1,1 s + 0,5 s`);
      }

      // Înălțimea unui titlu împărțit = înălțimea aceluiași text nesplit (clonă măsurată în același loc).
      const heights = await evaluate(`(() => {
        const out = [];
        for (const t of ${TITLES}) {
          if (!t.querySelector('.reveal-title-inner') || ${JSON.stringify(RICH_TITLES)}.includes(t.id)) continue;
          const clone = t.cloneNode(false);
          clone.textContent = t.textContent;
          clone.removeAttribute('id');
          clone.removeAttribute('aria-label');
          clone.style.cssText = t.style.cssText + ';position:absolute;visibility:hidden;width:' + t.getBoundingClientRect().width + 'px';
          t.parentElement.appendChild(clone);
          out.push([Math.round(t.getBoundingClientRect().height * 10) / 10, Math.round(clone.getBoundingClientRect().height * 10) / 10]);
          clone.remove();
        }
        return out;
      })()`);
      assert.ok(heights.length > 0, `${path} @${w}: titluri împărțite de măsurat`);
      for (const [split, plain] of heights) assert.ok(Math.abs(split - plain) <= 0.5, `${path} @${w}: înălțime ${split} (split) vs ${plain} (text simplu)`);

      // Coregrafia rulează: la derularea spre primul titlu nedeclanșat, rândurile se mișcă, linia încă așteaptă (+0,35 s).
      const target = await evaluate(`(() => {
        const t = ${TITLES}.find((x) => x.querySelector('.reveal-title-inner'));
        t.dataset.probe = '1';
        return t.getBoundingClientRect().top + scrollY - innerHeight * 0.6;
      })()`);
      await evaluate(`window.scrollTo(0, ${Math.max(0, target)})`);
      await sleep(180);
      const mid = await evaluate(`(() => {
        const t = document.querySelector('[data-probe]');
        const moving = [...t.querySelectorAll('.reveal-title-inner')].some((l) => getComputedStyle(l).transform !== 'none');
        const path = t.parentElement.querySelector('.infinite-line-path');
        return { moving, lineOffset: parseFloat(getComputedStyle(path).strokeDashoffset) };
      })()`);
      assert.equal(mid.moving, true, `${path} @${w}: rândurile nu se mișcă la 180 ms după declanșare`);
      assert.ok(mid.lineOffset >= 99, `${path} @${w}: linia a pornit înaintea întârzierii de 0,35 s (offset ${mid.lineOffset})`);

      await scrollThrough();
      const m = await evaluate('window.__motion');
      assert.deepEqual(m.regress, [], `${path} @${w}: elemente care au revenit sub opacity 1`);
      assert.equal(await evaluate(touchedTitles), 0, `${path} @${w}: după scroll titlurile revin la text simplu`);
      assert.equal(await evaluate(touchedEyebrows), 0, `${path} @${w}: eyebrow-uri cu stil inline rămas`);
      assert.equal(await evaluate(`(${hiddenCount})`), 0, `${path} @${w}: elemente ascunse după scroll`);
      assert.equal(await evaluate(`(${undrawnLines})`), 0, `${path} @${w}: linii nedesenate după scroll`);
      assert.ok(m.cls < 0.02, `${path} @${w}: CLS ${m.cls.toFixed(4)} ${shiftsOf(m)}`);
    }
  }
});

test('f6. fără JS: titluri text simplu, linia din hero se desenează din CSS, celelalte linii sunt desenate', { timeout: 120_000 }, async () => {
  await cdp.send('Emulation.setScriptExecutionDisabled', { value: true });
  try {
    for (const path of LINES_PAGES) {
      await open(path, 1440, 900);
      if (hasHeroLine(path)) {
        const anim = await cdp.send('Runtime.evaluate', { expression: `document.getAnimations().filter((a) => a.animationName && a.animationName.includes('lineDraw')).length`, returnByValue: true });
        assert.ok(anim.result.value >= 1, `${path}: animația CSS a liniei din hero pornește fără JS`);
      }
      await sleep(2000);
      const r = await cdp.send('Runtime.evaluate', {
        expression: `JSON.stringify({ touched: ${touchedTitles}, hidden: ${hiddenCount}, undrawn: ${undrawnLines}, jsMotion: document.documentElement.classList.contains('js-motion') })`,
        returnByValue: true,
      });
      assert.deepEqual(JSON.parse(r.result.value), { touched: 0, hidden: 0, undrawn: 0, jsMotion: false }, `${path}: fără JS`);
    }
  } finally {
    await cdp.send('Emulation.setScriptExecutionDisabled', { value: false });
  }
});

// ── Motion v1: imagini cu dezvăluire (E3), rânduri în cascadă (E4), banda de cifre (E5) ───────────────────────────
/** Cadre de imagine, imagini, legende, rânduri și hairline-uri care NU sunt în starea finală (întregi, vizibile). */
const incompleteMedia = `(() => {
  const q = (s) => [...document.querySelectorAll(s)];
  return {
    frames: q('[data-reveal-media]').filter((f) => getComputedStyle(f).clipPath !== 'none').length,
    images: q('[data-reveal-media] img').filter((i) => getComputedStyle(i).transform !== 'none').length,
    captions: q('[data-reveal-caption]').filter((c) => getComputedStyle(c).opacity !== '1').length,
    rows: q('[data-reveal-preset] > *').filter((r) => getComputedStyle(r).opacity !== '1' || getComputedStyle(r).transform !== 'none').length,
    hairlines: q('[data-reveal-hairline]').filter((h) => getComputedStyle(h).transform !== 'none').length,
  };
})()`;
const MEDIA_DONE = { frames: 0, images: 0, captions: 0, rows: 0, hairlines: 0 };

test('f7a. E3-E5 la tipărire, cu reduced-motion și fără JS: imagini întregi, rânduri vizibile, hairline desenat', { timeout: 180_000 }, async (t) => {
  if (!needDraftPages(t)) return;
  const pages = [...DRAFT_PAGES, '/', '/evenimente/'];
  await cdp.send('Emulation.setEmulatedMedia', { media: 'print' });
  try {
    for (const path of pages) {
      await open(path, 1440, 900);
      await sleep(500);
      assert.deepEqual(await evaluate(incompleteMedia), MEDIA_DONE, `${path}: tipărire`);
    }
  } finally {
    await cdp.send('Emulation.setEmulatedMedia', { media: '' });
  }
  await cdp.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
  try {
    for (const path of pages) {
      await open(path, 390, 844);
      await sleep(500);
      assert.deepEqual(await evaluate(incompleteMedia), MEDIA_DONE, `${path}: reduced-motion`);
    }
  } finally {
    await cdp.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }] });
  }
  await cdp.send('Emulation.setScriptExecutionDisabled', { value: true });
  try {
    for (const path of pages) {
      await open(path, 1440, 900);
      await sleep(500);
      const r = await cdp.send('Runtime.evaluate', { expression: `JSON.stringify(${incompleteMedia})`, returnByValue: true });
      assert.deepEqual(JSON.parse(r.result.value), MEDIA_DONE, `${path}: fără JS`);
    }
  } finally {
    await cdp.send('Emulation.setScriptExecutionDisabled', { value: false });
  }
});

test('f7b. E3-E5 cu pauza apăsată: la derulare totul e instant întreg, iar imaginile lazy se încarcă', { timeout: 180_000 }, async (t) => {
  if (!needDraftPages(t)) return;
  for (const path of DRAFT_PAGES) {
    await open(path, 1440, 900);
    await evaluate(`document.getElementById('motion-toggle').click()`);
    await sleep(100);
    await scrollThrough(250, 120);
    assert.deepEqual(await evaluate(incompleteMedia), MEDIA_DONE, `${path}: pauză`);
  }
});

test('f7c. E3-E5 la scroll normal: starea ascunsă există înainte, la final totul e întreg, imaginile lazy apar, CLS mic, transform pe <tr>', { timeout: 240_000 }, async (t) => {
  if (!needDraftPages(t)) return;
  for (const [w, h] of VIEWPORTS) {
    for (const path of DRAFT_PAGES) {
      await open(path, w, h);
      await sleep(700);
      const before = await evaluate(incompleteMedia);
      assert.ok(before.frames > 0 || before.rows > 0, `${path} @${w}: nimic de dezvăluit sub pliu (testul n-ar avea sens): ${JSON.stringify(before)}`);
      await scrollThrough(250, 160);
      await sleep(2200); // 1,6 s scale + coadă
      assert.deepEqual(await evaluate(incompleteMedia), MEDIA_DONE, `${path} @${w}: după scroll`);
      const broken = await evaluate(`[...document.querySelectorAll('[data-reveal-media] img')].filter((i) => !(i.complete && i.naturalWidth > 0)).length`);
      assert.equal(broken, 0, `${path} @${w}: imagini lazy neîncărcate sub clip-path`);
      const m = await evaluate('window.__motion');
      assert.deepEqual(m.regress, [], `${path} @${w}: elemente care au revenit sub opacity 1`);
      assert.ok(m.cls < 0.02, `${path} @${w}: CLS ${m.cls.toFixed(4)} ${shiftsOf(m)}`);
    }
  }
});

test('f7d. rânduri: <tr> primește transform în timpul apariției (Chromium) și ajunge la repaus', { timeout: 120_000 }, async (t) => {
  if (!needDraftPages(t) || !DRAFT_PAGES.includes('/incubare/')) return;
  await open('/incubare/', 1440, 900);
  await sleep(500);
  await evaluate(`document.querySelector('.pkg-table').scrollIntoView({ block: 'start' })`);
  await sleep(250);
  const mid = await evaluate(`[...document.querySelectorAll('.pkg-table tbody tr')].map((r) => getComputedStyle(r).transform + '|' + getComputedStyle(r).opacity)`);
  assert.ok(mid.some((s) => !s.startsWith('none|1')), `rândurile nu se animă: ${JSON.stringify(mid)}`);
  await sleep(1500);
  assert.equal(await evaluate(`[...document.querySelectorAll('.pkg-table tbody tr')].filter((r) => getComputedStyle(r).transform !== 'none' || getComputedStyle(r).opacity !== '1').length`), 0);
});

// ── Motion v1: parallax pe hero (E6) și bara de ancore cu secțiunea activă (E7) ────────────────────────────────────
const HERO_IMG = `document.querySelector('header [data-parallax] img')`;
/** Deplasarea Y a imaginii din hero, în % din înălțimea ei (din matricea computed), și scale-ul. */
const heroShift = `(() => {
  const img = ${HERO_IMG};
  const t = getComputedStyle(img).transform;
  if (t === 'none') return { none: true };
  const m = t.match(/matrix\\(([^)]+)\\)/)[1].split(',').map(Number);
  return { none: false, scale: m[0], percent: (m[5] / img.offsetHeight) * 100 };
})()`;
/** Elementul LCP al paginii (tag + dacă e imaginea din hero). */
const lcpInfo = `new Promise((resolve) => {
  new PerformanceObserver((list) => {
    resolve(list.getEntries().map((e) => {
      const cs = e.element ? getComputedStyle(e.element) : null;
      return {
        tag: e.element?.tagName,
        inHero: !!e.element?.closest('header'),
        t: Math.round(e.startTime),
        hidden: cs ? cs.opacity !== '1' || cs.visibility !== 'visible' || cs.clipPath !== 'none' : null,
      };
    }));
  }).observe({ type: 'largest-contentful-paint', buffered: true });
})`;
const barState = `(() => ({
  current: document.querySelectorAll('[data-anchor-bar] [aria-current]').length,
  indicator: document.querySelectorAll('.anchor-indicator').length,
  broken: [...document.querySelectorAll('[data-anchor-bar] a')].filter((a) => !document.getElementById(a.hash.slice(1))).length,
  links: document.querySelectorAll('[data-anchor-bar] a').length,
}))()`;

test('f8a. E6-E7 la tipărire, cu reduced-motion și fără JS: imaginea din hero fără transform, bara fără aria-current din JS, linkuri funcționale', { timeout: 180_000 }, async (t) => {
  if (!needDraftPages(t)) return;
  const check = async (label, evalFn) => {
    for (const path of DRAFT_PAGES) {
      await open(path, 1440, 900);
      await sleep(500);
      const shift = await evalFn(heroShift);
      assert.equal(shift.none, true, `${path}: ${label}: imaginea hero are transform`);
      if (path === '/spatii/') {
        const bar = await evalFn(barState);
        assert.equal(bar.current, 0, `${path}: ${label}: aria-current setat`);
        // La tipărire scriptul rulează doar bara (informație de stare), deci indicatorul poate exista; fără JS nu.
        if (label === 'fără JS') assert.equal(bar.indicator, 0, `${path}: ${label}: indicator`);
        assert.equal(bar.broken, 0, `${path}: ${label}: link către id inexistent`);
        assert.ok(bar.links > 0);
      }
    }
  };
  await cdp.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
  try {
    // La reduced-motion starea barei se actualizează totuși (informație), fără indicator animat; aici doar hero.
    for (const path of DRAFT_PAGES) {
      await open(path, 1440, 900);
      await sleep(500);
      assert.equal((await evaluate(heroShift)).none, true, `${path}: reduced-motion: imaginea hero are transform`);
      await evaluate('window.scrollTo(0, 400)');
      await sleep(600);
      assert.equal((await evaluate(heroShift)).none, true, `${path}: reduced-motion, după scroll`);
    }
  } finally {
    await cdp.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }] });
  }
  await cdp.send('Emulation.setEmulatedMedia', { media: 'print' });
  try {
    await check('tipărire', evaluate);
  } finally {
    await cdp.send('Emulation.setEmulatedMedia', { media: '' });
  }
  await cdp.send('Emulation.setScriptExecutionDisabled', { value: true });
  try {
    await check('fără JS', async (expr) => JSON.parse((await cdp.send('Runtime.evaluate', { expression: `JSON.stringify(${expr})`, returnByValue: true })).result.value));
  } finally {
    await cdp.send('Emulation.setScriptExecutionDisabled', { value: false });
  }
});

test('f8b. E6 la scroll: imaginea din hero e candidat LCP, imaginea se mișcă între 0 și 8% (4% sub 640 px), fără CLS; pauza o oprește', { timeout: 240_000 }, async (t) => {
  if (!needDraftPages(t)) return;
  for (const [w, h, max] of [[1440, 900, 8], [390, 844, 4]]) {
    for (const path of DRAFT_PAGES) {
      // Parallax-ul nu trebuie să întârzie sau să ascundă conținutul din hero. Se măsoară ce contează pentru LCP:
      // candidatul FINAL e un element din hero (imaginea SAU H1-ul), raportat sub 2,5 s și fără opacity < 1 /
      // visibility / clip-path ascunse. Nu cerem ca tocmai imaginea să fie LCP: browserul atribuie uneori LCP-ul
      // H1-ului când imaginea (servită de pe disc) e raportată mai târziu, fără nicio pierdere de timp LCP; asertul
      // pe imagine pica ~1 din 4 rulări, la fel și fără scale-ul parallax.
      await open(path, w, h);
      await sleep(2000);
      const lcp = await evaluate(lcpInfo);
      const finalEntry = lcp[lcp.length - 1];
      // Pe ecran îngust candidatul final poate fi și paragraful din hero (imaginea e sub text): contează doar `header`.
      assert.ok(finalEntry?.inHero, `${path} @${w}: LCP-ul final nu e din hero: ${JSON.stringify(lcp)}`);
      assert.ok(finalEntry.t < 2500, `${path} @${w}: LCP ${finalEntry.t} ms: ${JSON.stringify(lcp)}`);
      assert.equal(finalEntry.hidden, false, `${path} @${w}: elementul LCP e ascuns: ${JSON.stringify(lcp)}`);
      assert.equal(await evaluate(`getComputedStyle(${HERO_IMG}).opacity + getComputedStyle(${HERO_IMG}).visibility`), '1visible', `${path} @${w}: imaginea hero ascunsă`);
      const start = await evaluate(heroShift);
      assert.equal(start.none, false, `${path} @${w}: fără scale static`);
      assert.ok(Math.abs(start.scale - 1.1) < 0.001 && Math.abs(start.percent) < 0.5, `${path} @${w}: stare inițială ${JSON.stringify(start)}`);
      const headerBottom = await evaluate(`document.querySelector('[data-parallax]').closest('header').getBoundingClientRect().bottom + window.scrollY`);
      await evaluate(`window.scrollTo(0, ${Math.round(headerBottom / 2)})`);
      await sleep(1500);
      const mid = await evaluate(heroShift);
      assert.ok(mid.percent > 0.3 && mid.percent < max, `${path} @${w}: la mijloc ${JSON.stringify(mid)}`);
      await evaluate(`window.scrollTo(0, ${Math.round(headerBottom)})`);
      await sleep(1500);
      const end = await evaluate(heroShift);
      assert.ok(end.percent > max - 0.5 && end.percent <= max + 0.01, `${path} @${w}: la final ${JSON.stringify(end)}`);
      const m = await evaluate('window.__motion');
      assert.ok(m.cls < 0.02, `${path} @${w}: CLS ${m.cls.toFixed(4)} ${shiftsOf(m)}`);
    }
  }
  await open(DRAFT_PAGES[0], 1440, 900);
  await evaluate(`document.getElementById('motion-toggle').click()`);
  await sleep(200);
  await evaluate('window.scrollTo(0, 500)');
  await sleep(1500);
  assert.ok(Math.abs((await evaluate(heroShift)).percent) < 0.01, 'pauză: imaginea trebuie să rămână la 0');
});

test('f8d. titlul cu <br> ascuns (#form-title, Acasă) are aceeași înălțime înainte și după apariție la 360-1440 px, fără CLS la scroll lent la 390', { timeout: 240_000 }, async () => {
  const titleBox = `(() => { const t = document.getElementById('form-title'); return { h: t.getBoundingClientRect().height, lines: t.querySelectorAll('.reveal-title-inner').length, done: t.style.opacity === '' && t.querySelectorAll('.reveal-title-inner').length === 0 }; })()`;
  for (const w of CI_SCOPE ? [390, 1440] : [360, 390, 430, 600, 1440]) {
    await open('/', w, 900);
    await sleep(800);
    const before = await evaluate(titleBox); // titlu încă nedeclanșat (sub pliu): învelit în mască, ascuns sub ea
    assert.ok(before.lines > 0, `@${w}: titlul trebuie să fie învelit înainte de declanșare`);
    const top = await evaluate(`document.getElementById('form-title').getBoundingClientRect().top + window.scrollY`);
    await evaluate(`window.scrollTo(0, ${Math.round(top - 500)})`);
    await sleep(350);
    const mid = await evaluate(titleBox); // în timpul animației
    await sleep(2300);
    const after = await evaluate(titleBox);
    assert.equal(after.lines, 0, `@${w}: învelișul titlului nu s-a desfăcut`);
    assert.ok(Math.abs(before.h - mid.h) <= 0.5, `@${w}: înălțimea titlului în timpul animației ${before.h} -> ${mid.h}`);
    assert.ok(Math.abs(before.h - after.h) <= 0.5, `@${w}: înălțimea titlului s-a schimbat ${before.h} -> ${after.h}`);
    assert.equal(await evaluate(`getComputedStyle(document.getElementById('form-title')).opacity`), '1', `@${w}: titlul rămas ascuns`);
  }
  await open('/', 390, 844);
  await sleep(800);
  const total = await evaluate('document.documentElement.scrollHeight');
  for (let y = 0; y < total; y += 120) {
    await evaluate(`window.scrollTo(0, ${y})`);
    await sleep(60);
  }
  await sleep(1500);
  const m = await evaluate('window.__motion');
  assert.ok(m.cls <= 0.01, `Acasă @390: CLS la scroll lent ${m.cls.toFixed(4)} ${shiftsOf(m)}`);
});

test('f8g. fonturile sosesc târziu (1,2 s): schimbul Barlow nu mută pagina (CLS ≤ 0,01) pe Acasă și Evenimente, RO/EN, 390 și 1440', { timeout: 240_000 }, async () => {
  fontDelayMs = 1200;
  try {
    for (const path of ['/', '/en/', '/evenimente/', '/en/events/']) {
      for (const w of [390, 1440]) {
        await open(path, w, 900);
        await sleep(500);
        const m = await evaluate('window.__motion');
        assert.ok(m.cls <= 0.01, `${path} @${w}: CLS la schimbul de font ${m.cls.toFixed(4)} ${shiftsOf(m)}`);
      }
    }
  } finally {
    fontDelayMs = 0;
  }
});

test('f8f. focusul dintr-un titlu învelit (link în h2) se păstrează la desfacerea învelișului, fără scroll', { timeout: 120_000 }, async () => {
  await open('/', 1440, 900);
  await sleep(800);
  // primul titlu încă învelit: îi punem un link, îl focusăm fără scroll, apoi îl lăsăm să se deruleze în vedere
  const setup = await evaluate(`(() => {
    const t = [...document.querySelectorAll('[data-reveal-lines]')].find((h) => h.querySelector('.reveal-title-mask'));
    if (!t) return null;
    const a = document.createElement('a');
    a.href = '#focus-probe';
    a.id = 'focus-probe';
    a.textContent = 'probă';
    t.querySelector('.reveal-title-inner').append(a);
    a.focus({ preventScroll: true });
    return { id: t.id, top: t.getBoundingClientRect().top + window.scrollY, focused: document.activeElement === a };
  })()`);
  assert.ok(setup, 'niciun titlu învelit pe Acasă');
  assert.equal(setup.focused, true, 'linkul de probă nu a primit focus');
  await evaluate(`window.scrollTo(0, ${Math.round(setup.top - 500)})`);
  await sleep(2800);
  const state = await evaluate(`(() => {
    const a = document.getElementById('focus-probe');
    const t = a.closest('[data-reveal-lines]');
    return { unwrapped: !t.querySelector('.reveal-title-mask'), active: document.activeElement === a, y: window.scrollY };
  })()`);
  assert.equal(state.unwrapped, true, 'învelișul nu s-a desfăcut');
  assert.equal(state.active, true, 'focusul s-a pierdut la desfacerea învelișului');
  await sleep(500);
  assert.ok(Math.abs((await evaluate('window.scrollY')) - state.y) <= 1, 'restaurarea focusului a derulat pagina');
});

test('f8e. tipărire după derularea parțială: imaginile E3 încă neapărute și hero-ul nu rămân mărite sau tăiate', { timeout: 120_000 }, async (t) => {
  if (!needDraftPages(t)) return;
  for (const path of DRAFT_PAGES) {
    await open(path, 1440, 900);
    await sleep(600);
    await evaluate('window.scrollTo(0, 600)');
    await sleep(1200);
    await cdp.send('Emulation.setEmulatedMedia', { media: 'print' });
    try {
      await sleep(200);
      const bad = await evaluate(`[...document.querySelectorAll('[data-reveal-media], [data-reveal-media] img, [data-parallax] img')].filter((e) => { const cs = getComputedStyle(e); return cs.transform !== 'none' || cs.clipPath !== 'none'; }).length`);
      assert.equal(bad, 0, `${path}: elemente cu transform/clip-path la tipărire`);
    } finally {
      await cdp.send('Emulation.setEmulatedMedia', { media: '' });
    }
  }
});

test('f9a. reload cu pagina deja derulată: fără excepții, js-motion prezent, exact un aria-current (bara de ancore)', { timeout: 180_000 }, async (t) => {
  if (!needDraftPages(t)) return;
  const paths = ['/spatii/', '/en/spaces/'].filter((p) => existsSync(join(DIST, p, 'index.html')));
  assert.ok(paths.length > 0);
  for (const path of paths) {
    await open(path, 1440, 900);
    await evaluate('window.scrollTo(0, 4000)');
    await sleep(800);
    const loaded = cdp.once('Page.loadEventFired');
    await cdp.send('Page.reload');
    await loaded;
    await sleep(2000);
    assert.deepEqual(await evaluate('window.__motion.errors'), [], `${path}: excepții la reload derulat`);
    assert.equal(await evaluate(`document.documentElement.classList.contains('js-motion')`), true, `${path}: js-motion lipsește după reload`);
    assert.equal(await evaluate(`document.querySelectorAll('[data-anchor-bar] [aria-current]').length`), 1, `${path}: aria-current după reload`);
  }
});

test('f9b. numele accesibil al titlurilor învelite = textul întreg (rândurile separate prin spațiu), fără aria-label pus de noi (390 și 1440)', { timeout: 240_000 }, async () => {
  await cdp.send('Accessibility.enable');
  const pages = ['/', '/en/', ...DRAFT_PAGES, ...['/en/incubation/', '/en/spaces/'].filter((p) => existsSync(join(DIST, p, 'index.html')))];
  let checked = 0;
  for (const w of CI_SCOPE ? [1440] : [390, 1440]) {
    for (const path of pages) {
      await open(path, w, 900);
      await sleep(500);
      const count = await evaluate(`document.querySelectorAll('[data-reveal-lines]').length`);
      for (let i = 0; i < count; i++) {
        const info = await evaluate(`(() => { const t = document.querySelectorAll('[data-reveal-lines]')[${i}]; return { wrapped: !!t.querySelector('.reveal-title-mask'), label: t.getAttribute('aria-label'), text: t.innerText.replace(/\\s+/g, ' ').trim() }; })()`);
        assert.equal(info.label, null, `${path} @${w} #${i}: aria-label pe titlu`);
        if (!info.wrapped) continue; // deja în viewport: neatins
        const obj = await cdp.send('Runtime.evaluate', { expression: `document.querySelectorAll('[data-reveal-lines]')[${i}]` });
        const tree = await cdp.send('Accessibility.getPartialAXTree', { objectId: obj.result.objectId, fetchRelatives: false });
        const node = tree.nodes[0];
        assert.equal(node?.role?.value, 'heading', `${path} @${w} #${i}: rol`);
        assert.equal(String(node?.name?.value ?? '').replace(/\s+/g, ' ').trim(), info.text, `${path} @${w} #${i}: nume accesibil`);
        checked++;
      }
    }
  }
  assert.ok(checked >= 8, `prea puține titluri verificate: ${checked}`);
});

test('f8c. E7: aria-current urmărește secțiunea (exact un link), indicatorul stă sub el, pe 390 px linkul activ e vizibil și pagina nu sare', { timeout: 240_000 }, async (t) => {
  if (!needDraftPages(t) || !DRAFT_PAGES.includes('/spatii/')) return;
  const active = `(() => {
    const cur = [...document.querySelectorAll('[data-anchor-bar] [aria-current]')];
    const ul = document.querySelector('[data-anchor-bar] ul');
    const ind = document.querySelector('.anchor-indicator')?.getBoundingClientRect();
    const r = cur[0]?.getBoundingClientRect();
    const u = ul.getBoundingClientRect();
    return { n: cur.length, href: cur[0]?.getAttribute('href'), value: cur[0]?.getAttribute('aria-current'),
      visible: r ? r.left >= u.left - 1 && r.right <= u.right + 1 : null,
      indicatorOk: r && ind ? Math.abs(ind.left - r.left) < 2 && Math.abs(ind.width - r.width) < 2 : null };
  })()`;
  for (const [w, h] of [[1440, 900], [390, 844]]) {
    await open('/spatii/', w, h);
    await sleep(500);
    assert.equal((await evaluate(active)).n, 0, `@${w}: înainte de prima secțiune nu e nimic activ`);
    const ids = await evaluate(`[...document.querySelectorAll('[data-anchor-bar] a')].map((a) => a.hash.slice(1))`);
    for (const id of [ids[0], ids.at(-1)]) {
      await evaluate(`document.getElementById('${id}').scrollIntoView({ block: 'start' })`);
      await sleep(1300);
      const a = await evaluate(active);
      const dbg = await evaluate(`JSON.stringify({ y: scrollY, top: document.getElementById('${id}').getBoundingClientRect().top, vh: innerHeight, h: document.documentElement.scrollHeight })`);
      assert.equal(a.n, 1, `@${w} #${id}: exact un link activ ${dbg}`);
      assert.equal(a.href, `#${id}`, `@${w} #${id}: linkul activ`);
      assert.equal(a.value, 'location');
      assert.equal(a.visible, true, `@${w} #${id}: linkul activ nu e vizibil în listă`);
      assert.equal(a.indicatorOk, true, `@${w} #${id}: indicatorul nu e sub linkul activ`);
      const y1 = await evaluate('window.scrollY');
      await sleep(800);
      assert.equal(await evaluate('window.scrollY'), y1, `@${w} #${id}: pagina a sărit`);
    }
  }
});

// ── Motion v1.1: WhatIsAI17, MassStudio și Timeline1906 pe sistemul comun (data-reveal-grow pe linia de progres) ──
const HOME_PAGES = ['/', '/en/'];
const HOME_VIEWPORTS = CI_SCOPE ? [[1440, 900]] : [[390, 844], [1440, 900]];
/** Linia de progres a timeline-ului e desenată: nicio transformare sau matricea identitate (scaleX 1). */
const progressDrawn = `(() => { const p = document.getElementById('timeline-progress'); const tr = getComputedStyle(p).transform; return p !== null && (tr === 'none' || tr === 'matrix(1, 0, 0, 1, 0, 0)'); })()`;
const MIGRATED = '#proiect, #echipa, #poveste';
const migratedHidden = `[...document.querySelectorAll('${MIGRATED.split(', ').map((s) => `${s} [data-reveal],${s} [data-reveal-item],${s} [data-reveal-eyebrow]`).join(',')}')].filter((e) => getComputedStyle(e).opacity !== '1').length`;

test('g1. Acasă: linia de progres 1906 e desenată la tipărire, cu reduced-motion și fără JS (RO/EN, 390 și 1440)', { timeout: 240_000 }, async () => {
  await cdp.send('Emulation.setEmulatedMedia', { media: 'print' });
  try {
    for (const path of HOME_PAGES) {
      for (const [w, h] of HOME_VIEWPORTS) {
        await open(path, w, h);
        await sleep(400);
        assert.equal(await evaluate(progressDrawn), true, `${path} @${w}: tipărire`);
      }
    }
  } finally {
    await cdp.send('Emulation.setEmulatedMedia', { media: '' });
  }
  await cdp.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
  try {
    for (const path of HOME_PAGES) {
      for (const [w, h] of HOME_VIEWPORTS) {
        await open(path, w, h);
        await sleep(400);
        assert.equal(await evaluate(progressDrawn), true, `${path} @${w}: reduced-motion`);
        assert.equal(await evaluate(`(${migratedHidden})`), 0, `${path} @${w}: secțiuni migrate ascunse la reduced-motion`);
      }
    }
  } finally {
    await cdp.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }] });
  }
  await cdp.send('Emulation.setScriptExecutionDisabled', { value: true });
  try {
    for (const path of HOME_PAGES) {
      for (const [w, h] of HOME_VIEWPORTS) {
        await open(path, w, h);
        await sleep(400);
        const r = await cdp.send('Runtime.evaluate', { expression: `JSON.stringify([${progressDrawn}, ${migratedHidden}])`, returnByValue: true });
        assert.deepEqual(JSON.parse(r.result.value), [true, 0], `${path} @${w}: fără JS`);
      }
    }
  } finally {
    await cdp.send('Emulation.setScriptExecutionDisabled', { value: false });
  }
});

test('g2. Acasă: cu pauza apăsată înainte de scroll, secțiunile migrate sunt vizibile la sosire, fără elemente la jumătate (RO/EN, 390 și 1440)', { timeout: 300_000 }, async () => {
  for (const path of HOME_PAGES) {
    for (const [w, h] of HOME_VIEWPORTS) {
      await open(path, w, h);
      await evaluate(`document.getElementById('motion-toggle').click()`);
      await sleep(100);
      assert.equal(await evaluate(`document.documentElement.classList.contains('motion-paused')`), true, `${path} @${w}: pauza activă`);
      const before = await evaluate('window.__motion.midAnimation');
      await scrollThrough(250, 120);
      const after = await evaluate('window.__motion.midAnimation');
      assert.equal(after - before, 0, `${path} @${w}: elemente la jumătatea unei animații după pauză`);
      assert.equal(await evaluate(`(${migratedHidden})`), 0, `${path} @${w}: secțiuni migrate ascunse după pauză`);
      assert.equal(await evaluate(progressDrawn), true, `${path} @${w}: linia de progres nedesenată după pauză`);
    }
  }
});

test('g3. Acasă la scroll normal: linia de progres ajunge la scaleX 1 și secțiunile migrate la opacity 1 (RO, 1440)', { timeout: 180_000 }, async () => {
  await open('/', 1440, 900);
  await scrollThrough(250, 150);
  assert.equal(await evaluate(progressDrawn), true, 'linia de progres după scroll');
  assert.equal(await evaluate(`(${migratedHidden})`), 0, 'secțiuni migrate ascunse după scroll');
});

// ── Motion v1.1 (T1b): Spații (#spatii) și Jurnal (#jurnal) pe sistemul comun ──
const SJ = '#spatii, #jurnal';
const sjHidden = `[...document.querySelectorAll('${SJ.split(', ').map((s) => `${s} [data-reveal],${s} [data-reveal-item],${s} [data-reveal-eyebrow]`).join(',')}')].filter((e) => getComputedStyle(e).opacity !== '1').length`;
/** Blocurile migrate există (3 + antetul) și nu mai poartă clasele vechi. */
const sjCount = `[...document.querySelectorAll('#spatii [data-reveal], #jurnal [data-reveal]')].length`;

test('h1. Spații și Jurnal: vizibile la tipărire, cu reduced-motion și fără JS (RO/EN, 390 și 1440)', { timeout: 300_000 }, async () => {
  const check = async (label) => {
    for (const path of HOME_PAGES) {
      for (const [w, h] of HOME_VIEWPORTS) {
        await open(path, w, h);
        await sleep(300);
        const r = await cdp.send('Runtime.evaluate', { expression: `JSON.stringify([${sjCount}, ${sjHidden}, document.querySelectorAll('.reveal-s,.reveal-j').length])`, returnByValue: true });
        assert.deepEqual(JSON.parse(r.result.value), [6, 0, 0], `${path} @${w}: ${label}`);
      }
    }
  };
  await cdp.send('Emulation.setEmulatedMedia', { media: 'print' });
  try { await check('tipărire'); } finally { await cdp.send('Emulation.setEmulatedMedia', { media: '' }); }
  await cdp.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
  try { await check('reduced-motion'); } finally { await cdp.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }] }); }
  await cdp.send('Emulation.setScriptExecutionDisabled', { value: true });
  try { await check('fără JS'); } finally { await cdp.send('Emulation.setScriptExecutionDisabled', { value: false }); }
});

test('h2. Spații și Jurnal: cu pauza apăsată înainte de scroll sunt complet vizibile la sosire, fără elemente la jumătate (RO/EN, 390 și 1440)', { timeout: 300_000 }, async () => {
  for (const path of HOME_PAGES) {
    for (const [w, h] of HOME_VIEWPORTS) {
      await open(path, w, h);
      await evaluate(`document.getElementById('motion-toggle').click()`);
      await sleep(100);
      assert.equal(await evaluate(`document.documentElement.classList.contains('motion-paused')`), true, `${path} @${w}: pauza activă`);
      for (const id of ['spatii', 'jurnal']) {
        await evaluate(`document.getElementById('${id}').scrollIntoView()`);
        await sleep(250);
        assert.equal(await evaluate(`[...document.querySelectorAll('#${id} [data-reveal],#${id} [data-reveal-item],#${id} [data-reveal-eyebrow]')].filter((e) => e.getBoundingClientRect().top < innerHeight * 0.85 && getComputedStyle(e).opacity !== '1').length`), 0, `${path} @${w} #${id}: elemente din viewport ascunse după pauză`);
      }
      const before = await evaluate('window.__motion.midAnimation');
      await scrollThrough(250, 100);
      assert.equal((await evaluate('window.__motion.midAnimation')) - before, 0, `${path} @${w}: elemente la jumătate după pauză`);
    }
  }
});

test('h3. Spații și Jurnal la scroll lent: nimic din viewport nu trece prin ascuns, blocurile ajung la 1, CLS ≤ 0,01 (RO/EN, 390 și 1440)', { timeout: 300_000 }, async () => {
  for (const path of HOME_PAGES) {
    for (const [w, h] of HOME_VIEWPORTS) {
      await open(path, w, h);
      await sleep(400);
      assert.equal(await evaluate(`document.documentElement.classList.contains('js-motion')`), true, `${path} @${w}: js-motion`);
      await scrollThrough(200, 150);
      const m = await evaluate('window.__motion');
      assert.deepEqual(m.dips, [], `${path} @${w}: elemente din viewport sub opacity 1 la sosire`);
      assert.deepEqual(m.regress, [], `${path} @${w}: elemente care au revenit sub opacity 1`);
      assert.equal(await evaluate(`(${sjHidden})`), 0, `${path} @${w}: Spații/Jurnal ascunse după scroll`);
      assert.ok(m.cls <= 0.01, `${path} @${w}: CLS ${m.cls.toFixed(4)} ${shiftsOf(m)}`);
    }
  }
});

test('h4. Spații: taburile comută (Supantă, apoi Mansardă, apoi Parter), panoul activ se vede, celelalte sunt ascunse (RO/EN, 390 și 1440)', { timeout: 240_000 }, async () => {
  const state = `JSON.stringify(['parter', 'supanta', 'mansarda'].map((f) => { const p = document.getElementById('panel-' + f); const cs = getComputedStyle(p); return [f, cs.display !== 'none' && cs.opacity === '1' && p.getBoundingClientRect().height > 0]; }))`;
  for (const path of HOME_PAGES) {
    for (const [w, h] of HOME_VIEWPORTS) {
      await open(path, w, h);
      await evaluate(`document.getElementById('spatii').scrollIntoView()`);
      await sleep(1500);
      const get = async () => Object.fromEntries(JSON.parse(await evaluate(state)));
      assert.deepEqual(await get(), { parter: true, supanta: false, mansarda: false }, `${path} @${w}: stare inițială`);
      for (const [floor, expected] of [['supanta', { parter: false, supanta: true, mansarda: false }], ['mansarda', { parter: false, supanta: false, mansarda: true }], ['parter', { parter: true, supanta: false, mansarda: false }]]) {
        await evaluate(`document.getElementById('tab-${floor}').click()`);
        await sleep(600);
        assert.deepEqual(await get(), expected, `${path} @${w}: după click pe ${floor}`);
        assert.equal(await evaluate(`document.getElementById('tab-${floor}').getAttribute('aria-selected')`), 'true', `${path} @${w}: aria-selected ${floor}`);
      }
    }
  }
});

// ── Motion v1.1 (T2): butonul de pauză oprește TOATĂ mișcarea automată de pe Acasă ──
// Instantaneu al stării vizuale: tot ce e în viewport + rotatoarele, contoarele și liniile din toată pagina
// (opacity, transform, stroke-dashoffset, clip-path, src/currentSrc la imagini, textul contoarelor) și animațiile
// Web Animations / tranziții CSS în rulare (fără intrarea textului din hero, `.hero-enter`, care durează sub 3 s).
const SNAPSHOT = `(() => {
  const always = '[data-dynamic-img],.floor-slide,.journal-slide,.journal-dot,.hero-slide,.stat-number,#journal-current,.infinite-line-path';
  const state = [];
  [...document.querySelectorAll('*')].forEach((el, i) => {
    const r = el.getBoundingClientRect();
    const inView = r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth;
    if (!inView && !el.matches(always)) return;
    const cs = getComputedStyle(el);
    const row = [i, el.tagName, cs.opacity, cs.transform, cs.strokeDashoffset, cs.clipPath];
    if (el instanceof HTMLImageElement) row.push(el.currentSrc, el.getAttribute('src'));
    if (el.matches('.stat-number,#journal-current')) row.push(el.textContent);
    state.push(row.join('|'));
  });
  const label = (a) => {
    const t = a.effect && a.effect.target;
    return (a.animationName || a.transitionProperty || a.constructor.name) + '@' + (t ? t.tagName + '.' + String(t.className && t.className.baseVal !== undefined ? t.className.baseVal : t.className).slice(0, 40) : '?');
  };
  const running = document.getAnimations()
    .filter((a) => a.playState === 'running' && !(a.effect && a.effect.target && a.effect.target.closest && a.effect.target.closest('.hero-enter')))
    .map(label);
  return { state, running };
})()`;

const togglePause = () => evaluate(`document.getElementById('motion-toggle').click()`);
const pausedAttr = () => evaluate(`document.getElementById('motion-toggle').getAttribute('aria-pressed')`);

/** Stare identică la t0 și după 7 s (mai lung decât rotatoarele de 2,2 / 2,8 / 3,8 / 6 s și un ciclu de slideshow) + zero animații în rulare. */
async function assertFrozen(label, waitMs = 7000) {
  const a = await evaluate(SNAPSHOT);
  assert.deepEqual(a.running, [], `${label}: animații în rulare la t0`);
  await sleep(waitMs);
  const b = await evaluate(SNAPSHOT);
  assert.deepEqual(b.running, [], `${label}: animații în rulare după ${waitMs} ms`);
  const diff = a.state.filter((row, i) => row !== b.state[i]).slice(0, 5);
  assert.equal(a.state.length, b.state.length, `${label}: numărul de elemente măsurate s-a schimbat`);
  assert.deepEqual(diff, [], `${label}: stare vizuală schimbată în pauză`);
  assert.ok(a.state.length > 50, `${label}: instantaneu prea mic (${a.state.length})`);
  return a;
}

test('i1. pauza în mijlocul paginii oprește tot (rotatoare, hero, contoare, linii), iar la reluare mișcarea revine (RO/EN, 390 și 1440)', { timeout: 600_000 }, async () => {
  for (const path of HOME_PAGES) {
    for (const [w, h] of HOME_VIEWPORTS) {
      const label = `${path} @${w}`;
      await open(path, w, h);
      await sleep(2500);
      await evaluate(`window.scrollTo(0, Math.round(document.documentElement.scrollHeight / 2))`);
      await sleep(2500);
      await togglePause();
      assert.equal(await pausedAttr(), 'true', `${label}: aria-pressed după click`);
      await sleep(250);
      const paused = await assertFrozen(label);
      // Discriminare: fără pauză, aceeași pagină se schimbă (rotatoarele avansează), deci testul nu trece degeaba.
      await togglePause();
      assert.equal(await pausedAttr(), 'false', `${label}: aria-pressed după reluare`);
      await sleep(7000);
      const resumed = await evaluate(SNAPSHOT);
      assert.notDeepEqual(resumed.state, paused.state, `${label}: după reluare nimic nu s-a mișcat (testul nu discriminează)`);
    }
  }
});

test('i2. pauza apăsată sus, în mijlocul unui crossfade din hero, îngheață slideshow-ul (RO/EN, 390 și 1440)', { timeout: 600_000 }, async () => {
  for (const path of HOME_PAGES) {
    for (const [w, h] of HOME_VIEWPORTS) {
      const label = `${path} @${w}`;
      await open(path, w, h);
      // Așteaptă un slide între 0,15 și 0,85 (crossfade-ul de 1,4 s) și apasă pauza chiar atunci.
      const caught = await evaluate(`new Promise((resolve) => {
        let n = 0;
        const step = () => {
          const mid = [...document.querySelectorAll('.hero-slide')].some((s) => { const o = Number(getComputedStyle(s).opacity); return o > 0.15 && o < 0.85; });
          if (mid) { document.getElementById('motion-toggle').click(); resolve(true); return; }
          if (++n > 1200) { resolve(false); return; }
          requestAnimationFrame(step);
        };
        step();
      })`);
      assert.equal(caught, true, `${label}: nu a apărut niciun crossfade în hero în 20 s`);
      await sleep(250);
      await assertFrozen(label);
    }
  }
});

test('i3. pauza apăsată în mijlocul unei apariții: elementul ajunge la 1 instant și rămâne, tot ce e în viewport e îngheț (RO/EN, 390 și 1440)', { timeout: 600_000 }, async () => {
  for (const path of HOME_PAGES) {
    for (const [w, h] of HOME_VIEWPORTS) {
      const label = `${path} @${w}`;
      await open(path, w, h);
      await sleep(1500);
      const caught = await evaluate(`new Promise((resolve) => {
        let n = 0;
        const step = () => {
          const mid = [...document.querySelectorAll('${ALL_REVEAL}')].find((e) => {
            const o = Number(getComputedStyle(e).opacity);
            const r = e.getBoundingClientRect();
            return o > 0.1 && o < 0.9 && r.bottom > 0 && r.top < innerHeight;
          });
          if (mid) {
            mid.setAttribute('data-test-mid', '');
            document.getElementById('motion-toggle').click();
            resolve(mid.tagName + '.' + String(mid.className).slice(0, 40));
            return;
          }
          if (++n > 900) { resolve(null); return; }
          window.scrollBy(0, 14);
          requestAnimationFrame(step);
        };
        step();
      })`);
      assert.notEqual(caught, null, `${label}: nu a fost prins niciun element la jumătatea unei apariții`);
      // Derularea de mai sus (interacțiunea utilizatorului) a pornit tranziții UI ale NavBar (0,35 s și 0,8 s), care nu țin de pauză.
      await sleep(250);
      assert.equal(await evaluate(`getComputedStyle(document.querySelector('[data-test-mid]')).opacity`), '1', `${label}: ${caught} nu a ajuns la opacity 1 după pauză`);
      assert.equal(await evaluate(`[...document.querySelectorAll('${ALL_REVEAL}')].filter((e) => { const r = e.getBoundingClientRect(); return r.bottom > 0 && r.top < innerHeight && getComputedStyle(e).opacity !== '1'; }).length`), 0, `${label}: elemente din viewport sub opacity 1 după pauză`);
      await sleep(1000);
      await assertFrozen(label);
      assert.equal(await evaluate(`getComputedStyle(document.querySelector('[data-test-mid]')).opacity`), '1', `${label}: ${caught} a revenit sub 1`);
    }
  }
});

test('i4. contoarele StatsBar: pauza în mijlocul numărătorii sare la valoarea finală; pauza activă la sosire nu numără; reduced-motion și fără JS au valoarea finală în HTML (RO/EN, 390 și 1440)', { timeout: 600_000 }, async () => {
  const counters = `[...document.querySelectorAll('.stat-number')].map((n) => n.textContent)`;
  for (const path of HOME_PAGES) {
    for (const [w, h] of HOME_VIEWPORTS) {
      const label = `${path} @${w}`;
      // 1. Valorile finale = HTML-ul randat pe server (nimic nu le-a atins încă).
      await open(path, w, h);
      const finals = await evaluate(counters);
      assert.equal(finals.length, 6, `${label}: 6 contoare`);
      assert.ok(finals.every((t) => /\d/.test(t) && t.trim() !== '0'), `${label}: valori finale în HTML: ${finals.join(',')}`);
      // 2. Pauză în mijlocul numărătorii.
      const caught = await evaluate(`new Promise((resolve) => {
        const nums = [...document.querySelectorAll('.stat-number:not([data-fixed])')];
        const finals = nums.map((n) => n.textContent);
        nums[0].scrollIntoView({ block: 'center' });
        let n = 0;
        const step = () => {
          if (nums.some((el, i) => el.textContent !== finals[i])) { document.getElementById('motion-toggle').click(); resolve(true); return; }
          if (++n > 300) { resolve(false); return; }
          requestAnimationFrame(step);
        };
        step();
      })`);
      assert.equal(caught, true, `${label}: numărătoarea nu a pornit la derulare (testul nu discriminează)`);
      await sleep(100);
      assert.deepEqual(await evaluate(counters), finals, `${label}: contoarele nu au sărit la valoarea finală după pauză`);
      await sleep(2500);
      assert.deepEqual(await evaluate(counters), finals, `${label}: contoarele s-au mișcat după pauză`);
      // 3. Pauză activă înainte de sosire: fără numărătoare, direct valoarea finală.
      await open(path, w, h);
      await togglePause();
      await sleep(100);
      await evaluate(`document.querySelector('.stat-number').scrollIntoView({ block: 'center' })`);
      const seen = [];
      for (let k = 0; k < 8; k++) { seen.push(JSON.stringify(await evaluate(counters))); await sleep(250); }
      assert.deepEqual([...new Set(seen)], [JSON.stringify(finals)], `${label}: contoare modificate cu pauza activă la sosire`);
    }
  }
  // 4. Reduced-motion și fără JS: valoarea finală e deja în HTML, nu se numără.
  for (const path of HOME_PAGES) {
    const label = `${path} @1440`;
    await open(path, 1440, 900);
    const finals = await evaluate(counters);
    const check = async (kind) => {
      await open(path, 1440, 900);
      await evaluate(`document.querySelector('.stat-number').scrollIntoView({ block: 'center' })`);
      await sleep(2200);
      assert.deepEqual(await evaluate(counters), finals, `${label}: ${kind}`);
    };
    await cdp.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
    try { await check('reduced-motion'); } finally { await cdp.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }] }); }
    await cdp.send('Emulation.setScriptExecutionDisabled', { value: true });
    try { await check('fără JS'); } finally { await cdp.send('Emulation.setScriptExecutionDisabled', { value: false }); }
  }
});
