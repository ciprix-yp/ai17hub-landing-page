// Acces la colecții cu validarea încrucișată (chei în ambele limbi, slug-uri unice, slug-uri din harta de rute).
// Paginile de conținut trebuie să folosească `getContent`, nu `getCollection` direct.
import { getCollection } from 'astro:content';
import { assertValidContent, keyFromFilePath, langFromFilePath, type ContentLang } from './content-validate.ts';
import { COLLECTIONS, type CollectionName } from './content-schemas.ts';

/** Intrările unei colecții într-o limbă, cu `key` derivat din fișier; aruncă dacă conținutul nu e coerent. */
export async function getContent<C extends CollectionName>(name: C, lang: ContentLang) {
  const infos = [];
  const mine = [];
  for (const c of COLLECTIONS) {
    for (const entry of await getCollection(c)) {
      const filePath = entry.filePath;
      if (filePath === undefined) throw new Error(`Intrarea „${entry.id}” din colecția „${c}” nu are filePath (loader fără fișiere?)`);
      const info = { collection: c, key: keyFromFilePath(filePath), lang: langFromFilePath(filePath), slug: entry.data.slug };
      infos.push(info);
      if (c === name && info.lang === lang) mine.push({ key: info.key, lang, entry });
    }
  }
  assertValidContent(infos);
  return mine as { key: string; lang: ContentLang; entry: Awaited<ReturnType<typeof getCollection<C>>>[number] }[];
}
