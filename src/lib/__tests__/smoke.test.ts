import { describe, expect, it } from 'vitest'
import { formatExalts } from '../prices'

describe('test setup', () => {
  it('runs', () => {
    expect(formatExalts(12)).toBe('12 ex')
  })
})
