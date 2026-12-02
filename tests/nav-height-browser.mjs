// Test în browser real: înălțimea antetului (#navbar, NavBar.astro) nu depășește `--nav-h` (global.css), pe paginile din
// dist/, la mai multe lățimi și după scroll. `--nav-h` e sursa unică pentru padding-ul hero-ului și pentru scroll-margin-ul
// ancorelor (anchor-offset-contract.test.mjs verifică doar contractul pe sursă; aici e măsurătoarea reală).
//
// NU are sufixul .test.mjs: cere un build (dist/) și Chrome/Chromium, deci nu intră în `node --test tests/*.test.mjs`.
// Fără dependențe noi: Chrome pornit direct, controlat prin Chrome DevTools Protocol cu WebSocket-ul global din Node 22.
// Rulare:
//   pnpm build && node --test tests/nav-height-browser.mjs
// Variabile opționale: AI17_DIST (alt director de build), CHROME_PATH (alt executabil Chrome/Chromium),
// NAV_H_REPORT=1 (afișează tabelul măsurătorilor).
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

const PAGES = ['/', '/en/', '/evenimente/', '/en/events/'];
const WIDTHS = [320, 375, 390, 414, 480, 600, 639, 640, 700, 768, 1024, 1440];
const HEIGHT = 900;
/** Breakpoint-ul de la care linkul „Evenimente” e în antet (Tailwind `sm`). Măsurat: cu linkul forțat vizibil, logo-ul de 200 px rămâne întreg de la ~520 px;
 *  sub 480 px s-ar strânge sub 170 px (la 390 px: 76-110 px), deci sub 640 px linkul e ascuns. */
const EVENTS_MIN = 640;
/** Un rând: antetul real are 69-70 px (sub 640 px) și 85-86 px (de la 640 px); un al doilea rând l-ar ridica la ≥ 110 px. */
const ONE_ROW_MAX = 90;
/** Logo-ul nu coboară sub această lățime la lățimile uzuale de telefon (≥ 375 px), ca să rămână lizibil. */
const MIN_LOGO = 140;
/** Cât poate depăși `--nav-h` înălțimea măsurată (sub asta valoarea e „reală”, nu o presupunere largă). */
const MAX_SLACK = 6;

const MIME = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.ico': 'image/x-icon', '.json': 'application/json', '.txt': 'text/plain' };

/** Chrome/Chromium: CHROME_PATH, apoi căi uzuale macOS/Linux, apoi cache-ul Playwright (mac arm64); `undefined` dacă nu găsește nimic. */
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

/** Server static minimal peste dist/ (aceleași căi ca pe Cloudflare Pages: /x/ => /x/index.html). */
/** Un port TCP liber pe loopback: sistemul îl alege (listen(0)), îl citim, apoi închidem serverul. */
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

function serve(dir) {
  const server = createServer((req, res) => {
    const url = new URL(req.url, 'http://localhost');
    let rel = normalize(decodeURIComponent(url.pathname)).replace(/^([/\\])+/, '');
    let file = join(dir, rel);
    if (!file.startsWith(dir + sep) && file !== dir) return res.writeHead(403).end();
    if (existsSync(file) && statSync(file).isDirectory()) file = join(file, 'index.html');
    if (!existsSync(file)) return res.writeHead(404).end('not found');
    res.writeHead(200, { 'content-type': MIME[extname(file)] ?? 'application/octet-stream' }).end(readFileSync(file));
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server)));
}

/** Client CDP minimal: `send(method, params)` întoarce rezultatul sau aruncă la eroare. */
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
  profile = mkdtempSync(join(tmpdir(), 'ai17-nav-chrome-'));
  // Portul de depanare îl alege testul (port liber obținut de la sistem), nu se citește din fișierele Chrome-ului.
  const port = await freePort();
  assert.ok(Number.isInteger(port) && port >= 1024 && port <= 65535, `port de depanare invalid: ${port}`);
  chrome = spawn(exe, ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check', `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, 'about:blank'], { stdio: 'ignore' });
  // Executabil care nu pornește (permisiuni, arhitectură greșită): eroare clară, nu așteptare de 10 s fără motiv.
  let spawnError;
  chrome.on('error', (err) => { spawnError = err; });
  // Așteptăm (max. 10 s) ca endpoint-ul DevTools să răspundă.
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
});

