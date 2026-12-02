// Teste pentru widgetul `ai-text` din cms/admin/widgets.js, rulat in node:vm cu un React simulat (fara Decap, fara browser).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

const SOURCE = readFileSync(new URL('../cms/admin/widgets.js', import.meta.url), 'utf8');

/** Incarca widgets.js; intoarce { Control, Preview, name, timers }. */
function load({ fetch, setTimeout = () => 1, clearTimeout = () => {} }) {
  const registered = {};
  const h = (type, props, ...children) => ({ type, props: props ?? {}, children: children.flat().filter(Boolean) });
  function createClass(spec) {
    return function Component(props) {
      Object.assign(this, spec);
      this.props = props;
      this.state = spec.getInitialState.call(this);
      this.setStateCalls = 0;
      this.setState = (next) => {
        this.setStateCalls += 1;
        this.state = { ...this.state, ...next };
      };
    };
  }
  const window = { h, createClass, CMS: { registerWidget: (name, control, preview) => Object.assign(registered, { name, control, preview }) } };
  runInNewContext(SOURCE, { window, fetch, setTimeout, clearTimeout, AbortController, Error, JSON });
  return registered;
}

const find = (node, predicate) => {
  if (!node || typeof node !== 'object') return null;
  if (predicate(node)) return node;
  for (const child of node.children ?? []) {
    const hit = find(child, predicate);
    if (hit) return hit;
  }
  return null;
};
const button = (tree, label) => find(tree, (n) => n.type === 'button' && n.children.includes(label));
const jsonResponse = (body, status = 200) => ({ ok: status >= 200 && status < 300, status, json: async () => body });

/** Instanta a controlului, cu proprietati Decap simulate. */
function mount(registered, { value = 'text', onChange = () => {} } = {}) {
  const control = new registered.control({ value, onChange, forID: 'f1', classNameWrapper: 'wrap' });
  return control;
}

test('se inregistreaza ca `ai-text`, cu previzualizare text', () => {
  const r = load({ fetch: async () => assert.fail('fara fetch la incarcare') });
  assert.equal(r.name, 'ai-text');
  assert.equal(r.preview({ value: 'abc' }).children[0], 'abc');
});

test('classNameWrapper doar pe div-ul exterior; textarea nu il primeste', () => {
  const c = mount(load({ fetch: async () => {} }));
  const tree = c.render();
  assert.equal(tree.type, 'div');
  assert.equal(tree.props.className, 'wrap');
  const textarea = find(tree, (n) => n.type === 'textarea');
  assert.equal(textarea.props.className, undefined);
  assert.equal(textarea.props.id, 'f1');
});

test('limita de 4000 de caractere: 4001 nu trimite nimic, 4000 trimite', async () => {
  let calls = 0;
  const fetch = async () => (calls += 1, jsonResponse({ text: 'ok' }));
  const registered = load({ fetch });
  const over = mount(registered, { value: 'a'.repeat(4001) });
  await over.rewrite();
  assert.equal(calls, 0);
  assert.match(over.state.error, /4001/);
  const edge = mount(registered, { value: 'a'.repeat(4000) });
  await edge.rewrite();
  assert.equal(calls, 1);
  assert.equal(edge.state.proposal, 'ok');
  for (const empty of ['', '   ', null, 42]) {
    const c = mount(registered, { value: empty });
    await c.rewrite();
    assert.equal(calls, 1);
    assert.ok(c.state.error);
  }
});

test('cererea: POST /api/cms/rewrite, JSON {text}, same-origin, cu semnal de abort', async () => {
  let seen;
  const registered = load({ fetch: async (url, init) => ((seen = { url, init }), jsonResponse({ text: 'x' })) });
  await mount(registered, { value: 'Salut' }).rewrite();
  assert.equal(seen.url, '/api/cms/rewrite');
  assert.equal(seen.init.method, 'POST');
  assert.equal(seen.init.credentials, 'same-origin');
  assert.deepEqual(JSON.parse(seen.init.body), { text: 'Salut' });
  assert.ok(seen.init.signal);
});

