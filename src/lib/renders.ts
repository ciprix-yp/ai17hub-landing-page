import type { ImageMetadata } from 'astro';

// Toate randările din src/assets/renders, indexate după nume fără extensie ("render-03", "status-01").
// Astro le optimizează la build (webp, mai multe lățimi) prin <Image> sau getImage().
// render-09, render-15, supanta-05 și supanta-10 au „COMPANY NAME” în imagine: rămân în repo, dar sunt excluse de aici,
// ca să nu fie nici afișate, nici emise (originalul brut) în build.
const modules = import.meta.glob<{ default: ImageMetadata }>(
  [
    '../assets/renders/*.jpg',
    '!../assets/renders/render-09.jpg',
    '!../assets/renders/render-15.jpg',
    '!../assets/renders/supanta-05.jpg',
    '!../assets/renders/supanta-10.jpg',
  ],
  { eager: true }
);

const byName: Record<string, ImageMetadata> = {};
for (const [path, mod] of Object.entries(modules)) {
  const name = path.split('/').pop()?.replace(/\.jpg$/, '');
  if (name) byName[name] = mod.default;
}

/** Imaginea cu numele dat; aruncă la build dacă lipsește (nu lăsăm referințe moarte). */
export function render(name: string): ImageMetadata {
  const meta = byName[name];
  if (!meta) throw new Error(`Randare lipsă: src/assets/renders/${name}.jpg`);
  return meta;
}
