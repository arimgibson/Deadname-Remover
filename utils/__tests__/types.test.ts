import { describe, expect, it } from 'vitest'
import * as v from 'valibot'
import { defaultSettings } from '@/services/configService'
import { UserSettings, type Names } from '../types'

function parseNames(names: Partial<Names>) {
  return v.safeParse(UserSettings, {
    ...defaultSettings,
    names: { ...defaultSettings.names, ...names },
  })
}

describe('UserSettings names', () => {
  it.each(['', '  '])('should accept a blank middle proper name (%j) and store it trimmed', (properName) => {
    const result = parseNames({ middle: [{ mappings: ['Marie', properName] }] })

    expect(result.success).toBe(true)
    expect((result.output as UserSettings).names.middle).toEqual([{ mappings: ['Marie', ''] }])
  })

  it.each([
    ['first', 'Jane'],
    ['last', 'Doe'],
    ['email', 'jane@example.com'],
  ] as const)('should reject a blank proper name for %s', (category, deadname) => {
    expect(parseNames({ [category]: [{ mappings: [deadname, ''] }] }).success).toBe(false)
    expect(parseNames({ [category]: [{ mappings: [deadname, '  '] }] }).success).toBe(false)
  })

  it.each([
    ['first', 'Jane'],
    ['middle', 'Marie'],
    ['last', 'Doe'],
    ['email', 'jane@example.com'],
  ] as const)('should reject a blank deadname for %s', (category, properName) => {
    expect(parseNames({ [category]: [{ mappings: ['', properName] }] }).success).toBe(false)
    expect(parseNames({ [category]: [{ mappings: ['  ', properName] }] }).success).toBe(false)
  })

  it('should reject a middle name row containing only whitespace', () => {
    expect(parseNames({ middle: [{ mappings: [' ', ' '] }] }).success).toBe(false)
  })
})
