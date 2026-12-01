// robots.txt: căutarea AI e permisă, antrenarea e blocată. Parser minimal după RFC 9309 (fără dependențe):
// grupurile cu același user-agent se îmbină, se alege cel mai specific grup (potrivire exactă, fără majuscule),
// iar în grup câștigă regula cu calea cea mai lungă (la egalitate, Allow).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const text = readFileSync(fileURLToPath(new URL('../public/robots.txt', import.meta.url)), 'utf8');

/** Întoarce { groups: Map<agent minuscul, [{ allow, path }]>, sitemaps: string[], directives: string[] }. */
function parse(src) {
  const groups = new Map();
  const sitemaps = [];
  const directives = [];
  let agents = [];
  let inAgents = false;
  for (const raw of src.split(/\r?\n/)) {
    const line = raw.split('#')[0].trim();
    if (!line) continue;
    const sep = line.indexOf(':');
    assert.ok(sep > 0, `linie fără „:”: ${raw}`);
    const field = line.slice(0, sep).trim().toLowerCase();
    const value = line.slice(sep + 1).trim();
    directives.push(field);
    if (field === 'user-agent') {
      if (!inAgents) agents = [];
      agents.push(value.toLowerCase());
      for (const a of agents) if (!groups.has(a)) groups.set(a, []);
      inAgents = true;
    } else if (field === 'allow' || field === 'disallow') {
      assert.ok(agents.length > 0, `regulă fără user-agent: ${raw}`);
      inAgents = false;
      // „Disallow:” gol nu interzice nimic.
      if (value) for (const a of agents) groups.get(a).push({ allow: field === 'allow', path: value });
    } else if (field === 'sitemap') {
      sitemaps.push(value);
    } else {
      inAgents = false;
    }
  }
  return { groups, sitemaps, directives };
}

const robots = parse(text);

function allowed(agent, path) {
  const rules = robots.groups.get(agent.toLowerCase()) ?? robots.groups.get('*') ?? [];
  let best = null;
  for (const rule of rules) {
    if (!path.startsWith(rule.path)) continue;
    if (!best || rule.path.length > best.path.length || (rule.path.length === best.path.length && rule.allow)) best = rule;
  }
  return best ? best.allow : true;
}

const SEARCH_BOTS = [
  'Googlebot', 'bingbot', 'DuckDuckBot', 'DuckAssistBot', 'Applebot', 'OAI-SearchBot', 'ChatGPT-User', 'Claude-SearchBot',
  'Claude-User', 'PerplexityBot', 'Perplexity-User', 'MistralAI-Index', 'MistralAI-User', 'Amzn-SearchBot', 'Amzn-User',
  'meta-webindexer', 'meta-externalfetcher', 'facebookexternalhit',
];
const TRAINING_BOTS = [
  'GPTBot', 'ClaudeBot', 'CCBot', 'Google-Extended', 'Applebot-Extended', 'meta-externalagent', 'Amazonbot',
  'MistralAI-Training', 'Bytespider', 'FacebookBot', 'Omgilibot', 'anthropic-ai', 'Claude-Web', '__usage_ai-training',
];

test('robots.txt: fiecare bot de căutare / vizită cerută de utilizator are acces', () => {
  for (const bot of SEARCH_BOTS) {
    for (const path of ['/', '/en/', '/sitemap-index.xml']) assert.ok(allowed(bot, path), `${bot} blocat pe ${path}`);
  }
});

test('robots.txt: fiecare bot de antrenare (și semnalul __usage_ai-training) e blocat peste tot', () => {
  for (const bot of TRAINING_BOTS) {
    for (const path of ['/', '/en/', '/sitemap-index.xml']) assert.ok(!allowed(bot, path), `${bot} permis pe ${path}`);
  }
});

test('robots.txt: ceilalți roboți au acces (grupul *), iar parserul nu confundă Applebot cu Applebot-Extended', () => {
  assert.ok(allowed('SomeOtherBot', '/'));
  assert.ok(allowed('Applebot', '/') && !allowed('Applebot-Extended', '/'));
});

test('robots.txt: linia Sitemap exactă, fără Content-Signal (îl adaugă Cloudflare), fără directive necunoscute', () => {
  assert.deepEqual(robots.sitemaps, ['https://ai17hub.ro/sitemap-index.xml']);
  assert.ok(!robots.directives.includes('content-signal'), 'Content-Signal nu se pune aici');
  for (const field of new Set(robots.directives)) assert.ok(['user-agent', 'allow', 'disallow', 'sitemap'].includes(field), `directivă: ${field}`);
});
