import { afterEach, describe, expect, it, vi } from 'vitest'
import * as v from 'valibot'
import { validateNoRecursiveMappings, validateNoDuplicateDeadnames, validateNoSelfMappings, validURLMatcher, getHighlightCssError } from '../validations'
import { CustomHighlightColorSchema } from '../types'
import { highlightBackgroundByTheme } from '../constants'
import type { Names } from '../types'

describe('validURLMatcher', () => {
  it.each([
    'localhost',
    'localhost:3000',
    'localhost/admin*',
    'http://localhost',
    'http://localhost:3000/admin',
    'https://localhost:8080/',
    'LOCALHOST',
    'LOCALHOST:3000',
    'http://LOCALHOST',
    'example.com',
    '*.example.com',
    'example.com/path*',
    'https://example.com:8080/path',
  ])('should accept site pattern %s', (pattern) => {
    expect(validURLMatcher.match(pattern)).toBe(true)
  })

  it.each([
    '',
    'localhos',
    'localhostevil',
    'http://localhostevil',
    'ftp://localhost',
    'localhost/a path',
  ])('should reject invalid site pattern %s', (pattern) => {
    expect(validURLMatcher.match(pattern)).toBe(false)
  })
})

describe('validateNoDuplicateDeadnames', () => {
  it('should return true for no names provided', () => {
    const nameMappings: Names = {
      first: [],
      middle: [],
      last: [],
      email: [],
    }
    const result = validateNoDuplicateDeadnames(nameMappings)
    expect(result).toBe(true)
  })

  it('should return true for no duplicate deadnames', () => {
    const nameMappings: Names = {
      first: [{ mappings: ['John', 'Doe'] }],
      middle: [],
      last: [],
      email: [],
    }
    const result = validateNoDuplicateDeadnames(nameMappings)
    expect(result).toBe(true)
  })

  it('should return true for duplicate proper names in same category', () => {
    const nameMappings: Names = {
      first: [{ mappings: ['John', 'Doe'] }, { mappings: ['Smith', 'Doe'] }],
      middle: [],
      last: [],
      email: [],
    }
    const result = validateNoDuplicateDeadnames(nameMappings)
    expect(result).toBe(true)
  })

  it('should return true for duplicate proper names in different categories', () => {
    const nameMappings: Names = {
      first: [{ mappings: ['John', 'Doe'] }],
      middle: [{ mappings: ['Smith', 'Doe'] }],
      last: [],
      email: [],
    }
    const result = validateNoDuplicateDeadnames(nameMappings)
    expect(result).toBe(true)
  })

  it('should return true for no duplicate deadnames (complex case)', () => {
    const nameMappings: Names = {
      first: [{ mappings: ['John', 'Emma'] }, { mappings: ['Josh', 'Rachel'] }],
      middle: [{ mappings: ['Jessica', 'Rachel'] }, { mappings: ['Olivia', 'Emma'] }],
      last: [{ mappings: ['Smith', 'Rachel'] }, { mappings: ['Miller', 'Emma'] }],
      email: [],
    }
    const result = validateNoDuplicateDeadnames(nameMappings)
    expect(result).toBe(true)
  })

  it('should return false for duplicate deadnames in same category', () => {
    const nameMappings: Names = {
      first: [{ mappings: ['John', 'Doe'] }, { mappings: ['John', 'Smith'] }],
      middle: [],
      last: [],
      email: [],
    }
    const result = validateNoDuplicateDeadnames(nameMappings)
    expect(result).toBe(false)
  })

  it('should return false for duplicate deadnames in different categories', () => {
    const nameMappings: Names = {
      first: [{ mappings: ['John', 'Doe'] }],
      middle: [{ mappings: ['John', 'Smith'] }],
      last: [],
      email: [],
    }
    const result = validateNoDuplicateDeadnames(nameMappings)
    expect(result).toBe(false)
  })

  it('should return false for multiple duplicate deadnames', () => {
    const nameMappings: Names = {
      first: [{ mappings: ['John', 'Doe'] }, { mappings: ['John', 'Smith'] }],
      middle: [],
      last: [{ mappings: ['Smith', 'Doe'] }, { mappings: ['Smith', 'Smith'] }],
      email: [],
    }
    const result = validateNoDuplicateDeadnames(nameMappings)
    expect(result).toBe(false)
  })
})

