// Verificare de tip pentru `astro check` (fără efect la runtime, nu e importat de nicio pagină):
// fiecare colecție trebuie să aibă tipul propriei scheme, nu uniunea tuturor.
import type { CollectionEntry } from 'astro:content';

export function contentTypesCheck(pkg: CollectionEntry<'packages'>, post: CollectionEntry<'journal'>, page: CollectionEntry<'pages'>): unknown[] {
  // @ts-expect-error `price` există doar la `packages`, nu la `pages`
  const wrong = page.data.price;
  return [pkg.data.price, post.data.date, wrong];
}
