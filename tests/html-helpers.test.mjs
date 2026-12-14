import test from 'node:test';
import assert from 'node:assert/strict';
import { attrValues, decodeEntities, duplicateIds, hasLink, htmlSecurityProblems, mentionsHost, stripElements, stripHtmlComments } from './html-helpers.mjs';

test('stripElements: majuscule, închideri atipice, conținut cu <, neînchis, fără reasamblare', () => {
  const strip = (h) => stripElements(h, ['script', 'style']);
  assert.equal(strip('a<script>x</script>b'), 'a b');
  assert.equal(strip('a<SCRIPT type="x">D1</SCRIPT >b'), 'a b');
  assert.equal(strip('a<script>D1</script\t\n bar>b'), 'a b');
  assert.equal(strip('a<script>if (1 < 2 && "<b>") {}</script>b'), 'a b');
  assert.equal(strip('a<Style x>D1</STYLE\n>c'), 'a c');
  assert.equal(strip('a<script>D1 neînchis'), 'a ');
  assert.equal(strip('a<scripts>keep</scripts>b'), 'a<scripts>keep</scripts>b');
  assert.ok(!strip('<scr<script>x</script>ipt>y</script>').toLowerCase().includes('<script'));
});

test('decodeEntities: o singură trecere, fără dublă decodare', () => {
  assert.equal(decodeEntities('a &amp; b &quot;c&quot; &#39;d&#39; &lt;e&gt;'), `a & b "c" 'd' <e>`);
  assert.equal(decodeEntities('&amp;lt;'), '&lt;');
  assert.equal(decodeEntities('&amp;quot;'), '&quot;');
});

test('stripHtmlComments: scoate și comentariile care ar reapărea după o trecere', () => {
  assert.equal(stripHtmlComments('a<!-- x -->b'), 'ab');
  assert.equal(stripHtmlComments('a<!<!-- x -->-- y -->b'), 'ab');
  assert.ok(!stripHtmlComments('<!<!-- x -->--').includes('<!--'));
  assert.equal(stripHtmlComments('a<!-- nesfârșit'), 'a');
  assert.equal(stripHtmlComments('fără comentarii'), 'fără comentarii');
});

test('mentionsHost: potrivire pe nume complet de gazdă, nu pe subșir', () => {
  const host = 'challenges.cloudflare.com';
  assert.ok(mentionsHost('<script src="https://challenges.cloudflare.com/turnstile/v0/api.js">', host));
  assert.ok(mentionsHost('<link rel="preconnect" href="//challenges.cloudflare.com">', host));
  assert.ok(mentionsHost("const SRC = 'https://CHALLENGES.cloudflare.com/x'", host));
  assert.ok(mentionsHost('https://sub.challenges.cloudflare.com/x', host));
  assert.ok(mentionsHost('vezi challenges.cloudflare.com.', host));
  assert.ok(!mentionsHost('https://challenges.cloudflare.com.evil.example/x', host));
  assert.ok(!mentionsHost('https://notchallenges.cloudflare.com/x', host));
  assert.ok(!mentionsHost('<p>nicio referință</p>', host));
});

test('attrValues / hasLink: origine și cale exacte pe URL parsat', () => {
  const html = '<a href="https://wa.me/40746123553?text=a&amp;b" class="x">w</a><a href=\'https://wa.me/1\'>n</a>';
  assert.deepEqual(attrValues(html, 'href'), ['https://wa.me/40746123553?text=a&b']);
  assert.ok(hasLink(html, 'href', 'https://wa.me', '/40746123553'));
  assert.ok(!hasLink(html, 'href', 'https://wa.me', '/40746123554'));
  assert.ok(!hasLink('<a href="https://evil.example/https://wa.me/40746123553">x</a>', 'href', 'https://wa.me', '/40746123553'));
  assert.ok(!hasLink('<a href="https://wa.me.evil.example/40746123553">x</a>', 'href', 'https://wa.me', '/40746123553'));
});

test('htmlSecurityProblems: scripturi JSON și /_astro/*.js trec; restul, on*=, javascript:, iframe sunt prinse', () => {
  const curat =
    '<script type="application/ld+json">{"a":"javascript:x"}</script><script type="application/json" id="d">{}</script>' +
    '<script type="module" src="/_astro/Nav.astro_x.Abc-1.js"></script><!-- <iframe onclick="x"> --><a href="/x">ok</a>';
  assert.deepEqual(htmlSecurityProblems(curat), []);
  const rau = [
    ['<script>alert(1)</script>', /<script nepermis/],
    ['<script type="text/javascript">1</script>', /<script nepermis/],
    ['<script src="https://rau.example/x.js"></script>', /<script nepermis/],
    ['<script type="module" src="/_astro/../x.js"></script>', /<script nepermis/],
    ['<SCRIPT>1</SCRIPT>', /<script nepermis/],
    ['<img src=x onerror="alert(1)">', /on\*=/],
    ['<a href="/x"\nONCLICK="1">x</a>', /on\*=/],
    ['<a href="JaVaScRiPt:alert(1)">x</a>', /javascript:/],
    ['<iframe src="x"></iframe>', /<iframe/],
  ];
  for (const [html, expected] of rau) {
    const problems = htmlSecurityProblems(html, 'p.html');
    assert.ok(problems.length > 0 && problems.every((p) => p.startsWith('p.html: ')) && expected.test(problems.join('\n')), `${html} -> ${problems}`);
  }
});

test('duplicateIds: id repetat e prins; id-urile din comentarii și din scripturi nu contează', () => {
  assert.deepEqual(duplicateIds('<h2 id="a">x</h2><p id="b"></p><h2 id="a"></h2>'), ['a']);
  assert.deepEqual(duplicateIds('<h2 id="a"></h2><!-- <p id="a"> --><script type="application/json">{"x":"<i id=\\"a\\">"}</script>'), []);
});
