// Test în browser real: secțiunea de recunoaștere (#premii) de pe pagina principală și ancorele de secțiune.
// Completează tests/awards-presence-build.mjs (care verifică doar ordinea în HTML) cu măsurători reale:
//   1. pe telefon, după un singur scroll de un viewport de la hero, titlul secțiunii și primul premiu sunt în ecran;
//   2. secțiunea e unică (un singur #premii, un singur H2 cu titlul ei) și linkul ei duce la pagina Evenimente;
//   3. după navigarea la orice ancoră (#aplica etc.), titlul secțiunii rămâne sub antetul fix (--nav-h).
//
// NU are sufixul .test.mjs: cere un build (dist/) și Chrome/Chromium, deci nu intră în `node --test tests/*.test.mjs`.
// Fără dependențe noi: Chrome pornit direct, controlat prin Chrome DevTools Protocol cu WebSocket-ul global din Node 22
// (aceeași schemă ca în tests/nav-height-browser.mjs, al cărei harness e repetat aici în formă minimă).
// Rulare:
//   pnpm build && node --test tests/recognition-browser.mjs
// Variabile opționale: AI17_DIST (alt director de build), CHROME_PATH (alt executabil Chrome/Chromium).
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

/** Paginile principale și calea paginii Evenimente la care trebuie să ducă linkul secțiunii. */
const HOMES = [
  { path: '/', events: '/evenimente/' },
  { path: '/en/', events: '/en/events/' },
];
/** Telefoane uzuale (lățime × înălțime): la fiecare, după un scroll de un viewport titlul secțiunii trebuie să fie în ecran. */
const PHONES = [
  [320, 568],
  [375, 667],
  [390, 844],
];

const MIME = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.ico': 'image/x-icon', '.json': 'application/json', '.txt': 'text/plain' };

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

/** Un port TCP liber pe loopback: îl alege sistemul (listen(0)), îl citim, apoi închidem serverul. */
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