describe('validateNoSelfMappings', () => {
  it('should return true for no names provided', () => {
    const nameMappings: Names = {
      first: [],
      middle: [],
      last: [],
      email: [],
    }
    const result = validateNoSelfMappings(nameMappings)
    expect(result).toBe(true)
  })

  it('should return true for no self mappings', () => {
    const nameMappings: Names = {
      first: [{ mappings: ['John', 'Doe'] }],
      middle: [],
      last: [],
      email: [],
    }
    const result = validateNoSelfMappings(nameMappings)
    expect(result).toBe(true)
  })

  it('should return false for self mappings in the same category', () => {
    const nameMappings: Names = {
      first: [{ mappings: ['John', 'John'] }],
      middle: [],
      last: [],
      email: [],
    }
    const result = validateNoSelfMappings(nameMappings)
    expect(result).toBe(false)
  })

  it('should return false for multiple self mappings', () => {
    const nameMappings: Names = {
      first: [{ mappings: ['John', 'Doe'] }, { mappings: ['Doe', 'Doe'] }],
      middle: [],
      last: [{ mappings: ['Smith', 'Smith'] }],
      email: [],
    }
    const result = validateNoSelfMappings(nameMappings)
    expect(result).toBe(false)
  })
})

describe('validateNoRecursiveMappings', () => {
  it('should return true for no names provided', () => {
    const nameMappings: Names = {
      first: [],
      middle: [],
      last: [],
      email: [],
    }
    const result = validateNoRecursiveMappings(nameMappings)
    expect(result).toBe(true)
  })

  it('should return true for no recursive mappings', () => {
    const nameMappings: Names = {
      first: [{ mappings: ['John', 'Doe'] }],
      middle: [],
      last: [{ mappings: ['Smith', 'Doe'] }],
      email: [],
    }
    const result = validateNoRecursiveMappings(nameMappings)
    expect(result).toBe(true)
  })

  it.each(['', '  '])('should not match a half-filled row to a removed name (%j)', (removed) => {
    const nameMappings: Names = {
      first: [{ mappings: ['', 'Jane'] }],
      middle: [{ mappings: ['Marie', removed] }],
      last: [],
      email: [],
    }
    expect(validateNoRecursiveMappings(nameMappings)).toBe(true)
  })

  it('should return true for multiple removed names', () => {
    const nameMappings: Names = {
      first: [],
      middle: [{ mappings: ['Marie', ''] }, { mappings: ['Rose', ''] }],
      last: [],
      email: [],
    }
    expect(validateNoRecursiveMappings(nameMappings)).toBe(true)
    expect(validateNoSelfMappings(nameMappings)).toBe(true)
    expect(validateNoDuplicateDeadnames(nameMappings)).toBe(true)
  })

  it('should still catch recursive and duplicate names alongside a removed name', () => {
    const recursive: Names = {
      first: [{ mappings: ['John', 'Marie'] }],
      middle: [{ mappings: ['Marie', ''] }],
      last: [],
      email: [],
    }
    expect(validateNoRecursiveMappings(recursive)).toBe(false)

    const duplicate: Names = {
      first: [{ mappings: ['Marie', 'Jane'] }],
      middle: [{ mappings: ['Marie', ''] }],
      last: [],
      email: [],
    }
    expect(validateNoDuplicateDeadnames(duplicate)).toBe(false)
  })

  it('should return false for same-category recursive mappings', () => {
    const nameMappings: Names = {
      first: [{ mappings: ['John', 'Doe'] }, { mappings: ['Doe', 'Smith'] }],
      middle: [],
      last: [],
      email: [],
    }
    const result = validateNoRecursiveMappings(nameMappings)
    expect(result).toBe(false)
  })

  it('should return false for cross-category recursive mappings', () => {
    const nameMappings: Names = {
      first: [{ mappings: ['John', 'Doe'] }],
      middle: [{ mappings: ['Doe', 'Smith'] }],
      last: [],
      email: [],
    }
    const result = validateNoRecursiveMappings(nameMappings)
    expect(result).toBe(false)
  })

  it('should return false for multiple cross-category mappings', () => {
    const nameMappings: Names = {
      first: [{ mappings: ['John', 'Doe'] }],
      middle: [{ mappings: ['Doe', 'Smith'] }],
      last: [{ mappings: ['Smith', 'John'] }],
      email: [],
    }
    const result = validateNoRecursiveMappings(nameMappings)
    expect(result).toBe(false)
  })
})

