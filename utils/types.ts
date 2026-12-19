import * as v from 'valibot'
import {
  validateNoDuplicateDeadnames,
  validateNoRecursiveMappings,
  validateNoSelfMappings,
  validURLMatcher,
  getHighlightCssSafetyError,
} from './validations'

const trimmedString = v.pipe(v.string(), v.trim(), v.nonEmpty())
export const trimmedEmail = v.pipe(trimmedString, v.email())
const NameTuple = v.tuple([trimmedString, trimmedString])
// Blank proper name is allowed for middle names, removes without replacing
const MiddleNameTuple = v.tuple([trimmedString, v.pipe(v.string(), v.trim())])
const EmailTuple = v.tuple([trimmedEmail, trimmedEmail])
const validURL = v.pipe(trimmedString, v.check(url => validURLMatcher.match(url), 'Invalid URL'))
const validAllowBlockListUrl = v.pipe(validURL, v.maxLength(253, 'Domain name is too long'))

/**
 * Represents a mapping of proper names to deadnames.
 * Each tuple represents one mapping of a proper name to a deadname.
 * @example
 * ["jack", "jackie"]  // deadname, properName
 * ["jack", ""]  // removes the deadname without replacing it (middle names only)
 */
export type NameTuple = v.InferOutput<typeof NameTuple | typeof EmailTuple>

const NameEntry = v.object({
  mappings: NameTuple,
})
const MiddleNameEntry = v.object({
  mappings: MiddleNameTuple,
})
const EmailEntry = v.object({
  mappings: EmailTuple,
})

export type NameEntry = v.InferOutput<typeof NameEntry>
export type EmailEntry = v.InferOutput<typeof EmailEntry>

export interface Names {
  first: NameEntry[]
  middle: NameEntry[]
  last: NameEntry[]
  email: EmailEntry[]
}

export const themes = [{
  label: 'Trans',
  value: 'trans',
}, {
  label: 'Non-Binary',
  value: 'non-binary',
}, {
  label: 'High Contrast (Yellow)',
  value: 'high-contrast',
}] as const

// Only checks that the value is safe, not whether this browser understands it. Otherwise a value that one
// browser doesn't support would stop every other setting from saving.
const highlightCssValue = v.pipe(
  v.string(),
  v.trim(),
  v.rawCheck(({ dataset, addIssue }) => {
    if (!dataset.typed) return
    const error = getHighlightCssSafetyError(dataset.value)
    if (error) addIssue({ message: error })
  }),
)
// Keys are named after the CSS properties they set
export const CustomHighlightColorSchema = v.object({
  background: highlightCssValue,
  color: highlightCssValue,
})
export type CustomHighlightColor = v.InferOutput<typeof CustomHighlightColorSchema>

export interface SettingsKey {
  label: string
  value: string
  advanced: boolean
  description: string
}

export const ToggleKeybinding = v.object({
  key: v.string(),
  alt: v.boolean(),
  ctrl: v.boolean(),
  shift: v.boolean(),
  meta: v.boolean(),
})

export const UserSettings = v.object({
  names: v.pipe(
    v.object({
      first: v.array(NameEntry),
      middle: v.array(MiddleNameEntry),
      last: v.array(NameEntry),
      email: v.array(EmailEntry),
    }),
    v.check(validateNoDuplicateDeadnames, 'Duplicate deadnames found'),
    v.check(validateNoSelfMappings, 'Self mappings found'),
    v.check(validateNoRecursiveMappings, 'Recursive mappings found'),
  ),
  enabled: v.boolean(),
  stealthMode: v.boolean(),
  hideDebugInfo: v.boolean(),
  blockContentBeforeDone: v.boolean(),
  highlightReplacedNames: v.boolean(),
  syncSettingsAcrossDevices: v.boolean(),
  theme: v.union(themes.map(x => v.literal(x.value))),
  customHighlightColor: v.union([v.null(), CustomHighlightColorSchema]),
  toggleKeybinding: v.union([v.null(), ToggleKeybinding]),
  defaultAllowMode: v.boolean(),
  allowlist: v.array(validAllowBlockListUrl),
  blocklist: v.array(validAllowBlockListUrl),
})

export type UserSettings = v.InferOutput<typeof UserSettings>

// UserSettings storage version history to match WXT's storage versioning
// Current version is always "UserSettings", inferred from Valibot schema
export interface UserSettingsStorageVersion1 {
  enabled: boolean
  names: {
    first: NameEntry[]
    middle: NameEntry[]
    last: NameEntry[]
  }
  stealthMode: boolean
  blockContentBeforeDone: boolean
  highlightReplacedNames: boolean
  syncSettingsAcrossDevices: boolean
  theme: 'trans' | 'non-binary' | 'high-contrast'
}
// Version 2 types are identical to version 1
export type UserSettingsStorageVersion2 = UserSettingsStorageVersion1
export interface UserSettingsStorageVersion3 extends UserSettingsStorageVersion2 {
  hideDebugInfo: boolean
}
export interface UserSettingsStorageVersion4 extends UserSettingsStorageVersion3 {
  names: {
    first: NameEntry[]
    middle: NameEntry[]
    last: NameEntry[]
    email: EmailEntry[]
  }
  toggleKeybinding: {
    key: string
    alt: boolean
    ctrl: boolean
    shift: boolean
    meta: boolean
  } | null
}
export interface UserSettingsStorageVersion5 extends UserSettingsStorageVersion4 {
  defaultAllowMode: boolean
  allowlist: string[]
  blocklist: string[]
}

export type ReplacementsMap = Map<RegExp, string>

export interface ParsingStatus {
  isParsing: boolean
  reason?: 'extension_disabled' | 'blocked_by_blocklist' | 'allowed_by_allowlist' | 'blocked_by_default' | 'enabled'
  site?: string
  timestamp?: number
  allowMatch?: string | null
  blockMatch?: string | null
}

export interface Message {
  type: string
  data: unknown
}
