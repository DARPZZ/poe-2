import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { pathToFileURL, fileURLToPath } from 'node:url'
import { defineConfig, type Plugin } from 'vite'

const LIVE_TTL_MS = 30 * 60 * 1000

/** Dev-only: GET /api/live-prices -> fetchSnapshot() from scripts/price-sources.mjs (Node side, so no CORS). */
function livePricesDevApi(): Plugin {
  let cache: { at: number; body: string } | undefined
  let inflight: Promise<string> | undefined
  const modulePath = fileURLToPath(new URL('./scripts/price-sources.mjs', import.meta.url))

  async function load(): Promise<string> {
    // Cache-bust so edits to the script are picked up without restarting the dev server.
    const mod = await import(/* @vite-ignore */ `${pathToFileURL(modulePath).href}?t=${Date.now()}`)
    const snap = await mod.fetchSnapshot({ league: process.env.POE_LEAGUE })
    return JSON.stringify(snap)
  }

  return {
    name: 'live-prices-dev-api',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use('/api/live-prices', (req, res, next) => {
        if (req.method !== 'GET') return next()
        const send = (status: number, body: string) => {
          res.statusCode = status
          res.setHeader('Content-Type', 'application/json')
          res.setHeader('Cache-Control', 'no-store')
          res.end(body)
        }
        if (cache && Date.now() - cache.at < LIVE_TTL_MS) return send(200, cache.body)
        inflight ??= load().finally(() => (inflight = undefined))
        inflight.then(
          (body) => {
            cache = { at: Date.now(), body }
            send(200, body)
          },
          (err: unknown) => send(502, JSON.stringify({ error: err instanceof Error ? err.message : String(err) })),
        )
      })
    },
  }
}

// https://vite.dev/config/
export default defineConfig({
  base: process.env.VITE_BASE ?? '/',
  plugins: [react(), tailwindcss(), livePricesDevApi()],
})
