// Sanitizarea markdown-ului din colecții: schema (unitar, pe arbori hast), pipeline-ul real al Astro (același
// `createMarkdownProcessor` și aceleași opțiuni ca astro.config.mjs) și configurația în sine.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createMarkdownProcessor } from '@astrojs/markdown-remark';
import rehypeSanitize from 'rehype-sanitize';
import config from '../astro.config.mjs';
import { MARKDOWN_SCHEMA } from '../src/lib/markdown-sanitize.js';
import { MARKDOWN_OPTIONS } from '../src/lib/markdown-options.js';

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

test('`id="aplica"` nu ajunge în output (fără clobbering DOM)', () => {
  const out = sanitize(root(el('h2', { id: 'aplica' }, [text('Aplică')]), el('a', { href: '#x', name: 'aplica' }, [text('x')])));
  assert.ok(!out.includes('aplica"'), out);
  assert.ok(!/\sid=/.test(out), out);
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
    ),
  );
  for (const href of links) assert.ok(out.includes(`href="${href}"`), `${href}: ${out}`);
  assert.ok(out.includes('src="/imagini/poza.jpg"') && out.includes('alt="Poză"'), out);
  assert.ok(out.includes('src="https://exemplu.ro/p.png"'), out);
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
  assert.deepEqual(MARKDOWN_SCHEMA.protocols, { href: ['http', 'https', 'mailto', 'tel'], src: ['http', 'https'] });
  assert.equal(MARKDOWN_SCHEMA.clobberPrefix, 'md-');
  assert.deepEqual(MARKDOWN_SCHEMA.strip, ['script', 'style']);
  assert.equal(MARKDOWN_SCHEMA.attributes['*'], undefined, 'fără atribute globale (class/style/id)');
});

// --- pipeline real: același procesor ca Astro, aceleași opțiuni ca astro.config.mjs --------------------------------------------

const render = async (markdown) => {
  const processor = await createMarkdownProcessor(MARKDOWN_OPTIONS);
  return (await processor.render(markdown)).code;
};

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
      '![Poză](https://exemplu.ro/p.png)\n',
    ].join('\n'),
  );
  for (const fragment of ['<h2', '<strong>bold</strong>', '<em>italic</em>', 'href="https://exemplu.ro/a"', 'href="mailto:office@exemplu.ro"', 'href="tel:+40700000000"', '<ul>', '<ol>', '<table>', '<th align="left">', '<td align="right">', '<blockquote>', '<pre><code>', 'src="https://exemplu.ro/p.png"']) {
    assert.ok(html.includes(fragment), `lipsește ${fragment}:\n${html}`);
  }
  assert.ok(!/\sclass=/.test(html), html);
});

// --- configurația -----------------------------------------------------------------------------------------------------------

test('config: rehype-sanitize e ULTIMUL plugin rehype și HTML-ul brut e oprit', () => {
  const { markdown } = config;
  assert.equal(markdown.syntaxHighlight, false);
  assert.equal(markdown.processor.name, 'unified');
  const { rehypePlugins, remarkRehype } = markdown.processor.options;
  assert.equal(remarkRehype.allowDangerousHtml, false);
  const last = rehypePlugins.at(-1);
  assert.ok(Array.isArray(last), 'ultimul plugin are opțiuni');
  assert.equal(last[0], rehypeSanitize);
  assert.equal(last[1], MARKDOWN_SCHEMA);
  // Nimic altceva de config nu poate fi adăugat după el din greșeală pe calea veche.
  assert.deepEqual(config.markdown.rehypePlugins ?? [], []);
});
