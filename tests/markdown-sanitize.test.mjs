// Sanitizarea markdown-ului din colecții: schema (unitar, pe arbori hast), pipeline-ul real al Astro (același
// `createMarkdownProcessor` și aceleași opțiuni ca astro.config.mjs) și configurația în sine.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import rehypeSanitize from 'rehype-sanitize';
import config from '../astro.config.mjs';
import { MARKDOWN_SCHEMA } from '../src/lib/markdown-sanitize.js';
import { rehypeMarkdownHeadingIds } from '../src/lib/markdown-heading-ids.js';
import { rehypeExternalLinks } from '../src/lib/rehype-external-links.js';

// --- unitar: arbori hast construiți de mână -------------------------------------------------------------------------------

const el = (tagName, properties = {}, children = []) => ({ type: 'element', tagName, properties, children });
const text = (value) => ({ type: 'text', value });
const root = (...children) => ({ type: 'root', children });

const escapeText = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const escapeAttr = (s) => escapeText(s).replace(/"/g, '&quot;');
const ATTR_NAME = { className: 'class' };

/** Serializare minimală hast -> HTML (doar ce produc testele): `raw` se scrie netranscris, ca să se vadă dacă a scăpat. */
function serialize(node) {
  if (node.type === 'text') return escapeText(node.value);
  if (node.type === 'raw') return node.value;
  if (node.type === 'element') {
    const attrs = Object.entries(node.properties ?? {})
      .map(([name, value]) => ` ${ATTR_NAME[name] ?? name}="${escapeAttr(Array.isArray(value) ? value.join(' ') : String(value))}"`)
      .join('');
    return `<${node.tagName}${attrs}>${(node.children ?? []).map(serialize).join('')}</${node.tagName}>`;
  }
  return (node.children ?? []).map(serialize).join('');
}

/** Aplică `rehypeSanitize(MARKDOWN_SCHEMA)` pe `tree` și întoarce HTML-ul rezultat. */
function sanitize(tree) {
  const transform = rehypeSanitize(MARKDOWN_SCHEMA);
  return serialize(transform(structuredClone(tree)));
}

test('nod `raw`, <script>, <iframe>, <style> sunt eliminate', () => {
  const out = sanitize(
    root(
      { type: 'raw', value: '<img src=x onerror=alert(1)>' },
      el('script', {}, [text('alert(1)')]),
      el('iframe', { src: 'https://exemplu.ro' }),
      el('style', {}, [text('body{display:none}')]),
      el('p', {}, [text('ok')]),
    ),
  );
  assert.equal(out, '<p>ok</p>');
});

test('handlere `on*`, `style`, `class` și `id` liber sunt scoase; textul rămâne', () => {
  const out = sanitize(
    root(el('p', { onClick: 'alert(1)', style: 'color:red', className: ['x'], id: 'aplica' }, [text('text')])),
  );
  assert.equal(out, '<p>text</p>');
});

test('`id` liber nu trece (p, a, div); pe h2–h4 trece doar cu prefixul `md-` (fără clobbering DOM)', () => {
  const out = sanitize(
    root(
      el('p', { id: 'aplica' }, [text('p')]),
      el('a', { href: '#x', name: 'aplica', id: 'turnstile' }, [text('x')]),
      el('h2', { id: 'aplica' }, [text('Aplică')]),
      el('h4', { id: 'form-success' }, [text('F')]),
    ),
  );
  assert.deepEqual([...out.matchAll(/\sid="([^"]*)"/g)].map((m) => m[1]), ['md-aplica', 'md-form-success'], out);
  assert.ok(!/\sname=/.test(out), out);
});

test('`h1`, `input`, `details` sunt desfăcute: eticheta dispare, textul rămâne', () => {
  const out = sanitize(
    root(el('h1', {}, [text('Titlu')]), el('input', { type: 'checkbox', disabled: true }), el('details', {}, [el('summary', {}, [text('Rezumat')])])),
  );
  assert.ok(!/<(h1|input|details|summary)/.test(out), out);
  assert.ok(out.includes('Titlu') && out.includes('Rezumat'), out);
});

test('`javascript:` în href și `data:` în src sunt respinse', () => {
  const out = sanitize(
    root(
      el('a', { href: 'javascript:alert(1)' }, [text('x')]),
      el('a', { href: ' JaVaScRiPt:alert(1)' }, [text('y')]),
      el('img', { src: 'data:image/svg+xml;base64,PHN2Zz4=', alt: 'a' }),
      el('img', { src: 'javascript:alert(1)', alt: 'b' }),
    ),
  );
  assert.ok(!/javascript:/i.test(out), out);
  assert.ok(!/data:/i.test(out), out);
});

test('linkuri http, https, mailto, tel, calea relativă și imaginea relativă trec', () => {
  const links = ['http://exemplu.ro/a', 'https://exemplu.ro/b', 'mailto:office@exemplu.ro', 'tel:+40700000000', '/ro/contact', '../x', '#ancora'];
  const out = sanitize(
    root(
      ...links.map((href) => el('a', { href, title: 't' }, [text('l')])),
      el('img', { src: '/imagini/poza.jpg', alt: 'Poză', title: 'T', width: 10, height: 20 }),
      el('img', { src: 'https://exemplu.ro/p.png', alt: 'P' }),
      el('img', { src: 'http://exemplu.ro/p.png', alt: 'P' }),
    ),
  );
  for (const href of links) assert.ok(out.includes(`href="${href}"`), `${href}: ${out}`);
  assert.ok(out.includes('src="/imagini/poza.jpg"') && out.includes('alt="Poză"'), out);
  // Imaginile externe nu trec (CSP `img-src 'self' data:` le-ar bloca oricum): rămâne `<img alt>` fără `src`.
  assert.ok(!out.includes('exemplu.ro/p.png'), out);
});

test('etichetele de conținut permise (tabel, listă, citat, cod, sup) rămân', () => {
  const out = sanitize(
    root(
      el('h2', {}, [text('T')]),
      el('table', {}, [el('thead', {}, [el('tr', {}, [el('th', { align: 'left' }, [text('A')])])]), el('tbody', {}, [el('tr', {}, [el('td', { align: 'right' }, [text('1')])])])]),
      el('ul', {}, [el('li', {}, [el('strong', {}, [text('b')]), el('del', {}, [text('d')]), el('sup', {}, [text('1')])])]),
      el('blockquote', {}, [el('p', {}, [text('c')])]),
      el('pre', {}, [el('code', { className: ['language-js'] }, [text('x')])]),
    ),
  );
  for (const tag of ['h2', 'table', 'thead', 'tbody', 'th align="left"', 'td align="right"', 'ul', 'li', 'strong', 'del', 'sup', 'blockquote', 'pre', 'code']) {
    assert.ok(out.includes(`<${tag}`), `${tag}: ${out}`);
  }
  assert.ok(!out.includes('class='), out);
});

test('schema: lista de etichete și protocoalele din decizie', () => {
  assert.deepEqual(
    [...MARKDOWN_SCHEMA.tagNames].sort(),
    'p br hr strong em del a ul ol li blockquote h2 h3 h4 table thead tbody tr th td img code pre sup'.split(' ').sort(),
  );
  assert.deepEqual(MARKDOWN_SCHEMA.protocols, { href: ['http', 'https', 'mailto', 'tel'], src: ['md-fara-protocol'] });
  assert.equal(MARKDOWN_SCHEMA.clobberPrefix, 'md-');
  assert.ok(MARKDOWN_SCHEMA.clobber.includes('id'), '`id` e în clobber (prefixat)');
  assert.deepEqual(MARKDOWN_SCHEMA.strip, ['script', 'style']);
  // Lista completă de atribute: fără `*` (class/style/id liber), `id` doar pe h2–h4.
  assert.deepEqual(MARKDOWN_SCHEMA.attributes, {
    a: ['href', 'title'],
    img: ['src', 'alt', 'title', 'width', 'height'],
    th: ['align'],
    td: ['align'],
    h2: ['id'],
    h3: ['id'],
    h4: ['id'],
  });
});

// --- pipeline real: același procesor ca Astro, aceleași opțiuni ca astro.config.mjs --------------------------------------------

// Ca în content-layer.js al Astro: `markdown.processor.createRenderer({ image, syntaxHighlight, shikiConfig, gfm, smartypants })`.
const rendererPromise = config.markdown.processor.createRenderer({
  image: config.image,
  syntaxHighlight: config.markdown.syntaxHighlight,
  shikiConfig: config.markdown.shikiConfig,
  gfm: config.markdown.gfm,
  smartypants: config.markdown.smartypants,
});
const renderFull = async (markdown) => (await rendererPromise).render(markdown, { frontmatter: {} });
const render = async (markdown) => (await renderFull(markdown)).code;

const HOSTIL = [
  '# Titlu\n',
  'Text <script>alert(1)</script> după.\n',
  '<iframe src="https://rau.example"></iframe>\n',
  '<img src=x onerror=alert(1)> și ![poză](x.png "t")\n',
  '[click](javascript:alert(1)) și [alt](JaVaScRiPt:alert(2))\n',
  '<a href="https://ok.example" onclick="alert(3)">link</a>\n',
  '<div style="x" class="y" id="aplica">bloc</div>\n',
  '<style>body{display:none}</style>\n',
  '<details open><summary>s</summary>d</details>\n',
  '<input type="checkbox" checked>\n',
  '<!-- comentariu -->\n',
].join('\n');

test('pipeline real: HTML ostil nu ajunge în output', async () => {
  const html = await render(HOSTIL);
  assert.ok(!/<script/i.test(html), html);
  assert.ok(!/<iframe/i.test(html), html);
  assert.ok(!/<style/i.test(html), html);
  assert.ok(!/<(details|summary|input)/i.test(html), html);
  assert.ok(!/\son[a-z]+\s*=/i.test(html), html);
  assert.ok(!/javascript:/i.test(html), html);
  assert.ok(!/<!--/.test(html), html);
  assert.ok(!/\s(style|class)=/i.test(html), html);
  assert.ok(!/id="aplica"/.test(html), html);
  assert.ok(!/<h1/i.test(html), `h1 nepermis: ${html}`);
});

test('pipeline real: markdown legitim rămâne (tabel, linkuri, listă, strong, imagine, cod)', async () => {
  const html = await render(
    [
      '## Subtitlu\n',
      'Un **bold**, un *italic* și un [link](https://exemplu.ro/a) plus [mail](mailto:office@exemplu.ro) și [tel](tel:+40700000000).\n',
      '- unu\n- doi\n',
      '1. a\n2. b\n',
      '| A | B |\n| :- | -: |\n| 1 | 2 |\n',
      '> citat\n',
      '```\ncod simplu\n```\n',
      '![Poză](/imagini/p.png)\n',
    ].join('\n'),
  );
  for (const fragment of ['<h2', '<strong>bold</strong>', '<em>italic</em>', 'href="https://exemplu.ro/a"', 'href="mailto:office@exemplu.ro"', 'href="tel:+40700000000"', '<ul>', '<ol>', '<table>', '<th align="left">', '<td align="right">', '<blockquote>', '<pre><code>', 'src="/imagini/p.png"']) {
    assert.ok(html.includes(fragment), `lipsește ${fragment}:\n${html}`);
  }
  // `class` apare doar pe <span class="sr-only"> pus de `rehypeExternalLinks` în linkul extern; nicăieri altundeva.
  assert.ok(!/\sclass=/.test(html.replaceAll('<span class="sr-only">', '<span>')), html);
});

// --- configurația -----------------------------------------------------------------------------------------------------------

test('config: rehype-sanitize e ULTIMUL plugin care limitează conținutul (după el doar rehypeExternalLinks) și HTML-ul brut e oprit', () => {
  const { markdown } = config;
  assert.equal(markdown.syntaxHighlight, false);
  assert.equal(markdown.processor.name, 'unified');
  const { rehypePlugins, remarkRehype } = markdown.processor.options;
  assert.equal(remarkRehype.allowDangerousHtml, false);
  // După sanitizare rulează un singur plugin, `rehypeExternalLinks` (target/rel + text ascuns pe linkuri externe, vezi testele de mai jos).
  assert.equal(rehypePlugins.at(-1), rehypeExternalLinks);
  const sanitize = rehypePlugins.at(-2);
  assert.ok(Array.isArray(sanitize), 'pluginul de sanitizare are opțiuni');
  assert.equal(sanitize[0], rehypeSanitize);
  assert.equal(sanitize[1], MARKDOWN_SCHEMA);
  // Lista albă de pluginuri: id-urile de titluri (înaintea sanitizării), sanitizarea, linkurile externe; orice altceva cere review.
  assert.deepEqual(rehypePlugins.slice(0, -2), [rehypeMarkdownHeadingIds]);
  // Nimic altceva de config nu poate fi adăugat după el din greșeală pe calea veche.
  assert.deepEqual(config.markdown.rehypePlugins ?? [], []);
});

// --- id-uri de titluri, prefixate --------------------------------------------------------------------------------------------

test('pipeline real: titlurile primesc `id="md-…"` și `headings[].slug` are prefixul', async () => {
  const { code, metadata } = await renderFull('## Form success\n\n### Turnstile\n\n#### Aplica\n\n## Capture form\n\n## Aplica\n');
  assert.deepEqual(
    [...code.matchAll(/<h([234]) id="([^"]*)"/g)].map((m) => m[2]),
    ['md-form-success', 'md-turnstile', 'md-aplica', 'md-capture-form', 'md-aplica-1'],
    code,
  );
  assert.ok(!/\sid="(?!md-)/.test(code), code);
  assert.deepEqual(metadata.headings.map((h) => h.slug), ['md-form-success', 'md-turnstile', 'md-aplica', 'md-capture-form', 'md-aplica-1']);
});

test('pipeline real: id-urile sunt unice per document și slugger-ul nu se păstrează între documente', async () => {
  const a = await render('## Aplica\n\n## Aplica\n');
  const b = await render('## Aplica\n');
  assert.deepEqual([...a.matchAll(/ id="([^"]*)"/g)].map((m) => m[1]), ['md-aplica', 'md-aplica-1']);
  assert.deepEqual([...b.matchAll(/ id="([^"]*)"/g)].map((m) => m[1]), ['md-aplica']);
});

test('pipeline real: imaginea externă pierde `src`; cea relativă rămâne', async () => {
  const html = await render('![x](https://exemplu.ro/p.png) ![y](/imagini/y.png)');
  assert.ok(!html.includes('exemplu.ro'), html);
  assert.ok(html.includes('src="/imagini/y.png"'), html);
});

test('niciun id static din src/**/*.astro nu începe cu `md-` (spațiul de nume al markdown-ului)', () => {
  const walk = (dir) =>
    readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(dir, e.name)) : e.name.endsWith('.astro') ? [join(dir, e.name)] : []));
  const src = fileURLToPath(new URL('../src/', import.meta.url));
  const found = walk(src).filter((f) => /\bid\s*=\s*\{?\s*["'`]?md-/.test(readFileSync(f, 'utf8')));
  assert.deepEqual(found, []);
});

// --- linkuri externe (după sanitizare) ---------------------------------------------------------------------------------------

test('pipeline real: link extern primește target/rel/text ascuns; intern, mailto, tel și ancora rămân neschimbate', async () => {
  const html = await render('[a](https://exemplu.ro/x) [b](/jurnal/) [c](mailto:o@exemplu.ro) [d](tel:+40700000000) [e](#sus) [f](//alt.example/y)');
  assert.ok(html.includes('<a href="https://exemplu.ro/x" target="_blank" rel="noopener noreferrer">a<span class="sr-only"> (se deschide într-o filă nouă)</span></a>'), html);
  assert.ok(html.includes('<a href="//alt.example/y" target="_blank" rel="noopener noreferrer">f<span class="sr-only">'), html);
  for (const fragment of ['<a href="/jurnal/">b</a>', '<a href="mailto:o@exemplu.ro">c</a>', '<a href="tel:+40700000000">d</a>', '<a href="#sus">e</a>']) assert.ok(html.includes(fragment), html);
  assert.equal((html.match(/target=/g) ?? []).length, 2, html);
});

test('pipeline real: target/rel/class puse de text ostil nu trec; doar pluginul le pune, o singură dată', async () => {
  const html = await render('<a href="https://ok.example" target="_self" rel="opener" class="x" onclick="alert(1)">h</a>\n\n[m](https://m.example "t")');
  assert.ok(!/target="_self"|rel="opener"|class="x"|onclick/.test(html), html);
  assert.equal((html.match(/target="_blank"/g) ?? []).length, (html.match(/<a /g) ?? []).length, html);
  assert.equal((html.match(/rel="noopener noreferrer"/g) ?? []).length, (html.match(/<a /g) ?? []).length, html);
  assert.ok(!/\s(?!href|title|target|rel)[a-z-]+=/.test(html.replace(/<span class="sr-only">/g, '<span>').replace(/<[^a][^>]*>/g, '')), html);
});

test('rehypeExternalLinks: limba textului ascuns vine din numele fișierului (.en.md => engleză, altfel română)', () => {
  const tree = () => root(el('p', {}, [el('a', { href: 'https://exemplu.ro' }, [text('x')])]));
  const run = (path) => {
    const t = tree();
    rehypeExternalLinks()(t, { path });
    return serialize(t);
  };
  assert.ok(run('/c/journal/a.en.md').includes('(opens in a new tab)'));
  assert.ok(run('/c/journal/a.ro.md').includes('(se deschide într-o filă nouă)'));
  assert.ok(run(undefined).includes('(se deschide într-o filă nouă)'));
});

test('pipeline real: link extern în forme markdown rare (în jurul unei imagini, autolink, de referință, cu formatare, pe rând) e marcat o singură dată; hostul site-ului nu', async () => {
  const hint = '<span class="sr-only"> (se deschide într-o filă nouă)</span>';
  const mark = (html, href) => html.includes(`<a href="${href}" target="_blank" rel="noopener noreferrer">`);
  const count = (html, fragment) => html.split(fragment).length - 1;

  // link în jurul unei imagini relative: imaginea rămâne, textul ascuns vine în link, după imagine
  const image = await render('[![Sigla](sigla.png)](https://exemplu.ro/sigla)');
  assert.ok(mark(image, 'https://exemplu.ro/sigla'), image);
  assert.ok(/<a [^>]*><img [^>]*alt="Sigla"[^>]*><span class="sr-only">[^<]*<\/span><\/a>/.test(image), image);

  // autolink
  const auto = await render('<https://exemplu.ro/auto>');
  assert.ok(mark(auto, 'https://exemplu.ro/auto') && count(auto, hint) === 1, auto);

  // link de referință
  const ref = await render('[text][r]\n\n[r]: https://exemplu.ro/ref');
  assert.ok(mark(ref, 'https://exemplu.ro/ref') && count(ref, hint) === 1, ref);

  // formatare în text și mai multe linkuri pe același rând: fiecare primește un singur text ascuns
  const rich = await render('[**bold** și _it_](https://a.example/x) apoi [b](https://b.example/y "t > u") și [c](/intern/)');
  assert.ok(mark(rich, 'https://a.example/x') && rich.includes('<strong>bold</strong>'), rich);
  // un `>` în title nu strică eticheta: target/rel vin după title, în aceeași etichetă
  assert.ok(rich.includes('<a href="https://b.example/y" title="t > u" target="_blank" rel="noopener noreferrer">b'), rich);
  assert.equal(count(rich, hint), 2, rich);
  assert.ok(rich.includes('<a href="/intern/">c</a>'), rich);

  // hostul site-ului (cu și fără www) nu e extern; un subdomeniu străin care conține numele site-ului, da
  const own = await render('[a](https://ai17hub.ro/x) [b](https://www.ai17hub.ro/y) [c](https://ai17hub.ro.evil.example/z)');
  assert.ok(own.includes('<a href="https://ai17hub.ro/x">a</a>') && own.includes('<a href="https://www.ai17hub.ro/y">b</a>'), own);
  assert.ok(mark(own, 'https://ai17hub.ro.evil.example/z') && count(own, hint) === 1, own);
});