after(async () => {
  try { cdp?.close(); } catch { /* ignorat */ }
  // Chrome poate fi deja mort (exitCode sau signalCode setat): atunci nu așteptăm un eveniment „exit” care nu mai vine.
  if (chrome?.pid !== undefined && chrome.exitCode === null && chrome.signalCode === null) {
    const exited = new Promise((resolve) => chrome.once('exit', resolve));
    chrome.kill();
    // Dacă nu iese în 3 s, SIGKILL; și după el, maxim 3 s de așteptare.
    const timeout = (ms) => new Promise((resolve) => setTimeout(resolve, ms, 'timeout'));
    if ((await Promise.race([exited, timeout(3000)])) === 'timeout') {
      chrome.kill('SIGKILL');
      await Promise.race([exited, timeout(3000)]);
    }
  }
  server?.close();
  // Chrome mai scrie în profil o clipă după ieșire: reîncercări la ștergere.
  // Curățenia profilului e best-effort: un director temporar rămas în urmă nu trebuie să pice testul.
  if (profile) {
    try { rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }); } catch { /* ignorat */ }
  }
});

const evaluate = async (expression) => {
  const r = await cdp.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.text);
  return r.result.value;
};

/** Înălțimea antetului (rect, include linia de 1 px de sub el) și `--nav-h` rezolvat, în pixeli. */
const MEASURE = `(() => {
  const h = document.getElementById('navbar');
  const probe = document.createElement('div');
  probe.style.cssText = 'position:absolute;visibility:hidden;height:var(--nav-h)';
  document.body.appendChild(probe);
  const navH = probe.getBoundingClientRect().height;
  probe.remove();
  const r = h.getBoundingClientRect();
  // Elementele din rândul antetului: dacă sunt toate pe o singură linie, au același centru vertical (orice rând 2 le-ar rupe).
  const nav = h.querySelector('nav');
  const kids = [...nav.children].filter((el) => getComputedStyle(el).display !== 'none').map((el) => el.getBoundingClientRect());
  const centers = kids.map((k) => k.top + k.height / 2);
  const ev = nav.querySelector('.nav-events');
  const logo = nav.querySelector('.nav-logo').getBoundingClientRect();
  const lang = nav.querySelector('.nav-lang').getBoundingClientRect();
  const evr = ev ? ev.getBoundingClientRect() : null;
  return {
    height: r.height, top: r.top, navH,
    visibleCount: kids.length,
    centerSpread: centers.length ? Math.max(...centers) - Math.min(...centers) : 0,
    maxKidBottom: kids.length ? Math.max(...kids.map((k) => k.bottom)) : 0,
    logoW: logo.width,
    eventsDisplay: ev ? getComputedStyle(ev).display : null,
    eventsLeft: evr ? evr.left : null, eventsRight: evr ? evr.right : null, eventsW: evr ? evr.width : null,
    langLeft: lang.left, logoRight: logo.right,
    eventsInA11yTree: ev ? ev.getClientRects().length > 0 : null,
  };
})()`;

async function measure(path, width) {
  await cdp.send('Emulation.setDeviceMetricsOverride', { width, height: HEIGHT, deviceScaleFactor: 1, mobile: false });
  const loaded = cdp.once('Page.loadEventFired');
  await cdp.send('Page.navigate', { url: `${origin}${path}` });
  await loaded;
  await evaluate('document.fonts.ready.then(() => true)');
  const atTop = await evaluate(MEASURE);
  // După scroll: antetul se ascunde la scroll în jos (translateY) și reapare la scroll în sus; înălțimea nu trebuie să se schimbe.
  await evaluate('window.scrollTo(0, 600)');
  await new Promise((r) => setTimeout(r, 150));
  await evaluate('window.scrollTo(0, 500)');
  await new Promise((r) => setTimeout(r, 500));
  const afterScroll = await evaluate(MEASURE);
  return { atTop, afterScroll };
}

