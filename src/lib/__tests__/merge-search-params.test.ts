import { describe, it, expect } from 'vitest'
import { mergeSearchParams } from '../merge-search-params'

describe('mergeSearchParams', () => {
  it('sets, removes and preserves params', () => {
    expect(mergeSearchParams('?game=PTCG&page=2', { q: 'a b', page: null })).toBe('game=PTCG&q=a+b')
  })

  it('returns an empty string when every param is removed', () => {
    expect(mergeSearchParams('?q=x', { q: null })).toBe('')
  })
})
