// Fetches the official PoE 2 trade stat ids once and writes a trimmed copy to src/data/trade-stats.json.
// Run manually (node scripts/update-trade-stats.mjs) after a patch/league start. Not used at runtime.
import { writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'

const URL_STATS = 'https://www.pathofexile.com/api/trade2/data/stats'
const OUT = fileURLToPath(new URL('../src/data/trade-stats.json', import.meta.url))
const UA = 'poe2-craft-advisor/0.1 (fan-made, static site)'
const KEEP = new Set(['explicit', 'implicit', 'fractured', 'desecrated', 'rune', 'enchant'])

async function get(url, extraHeaders = {}) {
  const res = await fetch(url, { headers: { 'User-Agent': UA, ...extraHeaders } })
  if (!res.ok) throw new Error(`${url} -> HTTP ${res.status}`)
  return res.json()
}

let data
try {
  data = await get(URL_STATS)
} catch (e) {
  console.warn('First attempt failed:', e.message, '- retrying with Accept: application/json')
  data = await get(URL_STATS, { Accept: 'application/json' })
}

const out = []
for (const group of data.result ?? []) {
  for (const e of group.entries ?? []) {
    // Use the id prefix: the rune group reports type 'augment' but ids are 'rune.*'.
    const type = String(e.id).split('.')[0]
    if (!KEEP.has(type)) continue
    const row = { id: e.id, text: e.text, type }
    out.push(row)
  }
}
out.sort((a, b) => a.id.localeCompare(b.id))
await writeFile(OUT, JSON.stringify(out) + '\n')
const counts = out.reduce((m, r) => ((m[r.type] = (m[r.type] ?? 0) + 1), m), {})
console.log(`Wrote ${out.length} stats to ${OUT}`, counts)
