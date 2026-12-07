import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

/** Writes sw.js listing every built file, so the app works offline after one visit. */
function offline(): Plugin {
  return {
    name: 'offline',
    apply: 'build',
    generateBundle(_, bundle) {
      const publicFiles = ['favicon.svg', 'manifest.webmanifest', 'apple-touch-icon.png', 'icon-192.png', 'icon-512.png']
      const files = ['/index.html', ...[...Object.keys(bundle), ...publicFiles].map((f) => `/${f}`)]
        .filter((f, i, all) => all.indexOf(f) === i)
        .sort()
      const template = readFileSync(path.resolve(import.meta.dirname, 'sw.template.js'), 'utf8')
      // Built file names carry content hashes; public files and the worker are hashed by content.
      const hash = createHash('sha256').update(files.join('\n')).update(template)
      for (const f of publicFiles) hash.update(readFileSync(path.resolve(import.meta.dirname, 'public', f)))
      const version = hash.digest('hex').slice(0, 12)
      const source = template
        .replace('__VERSION__', version)
        .replace('__FILES__', JSON.stringify(files, null, 2))
      this.emitFile({ type: 'asset', fileName: 'sw.js', source })
    },
  }
}

export default defineConfig({
  plugins: [react(), tailwindcss(), offline()],
  resolve: { alias: { '@': path.resolve(import.meta.dirname, './src') } },
})