describe('getHighlightCssError', () => {
  // Tests run without the browser's `CSS` API (like the background service worker), so only the safety checks run here
  it.each(Object.values(highlightBackgroundByTheme))('should accept theme default %s', (value) => {
    expect(getHighlightCssError('background', value)).toBeNull()
  })

  it.each([
    'black',
    '#fff',
    '#ff00ff80',
    'rgb(0 0 0 / 50%)',
    'oklch(70% 0.1 200)',
    'color-mix(in oklch, red 40%, blue)',
    'linear-gradient(90deg, rgb(255, 0, 0) 0%, hsl(200 50% 50%) calc(50% + 10px), blue 100%)',
    'repeating-radial-gradient(circle, red, yellow 10%)',
    'linear-gradient(\n  90deg,\n  red,\n  blue\n)',
    'linear-gradient(90deg, red calc((100% - 20px) / 2), blue)',
    'linear-gradient(90deg, red calc(calc(100% - 20px) / 2), blue)',
  ])('should accept %s', (value) => {
    expect(getHighlightCssError('background', value)).toBeNull()
  })

  it.each([
    '',
    '   ',
    'red; } body { display: none',
    'red; display: none',
    'url(https://example.com/track.png)',
    'URL(https://example.com/track.png)',
    'linear-gradient(red, blue), url(x)',
    'image-set("a.png" 1x)',
    'var(--x)',
    'calc((var(--x)))',
    'attr(data-x)',
    'env(safe-area-inset-top)',
    '-webkit-gradient(linear, left top, right top, from(red), to(blue))',
    'red !important',
    '\\75rl(x)',
    'red /* comment */',
    '@import x',
    '<style>',
    'red\u0000',
    `#${'f'.repeat(600)}`,
  ])('should reject %j', (value) => {
    expect(getHighlightCssError('background', value)).toEqual(expect.any(String))
  })
})

describe('CustomHighlightColorSchema', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('should parse and trim valid values', () => {
    expect(v.parse(CustomHighlightColorSchema, {
      background: '  linear-gradient(90deg, red, blue)  ',
      color: 'black',
    })).toEqual({ background: 'linear-gradient(90deg, red, blue)', color: 'black' })
  })

  it('should save a value even if this browser doesn\'t support it', () => {
    vi.stubGlobal('CSS', { supports: () => false })
    const value = { background: 'rgb(from red r g b)', color: 'black' }

    expect(getHighlightCssError('background', value.background)).toEqual(expect.any(String))
    expect(v.safeParse(CustomHighlightColorSchema, value).success).toBe(true)
  })

  it('should reject unsafe values', () => {
    expect(v.safeParse(CustomHighlightColorSchema, { background: 'url(x)', color: 'black' }).success).toBe(false)
    expect(v.safeParse(CustomHighlightColorSchema, { background: 'red', color: 'black; x: y' }).success).toBe(false)
  })
})
