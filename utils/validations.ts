import type { NameEntry, Names, NameTuple } from './types'
import { filterEmptyNamePairs } from './index'

/**
 * Checks if there are any duplicate deadnames across all name categories (first, middle, last)
 * @param nameMappings - Object containing arrays of NameEntry for each name category
 * @returns boolean - true if no duplicates found, false if duplicates exist
 */
export function validateNoDuplicateDeadnames(nameMappings: Names) {
  const filteredNameMappings = filterEmptyNamePairs(nameMappings)

  const deadnames = (Object.values(filteredNameMappings).flat() as NameEntry[]).flatMap(({ mappings }) => mappings[0].toLowerCase())
  const uniqueDeadnames = new Set(deadnames)
  return uniqueDeadnames.size === deadnames.length
}

/**
 * Checks if there are any self mappings (e.g. "John" -> "John")
 * @param nameMappings - Object containing arrays of NameEntry for each name category
 * @returns boolean - true if no self mappings found, false if self mappings exist
 */
export function validateNoSelfMappings(nameMappings: Names) {
  const filteredNameMappings = filterEmptyNamePairs(nameMappings)

  const nameTuples: NameTuple[] = (Object.values(filteredNameMappings).flat() as NameEntry[]).map(({ mappings }) => mappings)
  const hasSelfMapping = nameTuples.some(item => item[0].toLowerCase() === item[1].toLowerCase())
  return !hasSelfMapping
}

/**
 * Checks if there are any recursive mappings (e.g. "John" -> "Doe" and "Doe" -> "John")
 * @param nameMappings - Object containing arrays of NameEntry for each name category
 * @returns boolean - true if no recursive mappings found, false if recursive mappings exist
 */
export function validateNoRecursiveMappings(nameMappings: Names) {
  const filteredNameMappings = filterEmptyNamePairs(nameMappings)
  const nameEntries = Object.values(filteredNameMappings).flat() as NameEntry[]

  // Create a Map of lowercase live names to their indices. Blank live names (removals) are skipped
  const liveNameMap = new Map(
    nameEntries
      .map((entry, index) => [entry.mappings[1].toLowerCase(), index] as const)
      .filter(([liveName]) => liveName.trim() !== ''),
  )

  // Check if any dead name exists as a live name (excluding self)
  const recursiveMappings = nameEntries.some((entry, i) => {
    const matchingLiveNameIndex = liveNameMap.get(entry.mappings[0].toLowerCase())
    return matchingLiveNameIndex !== undefined && matchingLiveNameIndex !== i
  })

  return !recursiveMappings
}

export const validURLMatcher = {
  match: (url: string) => {
    // Allow wildcard patterns and flexible domain/path matching for site filtering
    // Supports: domain.com, *.domain.com, domain.com/path*, https://domain.com, localhost, etc.
    // Require a boundary after localhost so unrelated single-label hosts remain invalid.
    return /^(https?:\/\/)?(?:localhost(?=[:/?#]|$)|[\w*.-]+\.[\w*.-]+)([/\w*._~:/?#[\]@!$&'()+,;=%-]*)?$/i.test(url)
  },
}

export const maxHighlightCssValueLength = 500

// The only CSS functions allowed in a custom highlight. Anything else (url(), var(), attr(), etc.) is blocked
// so a value can't load something from the internet or read from the page.
const allowedHighlightCssFunctions = new Set([
  'linear-gradient',
  'radial-gradient',
  'conic-gradient',
  'repeating-linear-gradient',
  'repeating-radial-gradient',
  'repeating-conic-gradient',
  'rgb',
  'rgba',
  'hsl',
  'hsla',
  'hwb',
  'lab',
  'lch',
  'oklab',
  'oklch',
  'color',
  'color-mix',
  'calc',
])

// Characters that could let a value break out of its property, add !important, or sneak in escapes or strings.
// Control characters are blocked too, except tabs and newlines so pasting a multi-line gradient still works.
// eslint-disable-next-line no-control-regex
const forbiddenHighlightCssCharacters = /[;{}<>\\"'@!\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/

export type HighlightCssProperty = 'background' | 'color'

/**
 * Checks that a custom highlight CSS value is safe to use. This doesn't ask the browser whether it
 * understands the value, so the result is the same in every browser. That's why the settings schema uses
 * this one: a value saved on a newer browser won't fail to save on an older one.
 * @param value - The CSS value (e.g. `linear-gradient(90deg, red, blue)`)
 * @returns An error message, or null if the value is safe
 */
export function getHighlightCssSafetyError(value: string): string | null {
  const trimmed = value.trim()
  if (trimmed === '') return 'Enter a value'
  if (trimmed.length > maxHighlightCssValueLength) {
    return `Must be ${String(maxHighlightCssValueLength)} characters or fewer`
  }

  // Anything that looks like a function call has to be on the allowed list. A bare `(` is just grouping, like in calc()
  const hasDisallowedFunction = [...trimmed.matchAll(/([\w-]+)\s*\(/g)]
    .some(match => !allowedHighlightCssFunctions.has((match[1] ?? '').toLowerCase()))
  if (forbiddenHighlightCssCharacters.test(trimmed) || trimmed.includes('/*') || hasDisallowedFunction) {
    return 'Only colors and gradients are allowed (no url(), var(), semicolons, quotes, or comments)'
  }

  return null
}

/**
 * Checks that a custom highlight CSS value is safe and that this browser understands it. The options page
 * uses it to show errors, and the content script uses it to fall back to the theme if a value won't work.
 * The browser check is skipped where the `CSS` API doesn't exist (the background service worker).
 * @param property - The CSS property the value is for
 * @param value - The CSS value (e.g. `linear-gradient(90deg, red, blue)`)
 * @returns An error message, or null if the value is valid
 */
export function getHighlightCssError(property: HighlightCssProperty, value: string): string | null {
  const safetyError = getHighlightCssSafetyError(value)
  if (safetyError) return safetyError

  if (typeof CSS !== 'undefined' && !CSS.supports(property, value.trim())) {
    return property === 'color'
      ? 'Not a valid CSS color (gradients aren\'t supported for text)'
      : 'Not a valid CSS background value'
  }

  return null
}

export function isValidHighlightCss(property: HighlightCssProperty, value: string) {
  return getHighlightCssError(property, value) === null
}
