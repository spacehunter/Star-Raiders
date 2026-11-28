import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { defineConfig, type Plugin } from 'vite';

/** Every file under a folder, as paths relative to it with forward slashes. */
function filesUnder(dir: string): string[] {
  const out: string[] = [];
  const walk = (d: string) => {
    for (const name of readdirSync(d)) {
      const p = join(d, name);
      if (statSync(p).isDirectory()) walk(p);
      else out.push(relative(dir, p).split('\\').join('/'));
    }
  };
  walk(dir);
  return out;
}

/**
 * Phase 13 offline play: emit sw.js with the build's file list as its precache, versioned by a
 * hash of those files, so a new build replaces the old cache.
 */
function serviceWorker(): Plugin {
  return {
    name: 'star-raiders-sw',
    apply: 'build',
    generateBundle(_options, bundle) {
      const files = new Set<string>(['./']);
      for (const name of Object.keys(bundle)) if (!name.endsWith('.map')) files.add(`./${name}`);
      for (const name of filesUnder('public')) files.add(`./${name}`);
      const hash = createHash('sha256');
      for (const [name, item] of Object.entries(bundle)) {
        hash.update(name);
        hash.update(item.type === 'chunk' ? item.code : typeof item.source === 'string' ? item.source : Buffer.from(item.source));
      }
      for (const name of filesUnder('public')) hash.update(readFileSync(join('public', name)));
      const list = [...files].sort();
      const source = readFileSync('src/sw.template.js', 'utf8')
        .replace('__VERSION__', hash.digest('hex').slice(0, 12))
        .replace('__PRECACHE__', JSON.stringify(list, null, 2));
      this.emitFile({ type: 'asset', fileName: 'sw.js', source });
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [serviceWorker()],
});
