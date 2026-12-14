// Plugin rehype: pune `id` pe titlurile h2–h4 (slug din text), ÎNAINTE de rehype-sanitize. Sanitizarea prefixează
// id-ul cu `md-` (clobber), deci ID-urile din markdown nu pot coincide cu cele ale paginii (`aplica`, `turnstile` etc.).
// `rehypeHeadingIds` din Astro păstrează un id deja setat (string), deci `headings[].slug` iese tot cu prefix.
import GithubSlugger from 'github-slugger';

const HEADINGS = new Set(['h2', 'h3', 'h4']);

/** Textul unui nod hast (doar noduri `text`, recursiv). */
function textOf(node) {
  if (node.type === 'text') return node.value;
  return Array.isArray(node.children) ? node.children.map(textOf).join('') : '';
}

/** Parcurge arborele și setează `properties.id` pe h2–h4; slugger nou per document (deci id-uri unice în document). */
export function rehypeMarkdownHeadingIds() {
  return (tree) => {
    const slugger = new GithubSlugger();
    const walk = (node) => {
      if (node.type === 'element' && HEADINGS.has(node.tagName)) {
        node.properties = { ...node.properties, id: slugger.slug(textOf(node)) };
      }
      if (Array.isArray(node.children)) node.children.forEach(walk);
    };
    walk(tree);
  };
}
