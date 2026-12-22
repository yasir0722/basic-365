import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Plugin } from 'vite';

/**
 * Emits sw.js with the exact list of built files, so the whole app is
 * available offline after the first visit.
 */
export function serviceWorker(): Plugin {
  let publicDir = '';
  return {
    name: 'basic365-service-worker',
    apply: 'build',
    configResolved(config) {
      publicDir = config.publicDir;
    },
    generateBundle: {
      order: 'post',
      handler(_options, bundle) {
        const hash = createHash('sha256');
        const files = new Set<string>(['/']);
        for (const [name, item] of Object.entries(bundle)) {
          hash.update(name).update(item.type === 'chunk' ? item.code : item.source);
          if (name !== 'index.html') files.add(`/${name}`);
        }
        for (const name of readdirSync(publicDir)) {
          hash.update(name).update(readFileSync(join(publicDir, name)));
          files.add(`/${name}`);
        }
        const template = readFileSync(join(import.meta.dirname, 'src/sw.js'), 'utf8');
        hash.update(template);
        this.emitFile({
          type: 'asset',
          fileName: 'sw.js',
          source: template
            .replace('__VERSION__', hash.digest('hex').slice(0, 12))
            .replace('__FILES__', JSON.stringify([...files])),
        });
      },
    },
  };
}