/** Server static minimal peste dist/ (aceleași căi ca pe Cloudflare Pages: /x/ => /x/index.html). */
function serve(dir) {
  const server = createServer((req, res) => {
    const url = new URL(req.url, 'http://localhost');
    const rel = normalize(decodeURIComponent(url.pathname)).replace(/^([/\\])+/, '');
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
  profile = mkdtempSync(join(tmpdir(), 'ai17-recog-chrome-'));
  const port = await freePort();
  assert.ok(Number.isInteger(port) && port >= 1024 && port <= 65535, `port de depanare invalid: ${port}`);
  chrome = spawn(exe, ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check', `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, 'about:blank'], { stdio: 'ignore' });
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

const evaluate = async (expression) => {
  const r = await cdp.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.text);
  return r.result.value;
};

async function open(path, width, height) {
  await cdp.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
  const loaded = cdp.once('Page.loadEventFired');
  await cdp.send('Page.navigate', { url: `${origin}${path}` });
  await loaded;
  await evaluate('document.fonts.ready.then(() => true)');
  await new Promise((r) => setTimeout(r, 300));
}

test('recunoaștere: o singură secțiune de premii, imediat după hero, cu link spre pagina Evenimente', { timeout: 60_000 }, async () => {
  for (const { path, events } of HOMES) {
    await open(path, 390, 844);
    const m = await evaluate(`(() => {
      const secs = [...document.querySelectorAll('section[id]')].map((s) => s.id);
      const premii = document.querySelectorAll('#premii');
      const titles = document.querySelectorAll('#premii h2, #awards-title');
      const link = [...document.querySelectorAll('#premii a[href]')].at(-1); // ultimul link = „Evenimente și premii →” (înaintea lui, cardul SHARE are linkul spre articol)
      return { secs, count: premii.length, titles: titles.length, href: link ? link.getAttribute('href') : null,
        items: document.querySelectorAll('#premii li').length };
    })()`);
    assert.equal(m.count, 1, `${path}: un singur #premii`);
    assert.equal(m.titles, 1, `${path}: un singur titlu de premii (H2 cu id="awards-title")`);
    assert.equal(m.secs[0], 'hero', `${path}: prima secțiune e hero`);
    assert.equal(m.secs[1], 'premii', `${path}: secțiunea de premii vine imediat după hero (ordinea: ${m.secs.join(', ')})`);
    assert.equal(m.href, events, `${path}: linkul din secțiune duce la pagina Evenimente`);
    assert.ok(m.items >= 1 && m.items <= 3, `${path}: 1-3 intrări în listă (sunt ${m.items})`);
  }
});

test('recunoaștere: după un scroll de un viewport de la hero, titlul și primul premiu sunt în ecran pe telefoane uzuale', { timeout: 60_000 }, async () => {
  for (const { path } of HOMES) {
    for (const [w, h] of PHONES) {
      await open(path, w, h);
      // Scroll instant de exact un viewport (Lenis nu intervine la scrollTo cu behavior „instant”).
      await evaluate("window.scrollTo({ top: window.innerHeight, behavior: 'instant' }); new Promise((r) => setTimeout(() => r(true), 400))");
      const m = await evaluate(`(() => {
        const s = document.getElementById('premii');
        const h2 = s.querySelector('h2').getBoundingClientRect();
        const first = s.querySelector('li h3').getBoundingClientRect();
        return { vh: innerHeight, h2Top: h2.top, h2Bottom: h2.bottom, firstTop: first.top, firstBottom: first.bottom, scrollY: window.scrollY };
      })()`);
      const where = `${path} la ${w}x${h}`;
      assert.ok(m.scrollY > 0, `${where}: pagina nu a derulat`);
      assert.ok(m.h2Top >= 0 && m.h2Bottom <= m.vh, `${where}: titlul secțiunii nu e în ecran (top ${m.h2Top}, bottom ${m.h2Bottom}, viewport ${m.vh})`);
      assert.ok(m.firstTop >= 0 && m.firstBottom <= m.vh, `${where}: primul premiu nu e în ecran (top ${m.firstTop}, bottom ${m.firstBottom}, viewport ${m.vh})`);
    }
  }
});

test('ancore: după navigarea la fiecare #secțiune de pe pagina principală, titlul ei rămâne sub antetul fix (--nav-h)', { timeout: 240_000 }, async () => {
  for (const { path } of HOMES) {
    for (const width of [390, 1440]) {
      await open(path, width, 900);
      const ids = await evaluate("[...document.querySelectorAll('section[id]')].map((s) => s.id).filter((id) => id !== 'hero')");
      assert.ok(ids.includes('aplica') && ids.includes('premii'), `${path}: lipsesc #aplica sau #premii (${ids.join(', ')})`);
      for (const id of ids) {
        // Întâi about:blank: navigarea doar cu alt #hash pe același document nu declanșează „load” și ar bloca așteptarea.
        const blank = cdp.once('Page.loadEventFired');
        await cdp.send('Page.navigate', { url: 'about:blank' });
        await blank;
        const loaded = cdp.once('Page.loadEventFired');
        await cdp.send('Page.navigate', { url: `${origin}${path}#${id}` });
        await loaded;
        // Salt la ancoră (poate fi animat de Lenis): așteptăm să se oprească.
        await new Promise((r) => setTimeout(r, 1200));
        const m = await evaluate(`(() => {
          const probe = document.createElement('div');
          probe.style.cssText = 'position:absolute;visibility:hidden;height:var(--nav-h)';
          document.body.appendChild(probe);
          const navH = probe.getBoundingClientRect().height;
          probe.remove();
          const s = document.getElementById(${JSON.stringify(id)});
          const t = s.querySelector('h1, h2, h3');
          return { navH, titleTop: t ? t.getBoundingClientRect().top : null };
        })()`);
        assert.ok(m.titleTop !== null, `${path}#${id}: secțiunea nu are titlu`);
        assert.ok(m.titleTop >= m.navH, `${path}#${id} la ${width}px: titlul e la ${Math.round(m.titleTop)}px, sub antet nu ajunge (--nav-h ${m.navH}px)`);
      }
    }
  }
});
