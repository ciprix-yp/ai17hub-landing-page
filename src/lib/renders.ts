import type { ImageMetadata } from 'astro';

// Toate randările din src/assets/renders, indexate după nume fără extensie ("render-03", "status-01").
// Astro le optimizează la build (webp, mai multe lățimi) prin <Image> sau getImage().
const modules = import.meta.glob<{ default: ImageMetadata }>('../assets/renders/*.jpg', { eager: true });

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
