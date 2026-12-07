import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { defineConfig, loadEnv, type Plugin } from 'vite'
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

/** Serves api/sync during `npm run dev`, as Vercel does in production. */
function devApi(): Plugin {
  return {
    name: 'dev-api',
    apply: 'serve',
    configureServer(server) {
      Object.assign(process.env, loadEnv(server.config.mode, process.cwd(), 'UPSTASH_'))
      server.middlewares.use('/api/sync', async (req, res) => {
        try {
          const chunks: Buffer[] = []
          for await (const c of req) chunks.push(c as Buffer)
          const { handleSync } = await server.ssrLoadModule('/lib/sync-handler.ts')
          const headers = new Headers()
          for (const [k, v] of Object.entries(req.headers)) if (typeof v === 'string') headers.set(k, v)
          const response: Response = await handleSync(new Request(`http://localhost${req.originalUrl}`, {
            method: req.method, headers, body: chunks.length ? Buffer.concat(chunks) : undefined,
          }))
          res.statusCode = response.status
          response.headers.forEach((v, k) => res.setHeader(k, v))
          res.end(await response.text())
        } catch (e) {
          server.config.logger.error(String(e))
          res.statusCode = 500
          res.end('{"error":"Server error"}')
        }
      })
    },
  }
}

export default defineConfig({
  plugins: [react(), tailwindcss(), offline(), devApi()],
  resolve: { alias: { '@': path.resolve(import.meta.dirname, './src') } },
})