test('propunerea se afiseaza ca TEXT (copil string), Accepta aplica, Respinge renunta', async () => {
  const hostile = '<img src=x onerror=alert(1)>';
  const changes = [];
  const c = mount(load({ fetch: async () => jsonResponse({ text: hostile }) }), { onChange: (v) => changes.push(v) });
  await c.rewrite();
  let tree = c.render();
  const p = find(tree, (n) => n.type === 'p' && n.children.includes(hostile));
  assert.ok(p, 'textul propunerii e copil string, nu HTML');
  assert.ok(!JSON.stringify(tree).includes('dangerouslySetInnerHTML'));
  button(tree, 'Respinge').props.onClick();
  assert.equal(c.state.proposal, null);
  assert.deepEqual(changes, []);
  await c.rewrite();
  tree = c.render();
  button(tree, 'Acceptă').props.onClick();
  assert.deepEqual(changes, [hostile]);
  assert.equal(c.state.proposal, null);
});

test('butonul e dezactivat in cerere si o a doua apasare nu trimite a doua cerere', async () => {
  let calls = 0;
  let release;
  const fetch = () => (calls += 1, new Promise((resolve) => { release = () => resolve(jsonResponse({ text: 'gata' })); }));
  const c = mount(load({ fetch }));
  const pending = c.rewrite();
  assert.equal(c.state.busy, true);
  assert.equal(button(c.render(), 'Se rescrie…').props.disabled, true);
  await c.rewrite();
  assert.equal(calls, 1);
  release();
  await pending;
  assert.equal(c.state.busy, false);
  assert.equal(button(c.render(), 'Rescrie (AI)').props.disabled, false);
});

test('erori: HTTP non-ok, non-JSON, JSON fara text, retea => mesaj, buton reactivat', async () => {
  const variants = [
    async () => jsonResponse({}, 500),
    async () => ({ ok: true, status: 200, json: async () => { throw new SyntaxError('x'); } }),
    async () => jsonResponse({ nu: 'text' }),
    async () => jsonResponse({ text: 42 }),
    async () => jsonResponse(null),
    async () => { throw new Error('retea'); },
  ];
  for (const fetch of variants) {
    const c = mount(load({ fetch }));
    await c.rewrite();
    assert.equal(c.state.busy, false);
    assert.equal(c.state.proposal, null);
    assert.match(c.state.error, /Rescrierea a eșuat/);
    assert.ok(find(c.render(), (n) => n.type === 'p' && n.props.role === 'alert'));
  }
});

test('timeout 10 s: la expirare cererea e abortata si apare mesajul de depasire', async () => {
  let timer;
  let cleared = 0;
  const setTimeout = (fn, ms) => ((timer = { fn, ms }), 7);
  const clearTimeout = () => { cleared += 1; };
  const fetch = (_url, { signal }) => new Promise((_resolve, reject) => signal.addEventListener('abort', () => reject(new Error('aborted'))));
  const c = mount(load({ fetch, setTimeout, clearTimeout }));
  const pending = c.rewrite();
  assert.equal(timer.ms, 10_000);
  timer.fn();
  await pending;
  assert.equal(c.state.busy, false);
  assert.equal(c.state.error, 'Cererea a depășit 10 secunde.');
  assert.equal(cleared, 1, 'timerul se curata');
});

test('demontare in timpul cererii: abort si fara setState dupa demontare', async () => {
  let signalSeen;
  const fetch = (_url, { signal }) => new Promise((_resolve, reject) => { signalSeen = signal; signal.addEventListener('abort', () => reject(new Error('aborted'))); });
  const c = mount(load({ fetch }));
  const pending = c.rewrite();
  const callsBefore = c.setStateCalls;
  c.componentWillUnmount();
  assert.equal(signalSeen.aborted, true);
  await pending;
  assert.equal(c.setStateCalls, callsBefore, 'nicio actualizare de stare dupa demontare');
});

test('raspuns reusit sosit dupa demontare nu face setState', async () => {
  let release;
  const fetch = () => new Promise((resolve) => { release = () => resolve(jsonResponse({ text: 'tarziu' })); });
  const c = mount(load({ fetch }));
  const pending = c.rewrite();
  const callsBefore = c.setStateCalls;
  c.componentWillUnmount();
  release();
  await pending;
  assert.equal(c.setStateCalls, callsBefore);
});
