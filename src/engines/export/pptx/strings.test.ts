import { describe, expect, it } from 'vitest'
import { createPptxT } from '../../../cli/i18n'
import { buildPptxStrings } from './strings'

describe('buildPptxStrings', () => {
  it('fills the deck strings from a standalone i18n instance', () => {
    const t = createPptxT('fr')
    const s = buildPptxStrings(t, 'estate.xlsx', '2026-06-20', 'rvtools')
    expect(typeof s.deckTitle).toBe('string')
    expect(s.deckTitle.length).toBeGreaterThan(0)
    expect(typeof s.title.title).toBe('string')
  })

  it('translates the replication slide strings in FR and EN', () => {
    const fr = buildPptxStrings(
      createPptxT('fr'),
      'lo.xlsx',
      '2026-12-05',
      'liveoptics',
    ).replication
    const en = buildPptxStrings(
      createPptxT('en'),
      'lo.xlsx',
      '2026-12-05',
      'liveoptics',
    ).replication
    expect(fr.title.length).toBeGreaterThan(0)
    expect(en.title.length).toBeGreaterThan(0)
    expect(fr.title).not.toBe(en.title)
    for (const s of [fr, en]) {
      expect(s.rttNote).toContain('5 ms')
      expect(s.rttNote).toContain('5.2')
      expect(s.labels.peak.length).toBeGreaterThan(0)
      expect(s.window({ start: 'S', end: 'E' })).toMatch(/S.*E/)
    }
  })
})
