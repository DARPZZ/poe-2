import { useEffect, useState } from 'react'
import { checkOffers, currencyName, describePlan, type Flip, type Offer } from '../lib/arbitrage'

/** One source for the amounts shown, checked and copied in both layouts. */
export function useTradePlan(loop: Flip, budget: number) {
  const route = `${loop.path.join('>')}|${loop.plan.start}|${loop.feePerTrade}`
  const [draft, setDraft] = useState<{ route: string; values: Offer[] }>()
  const offers = draft?.route === route ? draft.values : undefined
  const [copiedText, setCopiedText] = useState('')
  const [failedText, setFailedText] = useState('')
  const { plan, error } = offers ? checkOffers(loop, budget, offers) : { plan: loop.plan }
  const spread = `${(loop.feePerTrade * 100).toFixed(1)}%`
  const steps = plan ? describePlan(plan) : []
  const text = plan ? [
    loop.path.map(currencyName).join(' → '),
    offers ? 'Edited offers' : `Snapshot estimate with ${spread} spread per trade`,
    ...steps.map((s, i) => i < plan.trades.length ? `${i + 1}. ${s}` : s),
    'Check rates, stock and gold costs in game.',
  ].join('\n') : ''

  useEffect(() => {
    if (!copiedText) return
    const id = window.setTimeout(() => setCopiedText(''), 1600)
    return () => window.clearTimeout(id)
  }, [copiedText])

  async function copy() {
    if (!text) return
    try {
      await navigator.clipboard.writeText(text)
      setCopiedText(text)
      setFailedText('')
    } catch {
      setFailedText(text)
    }
  }

  function toggleOffers() {
    setFailedText('')
    setDraft(offers ? undefined : {
      route,
      values: loop.plan.trades.map((t) => ({ give: String(t.give), get: String(t.get) })),
    })
  }

  function editOffer(index: number, field: keyof Offer, value: string) {
    setDraft((current) => current?.route === route ? {
      route,
      values: current.values.map((offer, i) => i === index ? { ...offer, [field]: value } : offer),
    } : current)
  }

  return {
    plan, error, spread, steps, offers, toggleOffers, editOffer, copy,
    copied: !!text && text === copiedText, failed: !!text && text === failedText,
  }
}
