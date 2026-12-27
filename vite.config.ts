import { createHash } from 'node:crypto';
import { cpSync, mkdirSync, readFileSync, readdirSync, renameSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { defineConfig, type Plugin } from 'vite';

// The LAN preview and installed device shortcuts still boot the game at the root.
const hosted = process.env.VERCEL === '1';

function site(): Plugin {
  return {
    name: 'star-raiders-site',
    apply: 'build',
    writeBundle({ dir }) {
      if (!dir) throw new Error('Expected a build directory');
      const root = join(dir, 'index.html');
      if (hosted) {
        mkdirSync(join(dir, 'play'), { recursive: true });
        renameSync(root, join(dir, 'play/index.html'));
        writeFileSync(root, readFileSync('story/index.html', 'utf8')
          .replace('/* STYLE */', () => readFileSync('story/style.css', 'utf8')));
        const manifest = join(dir, 'manifest.webmanifest');
        // Keep the existing manifest URL, id and scope across upgrades.
        const data = JSON.parse(readFileSync(manifest, 'utf8'));
        writeFileSync(manifest, JSON.stringify({ ...data, start_url: './play/' }));
      }

      // Hash the final HTML too. Only the two documents and game dependencies
      // belong to the offline install. Story illustrations are network-only.
      const template = readFileSync('src/sw.template.js', 'utf8');
      const hash = createHash('sha256').update(template);
      const routes = hosted ? ['./', './play/'] : ['./'];
      const files = readdirSync(dir, { recursive: true, withFileTypes: true })
        .filter(entry => entry.isFile() && entry.name !== 'sw.js')
        .map(entry => relative(dir, join(entry.parentPath, entry.name)).replaceAll('\\', '/'))
        .sort();
      for (const name of files) hash.update(name).update(readFileSync(join(dir, name)));
      const precache = routes.concat(files.filter(name => !name.endsWith('.html')).map(name => './' + name));
      writeFileSync(join(dir, 'sw.js'), template
        .replace('__VERSION__', hash.digest('hex').slice(0, 12))
        .replace('__PRECACHE__', JSON.stringify(precache, null, 2)));
      if (hosted) cpSync('story/media', join(dir, 'story'), { recursive: true });
    },
  };
}

export default defineConfig({
  base: hosted ? '/' : './',
  plugins: [site()],
});