test('antetul real nu depășește --nav-h (și nici nu lasă un gol mare), la mai multe lățimi, la scroll 0 și după scroll', { timeout: 180_000 }, async () => {
  const rows = [];
  for (const path of PAGES) {
    for (const width of WIDTHS) {
      const { atTop, afterScroll } = await measure(path, width);
      rows.push({ path, width, navH: atTop.navH, height: atTop.height, afterScroll: afterScroll.height, top: atTop });
    }
  }
  if (process.env.NAV_H_REPORT) console.table(rows.map(({ top: t, ...r }) => ({ ...r, logoW: t.logoW, evDisp: t.eventsDisplay, evW: t.eventsW, evL: t.eventsLeft, logoR: t.logoRight, spread: t.centerSpread })));
  for (const r of rows) {
    const where = `${r.path} la ${r.width}px`;
    assert.ok(r.height <= r.navH, `${where}: antetul are ${r.height}px, peste --nav-h (${r.navH}px)`);
    assert.ok(r.afterScroll <= r.navH, `${where}: după scroll antetul are ${r.afterScroll}px, peste --nav-h (${r.navH}px)`);
    assert.ok(r.navH - r.height <= MAX_SLACK, `${where}: --nav-h (${r.navH}px) e cu ${r.navH - r.height}px peste antetul real (${r.height}px); coboară valoarea din global.css`);
  }
});

test('antetul are un singur rând: toate elementele pe aceeași linie, linkul „Evenimente” ascuns sub 640 px (display: none) și vizibil, fără înghesuială, de la 640 px', { timeout: 180_000 }, async () => {
  for (const path of PAGES) {
    for (const width of WIDTHS) {
      const { atTop, afterScroll } = await measure(path, width);
      const where = `${path} la ${width}px`;
      for (const m of [atTop, afterScroll]) {
        assert.ok(m.height < ONE_ROW_MAX, `${where}: antetul are ${m.height}px (≥ ${ONE_ROW_MAX}px = două rânduri)`);
        assert.ok(m.centerSpread <= 1, `${where}: elementele antetului nu sunt pe aceeași linie (diferență de centre ${m.centerSpread}px)`);
        assert.ok(m.maxKidBottom <= m.height, `${where}: un element iese din antet`);
      }
      if (width >= 375) assert.ok(atTop.logoW >= MIN_LOGO, `${where}: logo-ul s-a strâns la ${atTop.logoW}px (minim ${MIN_LOGO}px)`);
      assert.ok(atTop.langLeft >= atTop.logoRight, `${where}: comutatorul de limbă se suprapune peste logo`);
      if (width < EVENTS_MIN) {
        assert.equal(atTop.eventsDisplay, 'none', `${where}: linkul „Evenimente” trebuie să fie display: none (și din arborele de accesibilitate)`);
        assert.equal(atTop.eventsInA11yTree, false, `${where}: linkul „Evenimente” are casete de randare`);
        assert.equal(atTop.visibleCount, 3, `${where}: sub ${EVENTS_MIN}px sunt vizibile exact logo, comutator, buton`);
      } else {
        assert.notEqual(atTop.eventsDisplay, 'none', `${where}: linkul „Evenimente” trebuie vizibil`);
        assert.equal(atTop.visibleCount, 4, `${where}: logo, Evenimente, comutator, buton`);
        assert.ok(atTop.eventsLeft >= atTop.logoRight + 16, `${where}: linkul „Evenimente” e înghesuit lângă logo (${atTop.eventsLeft - atTop.logoRight}px)`);
        assert.ok(atTop.eventsRight <= atTop.langLeft, `${where}: linkul „Evenimente” se suprapune peste comutator`);
      }
    }
  }
});
