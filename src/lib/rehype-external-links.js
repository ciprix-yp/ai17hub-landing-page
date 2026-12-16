// Plugin rehype: linkurile externe din markdown (`<a href="https://…">`) se deschid în filă nouă, cu `rel="noopener noreferrer"`
// și textul ascuns „(se deschide într-o filă nouă)”, ca la celelalte linkuri externe ale site-ului.
// Rulează DUPĂ `rehype-sanitize` (vezi `markdown-options.js`): sanitizarea scoate `target`/`rel` din orice sursă, deci ce pune
// pluginul ăsta nu poate fi scos și nu poate fi pus de text neîncrezător. Lucrează pe arborele hast (fără regex pe HTML, fără `set:html`).
// Limba textului ascuns vine din numele fișierului (`<cheie>.<ro|en>.md`).
import { isExternalHref } from './external-links.ts';
import { t } from './i18n.ts';

/** Limba unui fișier de conținut din sufixul `.en.md` / `.ro.md`; implicit RO. */
function langOf(path) {
  return /\.en\.md$/.test(String(path ?? '')) ? 'en' : 'ro';
}

function visit(node, hint) {
  if (node.type === 'element' && node.tagName === 'a') {
    const href = node.properties?.href;
    if (typeof href === 'string' && isExternalHref(href.trim())) {
      node.properties = { ...node.properties, target: '_blank', rel: ['noopener', 'noreferrer'] };
      node.children.push({
        type: 'element',
        tagName: 'span',
        properties: { className: ['sr-only'] },
        children: [{ type: 'text', value: ` ${hint}` }],
      });
    }
  }
  if (Array.isArray(node.children)) for (const child of node.children) visit(child, hint);
}

export function rehypeExternalLinks() {
  return (tree, file) => {
    visit(tree, t(langOf(file?.path), 'events.opensNew'));
  };
}
