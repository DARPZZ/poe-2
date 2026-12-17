#!/usr/bin/env node
// Writes public/prices.json from live sources.
// Usage: node scripts/update-prices.mjs ["League Name"]   (or env POE2_LEAGUE)
// On any failure the existing file is kept and the process exits 0, so builds never break.

import { readFile, writeFile, rename } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { fetchSnapshot } from './price-sources.mjs'

const OUT = fileURLToPath(new URL('../public/prices.json', import.meta.url))

async function main() {
  const league = process.argv[2] || process.env.POE2_LEAGUE || undefined
  let snap
  try {
    snap = await fetchSnapshot({ league })
    const n = Object.keys(snap.exalts).length
    if (n < 10) throw new Error(`only ${n} prices`)
    if (!(snap.divineInExalts > 0) || !(snap.exalts['divine-orb'] > 0)) throw new Error('divine price missing')
  } catch (e) {
    const exists = await readFile(OUT, 'utf8').then(() => true, () => false)
    console.warn(`WARNING: price update failed: ${e.message}. ${exists ? 'Keeping existing public/prices.json.' : 'No prices.json written.'}`)
    return
  }
  await writeFile(OUT + '.tmp', JSON.stringify(snap, null, 2) + '\n')
  await rename(OUT + '.tmp', OUT)
  // Rolling currency history for the Market view. Must never break the price update.
  try {
    // Hourly poe2scout points since the newest one (one consistent source); falls back to this snapshot.
    const { updateHistory } = await import('./price-history.mjs')
    const { history, mode, added } = await updateHistory(snap)
    console.log(`price-history.json (${mode}): +${added} points, ${history.points.length} points x ${history.ids.length} ids`)
  } catch (e) {
    console.warn(`WARNING: price history not updated: ${e.message}`)
  }
  // Currency-exchange pair rates for the arbitrage finder. Must never break the price update.
  try {
    const { updateExchangePairs } = await import('./exchange-pairs.mjs')
    const pairs = await updateExchangePairs({ league: snap.league, prices: snap })
    console.log(`exchange-pairs.json: ${pairs.pairs.length} pairs from ${pairs.source}`)
  } catch (e) {
    console.warn(`WARNING: exchange pairs not updated (keeping old file): ${e.message}`)
  }
  const pick = ['divine-orb', 'chaos-orb', 'orb-of-annulment', 'fracturing-orb', 'perfect-exalted-orb']
  console.log(`Wrote ${Object.keys(snap.exalts).length} prices (${Object.keys(snap.extra ?? {}).length} named) from ${snap.source}, league "${snap.league}"`)
  console.log(`1 Divine = ${snap.divineInExalts} ex`)
  for (const id of pick) if (snap.exalts[id]) console.log(`  ${id}: ${snap.exalts[id]} ex`)
  const uniques = Object.entries(snap.uniques ?? {})
  console.log(uniques.length ? `${uniques.length} unique prices` : 'No unique prices (optional; skipped)')
  for (const [name, v] of uniques.slice(0, 5)) console.log(`  ${name}: ${v} ex`)
  const bases = Object.entries(snap.bases ?? {})
  console.log(bases.length ? `${bases.length} base type prices` : 'No base type prices (no public PoE 2 source; optional)')
  for (const [name, pts] of bases.slice(0, 5)) console.log(`  ${name}: ${pts.map((p) => `ilvl ${p.ilvl}+ ${p.exalts} ex`).join(', ')}`)
}

main().catch((e) => {
  console.warn(`WARNING: ${e.message}`)
})
