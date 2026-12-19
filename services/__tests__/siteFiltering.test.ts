import { describe, expect, it, beforeEach } from 'vitest'
import { normalizeSiteHost, SiteFiltering, updateSiteLists } from '../siteFiltering'
import type { UserSettings } from '@/utils/types'

// Mock window.location
const mockLocation = {
  hostname: '',
  port: '',
  pathname: '',
  get host() {
    return this.port ? `${this.hostname}:${this.port}` : this.hostname
  },
}

Object.defineProperty(globalThis, 'window', {
  value: {
    location: mockLocation,
  },
  writable: true,
})

const baseConfigWithoutDefaultAllow: Omit<UserSettings, 'defaultAllowMode'> = {
  names: { first: [], middle: [], last: [], email: [] },
  enabled: true,
  stealthMode: false,
  hideDebugInfo: false,
  blockContentBeforeDone: false,
  highlightReplacedNames: false,
  syncSettingsAcrossDevices: false,
  theme: 'trans',
  customHighlightColor: null,
  toggleKeybinding: null,
  allowlist: [],
  blocklist: [],
} as const

describe('normalizeSiteHost', () => {
  it('should strip www prefix', () => {
    expect(normalizeSiteHost('www.example.com')).toBe('example.com')
  })

  it('should leave hostname unchanged when there is no www prefix', () => {
    expect(normalizeSiteHost('example.com')).toBe('example.com')
  })

  it('should keep the port', () => {
    expect(normalizeSiteHost('www.example.com:8080')).toBe('example.com:8080')
  })
})

describe('updateSiteLists', () => {
  it.each([
    { match: 'localhost', site: 'localhost:3000' },
    { match: 'localhost:3000', site: 'localhost:3000' },
    { match: 'localhost:3000/admin', site: 'localhost:3000' },
    { match: '*.example.com', site: 'mail.example.com' },
    { match: 'Example.com', site: 'example.com' },
  ])('should remove the matched entry $match while on $site', ({ match, site }) => {
    const entries = ['other.com', match]

    expect(updateSiteLists({
      allowlist: entries,
      blocklist: [],
      parsingStatus: { site, allowMatch: match, blockMatch: null },
      action: 'remove',
      list: 'allowlist',
    })).toEqual({ allowlist: ['other.com'], blocklist: [] })

    expect(updateSiteLists({
      allowlist: [],
      blocklist: entries,
      parsingStatus: { site, allowMatch: null, blockMatch: match },
      action: 'remove',
      list: 'blocklist',
    })).toEqual({ allowlist: [], blocklist: ['other.com'] })
  })

  it('should leave the other list and less specific entries alone when removing', () => {
    expect(updateSiteLists({
      allowlist: ['localhost', 'localhost:3000/admin'],
      blocklist: ['localhost:3000'],
      parsingStatus: { site: 'localhost:3000', allowMatch: 'localhost:3000/admin', blockMatch: 'localhost:3000' },
      action: 'remove',
      list: 'allowlist',
    })).toEqual({ allowlist: ['localhost'], blocklist: ['localhost:3000'] })
  })

  it.each(['allowlist', 'blocklist'] as const)('should add the site with its port to the %s and drop it from the other list', (list) => {
    const otherList = list === 'allowlist' ? 'blocklist' : 'allowlist'

    expect(updateSiteLists({
      allowlist: [],
      blocklist: [],
      [otherList]: ['localhost', 'localhost:3000'],
      parsingStatus: { site: 'localhost:3000', allowMatch: null, blockMatch: null },
      action: 'add',
      list,
    })).toEqual({ [list]: ['localhost:3000'], [otherList]: ['localhost'] })
  })
})

describe('SiteFiltering', () => {
  let siteFiltering: SiteFiltering

  beforeEach(() => {
    siteFiltering = new SiteFiltering()
  })

  describe('getMostSpecificMatch', () => {
    // Access private method for testing via type assertion
    const getMostSpecificMatch = (list: string[], site: string): string | null => {
      // @ts-expect-error - accessing private method for testing
      return siteFiltering.getMostSpecificMatch(list, site)
    }

    describe('exact matches', () => {
      it('should match exact domain', () => {
        const result = getMostSpecificMatch(['example.com'], 'example.com')
        expect(result).toBe('example.com')
      })

      it('should match exact path', () => {
        const result = getMostSpecificMatch(['example.com/admin'], 'example.com/admin')
        expect(result).toBe('example.com/admin')
      })
    })

    describe('domain boundary matching', () => {
      it('should match domain at path boundary', () => {
        const result = getMostSpecificMatch(['google.com'], 'google.com/maps')
        expect(result).toBe('google.com')
      })

      it('should match domain at query boundary', () => {
        const result = getMostSpecificMatch(['google.com'], 'google.com?q=search')
        expect(result).toBe('google.com')
      })

      it('should match domain at fragment boundary', () => {
        const result = getMostSpecificMatch(['google.com'], 'google.com#section')
        expect(result).toBe('google.com')
      })

      it('should NOT match partial domain names', () => {
        const result = getMostSpecificMatch(['google.com'], 'google.com.evil.com')
        expect(result).toBeNull()
      })
    })

    describe('path boundary matching', () => {
      it('should match path at exact boundary', () => {
        const result = getMostSpecificMatch(['google.com/maps'], 'google.com/maps/directions')
        expect(result).toBe('google.com/maps')
      })

      it('should match path at query boundary', () => {
        const result = getMostSpecificMatch(['google.com/search'], 'google.com/search?q=test')
        expect(result).toBe('google.com/search')
      })

      it('should match path at fragment boundary', () => {
        const result = getMostSpecificMatch(['google.com/docs'], 'google.com/docs#section')
        expect(result).toBe('google.com/docs')
      })

      it('should NOT match partial path segments', () => {
        const result = getMostSpecificMatch(['google.com/ma'], 'google.com/maps')
        expect(result).toBeNull()
      })

      it('should NOT match partial path segments (longer case)', () => {
        const result = getMostSpecificMatch(['google.com/map'], 'google.com/maps')
        expect(result).toBeNull()
      })
    })

    describe('multiple matches - most specific wins', () => {
      it('should return longest matching domain', () => {
        const list = ['example.com', 'subdomain.example.com']
        const result = getMostSpecificMatch(list, 'subdomain.example.com/page')
        expect(result).toBe('subdomain.example.com')
      })

      it('should return longest matching path', () => {
        const list = ['example.com', 'example.com/admin', 'example.com/admin/users']
        const result = getMostSpecificMatch(list, 'example.com/admin/users/profile')
        expect(result).toBe('example.com/admin/users')
      })

      it('should prefer path match over domain match', () => {
        const list = ['example.com', 'example.com/admin']
        const result = getMostSpecificMatch(list, 'example.com/admin/dashboard')
        expect(result).toBe('example.com/admin')
      })
    })

    describe('no matches', () => {
      it('should return null when no patterns match', () => {
        const result = getMostSpecificMatch(['facebook.com'], 'google.com')
        expect(result).toBeNull()
      })

      it('should return null for empty list', () => {
        const result = getMostSpecificMatch([], 'google.com')
        expect(result).toBeNull()
      })
    })

    describe('wildcard patterns', () => {
      it('should match simple wildcard at end', () => {
        const result = getMostSpecificMatch(['google.com/ma*'], 'google.com/maps')
        expect(result).toBe('google.com/ma*')
      })

      it('should match wildcard at end of path (google.com/* matching google.com/maps)', () => {
        const result = getMostSpecificMatch(['google.com/*'], 'google.com/maps')
        expect(result).toBe('google.com/*')
      })

      it('should match wildcard in middle', () => {
        const result = getMostSpecificMatch(['google.com/*/admin'], 'google.com/user/admin')
        expect(result).toBe('google.com/*/admin')
      })

      it('should match wildcard at start', () => {
        const result = getMostSpecificMatch(['*.google.com'], 'mail.google.com')
        expect(result).toBe('*.google.com')
      })

      it('should match multiple wildcards', () => {
        const result = getMostSpecificMatch(['*.google.com/*'], 'mail.google.com/inbox')
        expect(result).toBe('*.google.com/*')
      })

      it('should match wildcard across path boundaries', () => {
        const result = getMostSpecificMatch(['google.com/ma*'], 'google.com/maps/directions')
        expect(result).toBe('google.com/ma*')
      })

      it('should respect boundary rules with wildcards', () => {
        const result = getMostSpecificMatch(['google.com/ma*'], 'google.com/mail')
        expect(result).toBe('google.com/ma*')
      })

      it('should NOT match wildcard when literal part does not match', () => {
        const result = getMostSpecificMatch(['google.com/admin*'], 'google.com/maps')
        expect(result).toBeNull()
      })

      it('should prefer longer wildcard matches', () => {
        const list = ['google.com/*', 'google.com/ma*', 'google.com/maps*']
        const result = getMostSpecificMatch(list, 'google.com/maps/directions')
        expect(result).toBe('google.com/maps*')
      })

      it('should prefer wildcard matches over exact matches if they are the same length', () => {
        const list = ['google.com/maps*', 'google.com/maps']
        const result = getMostSpecificMatch(list, 'google.com/maps')
        // Longer pattern should be preferred (google.com/maps* is more specific than google.com/maps)
        expect(result).toBe('google.com/maps*')
      })
    })
  })

  describe('shouldParseSite', () => {
    beforeEach(() => {
      // Reset window.location mock
      mockLocation.hostname = 'example.com'
      mockLocation.port = ''
      mockLocation.pathname = '/page'
    })

    describe('defaultAllowMode = true', () => {
      const baseConfig = { ...baseConfigWithoutDefaultAllow, defaultAllowMode: true }

      it('should parse when no matches exist', () => {
        const config: UserSettings = { ...baseConfig, allowlist: [], blocklist: [] }
        const result = siteFiltering.shouldParseSite({ config })

        expect(result).toEqual({
          shouldParse: true,
          allowMatch: null,
          blockMatch: null,
          reason: 'enabled',
        })
      })

      it('should not parse when blocked and no allowlist override', () => {
        const config: UserSettings = { ...baseConfig, blocklist: ['example.com'] }
        const result = siteFiltering.shouldParseSite({ config })

        expect(result).toEqual({
          shouldParse: false,
          allowMatch: null,
          blockMatch: 'example.com',
          reason: 'blocked_by_blocklist',
        })
      })

      it('should parse when allowlist overrides blocklist (allowlist more specific)', () => {
        const config: UserSettings = {
          ...baseConfig,
          allowlist: ['example.com/page'],
          blocklist: ['example.com'],
        }
        const result = siteFiltering.shouldParseSite({ config })

        expect(result).toEqual({
          shouldParse: true,
          allowMatch: 'example.com/page',
          blockMatch: 'example.com',
          reason: 'allowed_by_allowlist',
        })
      })

      it('should not parse when blocklist more specific than allowlist', () => {
        const config: UserSettings = {
          ...baseConfig,
          allowlist: ['example.com'],
          blocklist: ['example.com/page'],
        }
        const result = siteFiltering.shouldParseSite({ config })

        expect(result).toEqual({
          shouldParse: false,
          allowMatch: 'example.com',
          blockMatch: 'example.com/page',
          reason: 'blocked_by_blocklist',
        })
      })

      it('should parse when allowlist and blocklist have equal specificity (tie favors allowlist)', () => {
        mockLocation.hostname = 'example.com'
        mockLocation.pathname = '/admin'

        const config: UserSettings = {
          ...baseConfig,
          allowlist: ['example.com/admin'],
          blocklist: ['example.com/admin'],
        }
        const result = siteFiltering.shouldParseSite({ config })

        expect(result).toEqual({
          shouldParse: true,
          allowMatch: 'example.com/admin',
          blockMatch: 'example.com/admin',
          reason: 'allowed_by_allowlist',
        })
      })

      it('should not parse when specific site is in blocklist (google.com/maps example)', () => {
        // Set up location to simulate being on google.com/maps
        mockLocation.hostname = 'google.com'
        mockLocation.pathname = '/maps'

        const config: UserSettings = {
          ...baseConfig,
          allowlist: [],
          blocklist: ['google.com/maps'],
        }
        const result = siteFiltering.shouldParseSite({ config })

        expect(result).toEqual({
          shouldParse: false,
          allowMatch: null,
          blockMatch: 'google.com/maps',
          reason: 'blocked_by_blocklist',
        })
      })
    })

    describe('defaultAllowMode = false', () => {
      const baseConfig: UserSettings = { ...baseConfigWithoutDefaultAllow, defaultAllowMode: false }

      it('should not parse when not in allowlist', () => {
        const config: UserSettings = { ...baseConfig, allowlist: [], blocklist: [] }
        const result = siteFiltering.shouldParseSite({ config })

        expect(result).toEqual({
          shouldParse: false,
          allowMatch: null,
          blockMatch: null,
          reason: 'blocked_by_default',
        })
      })

      it('should parse when in allowlist and no blocklist match', () => {
        const config: UserSettings = { ...baseConfig, allowlist: ['example.com'] }
        const result = siteFiltering.shouldParseSite({ config })

        expect(result).toEqual({
          shouldParse: true,
          allowMatch: 'example.com',
          blockMatch: null,
          reason: 'allowed_by_allowlist',
        })
      })

      it('should parse when allowlist more specific than blocklist', () => {
        const config: UserSettings = {
          ...baseConfig,
          allowlist: ['example.com/page'],
          blocklist: ['example.com'],
        }
        const result = siteFiltering.shouldParseSite({ config })

        expect(result).toEqual({
          shouldParse: true,
          allowMatch: 'example.com/page',
          blockMatch: 'example.com',
          reason: 'allowed_by_allowlist',
        })
      })

      it('should not parse when blocklist more specific than allowlist', () => {
        const config: UserSettings = {
          ...baseConfig,
          allowlist: ['example.com'],
          blocklist: ['example.com/page'],
        }
        const result = siteFiltering.shouldParseSite({ config })

        expect(result).toEqual({
          shouldParse: false,
          allowMatch: 'example.com',
          blockMatch: 'example.com/page',
          reason: 'blocked_by_blocklist',
        })
      })

      it('should parse when google.com/ma prefix is allowed and defaultAllowMode is false', () => {
        // Set up location to simulate being on google.com/maps
        mockLocation.hostname = 'google.com'
        mockLocation.pathname = '/maps'

        const config: UserSettings = {
          ...baseConfig,
          allowlist: ['google.com/ma*'], // This should now match /maps with wildcard support
          blocklist: [],
        }
        const result = siteFiltering.shouldParseSite({ config })

        // With wildcard support, this should now match
        expect(result).toEqual({
          shouldParse: true,
          allowMatch: 'google.com/ma*',
          blockMatch: null,
          reason: 'allowed_by_allowlist',
        })
      })

      it('should parse when google.com/maps is explicitly allowed and defaultAllowMode is false', () => {
        // Set up location to simulate being on google.com/maps
        mockLocation.hostname = 'google.com'
        mockLocation.pathname = '/maps'

        const config: UserSettings = {
          ...baseConfig,
          allowlist: ['google.com/maps'], // Exact match should work
          blocklist: [],
        }
        const result = siteFiltering.shouldParseSite({ config })

        expect(result).toEqual({
          shouldParse: true,
          allowMatch: 'google.com/maps',
          blockMatch: null,
          reason: 'allowed_by_allowlist',
        })
      })
    })

    describe('URL processing', () => {
      it.each(['allowlist', 'blocklist'] as const)('should apply the %s to localhost', (list) => {
        mockLocation.hostname = 'localhost'
        mockLocation.pathname = '/page'

        const config: UserSettings = {
          ...baseConfigWithoutDefaultAllow,
          defaultAllowMode: list === 'blocklist',
          [list]: ['localhost'],
        }

        const result = siteFiltering.shouldParseSite({ config })

        expect(result).toEqual({
          shouldParse: list === 'allowlist',
          allowMatch: list === 'allowlist' ? 'localhost' : null,
          blockMatch: list === 'blocklist' ? 'localhost' : null,
          reason: list === 'allowlist' ? 'allowed_by_allowlist' : 'blocked_by_blocklist',
        })
      })

      it.each([
        { pattern: 'LOCALHOST', hostname: 'localhost', matches: true },
        { pattern: 'Example.com/admin', hostname: 'example.com', matches: true },
        { pattern: '*.Example.com', hostname: 'mail.example.com', matches: true },
        { pattern: 'example.com/Admin', hostname: 'example.com', matches: false },
      ])('should ignore case in the hostname but not the path for $pattern', ({ pattern, hostname, matches }) => {
        mockLocation.hostname = hostname
        mockLocation.pathname = '/admin'

        const result = siteFiltering.shouldParseSite({
          config: { ...baseConfigWithoutDefaultAllow, defaultAllowMode: false, allowlist: [pattern] },
        })

        expect(result.allowMatch).toBe(matches ? pattern : null)
      })

      it('should strip www prefix from hostname', () => {
        mockLocation.hostname = 'www.example.com'
        mockLocation.pathname = '/page'

        const config: UserSettings = { ...baseConfigWithoutDefaultAllow, defaultAllowMode: false, allowlist: ['example.com/page'] }

        const result = siteFiltering.shouldParseSite({ config })

        expect(result).toEqual({
          shouldParse: true,
          allowMatch: 'example.com/page',
          blockMatch: null,
          reason: 'allowed_by_allowlist',
        })
      })

      it('should handle root path correctly', () => {
        mockLocation.hostname = 'example.com'
        mockLocation.pathname = '/'

        const config: UserSettings = { ...baseConfigWithoutDefaultAllow, defaultAllowMode: false, allowlist: ['example.com'] }

        const result = siteFiltering.shouldParseSite({ config })

        expect(result).toEqual({
          shouldParse: true,
          allowMatch: 'example.com',
          blockMatch: null,
          reason: 'allowed_by_allowlist',
        })
      })
    })

    describe('ports', () => {
      it.each([
        // Entries without a port match every port
        { pattern: 'localhost', url: 'localhost', matches: true },
        { pattern: 'localhost', url: 'localhost:3000', matches: true },
        { pattern: 'localhost/admin', url: 'localhost:3000/admin', matches: true },
        { pattern: 'example.com', url: 'www.example.com:8080', matches: true },
        { pattern: '*.example.com', url: 'mail.example.com:8080', matches: true },
        // Entries with a port only match that port
        { pattern: 'localhost:3000', url: 'localhost:3000', matches: true },
        { pattern: 'localhost:3000', url: 'localhost:3000/admin', matches: true },
        { pattern: 'LOCALHOST:3000', url: 'localhost:3000', matches: true },
        { pattern: 'localhost:3000', url: 'localhost:4000', matches: false },
        { pattern: 'localhost:3000', url: 'localhost:30001', matches: false },
        { pattern: 'localhost:3000', url: 'localhost', matches: false },
        { pattern: 'example.com:8080', url: 'example.com:8080', matches: true },
        { pattern: 'example.com:8080', url: 'www.example.com:8080/page', matches: true },
        { pattern: 'example.com:8080', url: 'example.com:9090', matches: false },
        { pattern: '*.example.com:8080', url: 'mail.example.com:8080', matches: true },
        { pattern: '*.example.com:8080', url: 'mail.example.com:9090', matches: false },
        // Entries with a port and path only match that path on that port
        { pattern: 'localhost:3000/admin', url: 'localhost:3000/admin/users', matches: true },
        { pattern: 'localhost:3000/admin', url: 'localhost:3000/other', matches: false },
        { pattern: 'localhost:3000/admin', url: 'localhost:4000/admin', matches: false },
        { pattern: 'localhost:3000/ad*', url: 'localhost:3000/admin', matches: true },
      ])('should return matches=$matches for $pattern on $url', ({ pattern, url, matches }) => {
        const { hostname, port, pathname } = new URL(`http://${url}`)
        Object.assign(mockLocation, { hostname, port, pathname })

        const allowResult = siteFiltering.shouldParseSite({
          config: { ...baseConfigWithoutDefaultAllow, defaultAllowMode: false, allowlist: [pattern] },
        })
        const blockResult = siteFiltering.shouldParseSite({
          config: { ...baseConfigWithoutDefaultAllow, defaultAllowMode: true, blocklist: [pattern] },
        })

        expect(allowResult).toMatchObject({ shouldParse: matches, allowMatch: matches ? pattern : null })
        expect(blockResult).toMatchObject({ shouldParse: !matches, blockMatch: matches ? pattern : null })
      })

      it.each([
        { allow: 'localhost:3000', block: 'localhost', port: '3000', shouldParse: true },
        { allow: 'localhost:3000', block: 'localhost', port: '4000', shouldParse: false },
        { allow: 'localhost', block: 'localhost:3000', port: '3000', shouldParse: false },
        { allow: 'localhost', block: 'localhost:3000', port: '4000', shouldParse: true },
      ])('should return shouldParse=$shouldParse on port $port when allowing $allow and blocking $block', ({ allow, block, port, shouldParse }) => {
        Object.assign(mockLocation, { hostname: 'localhost', port, pathname: '/' })

        const result = siteFiltering.shouldParseSite({
          config: { ...baseConfigWithoutDefaultAllow, defaultAllowMode: true, allowlist: [allow], blocklist: [block] },
        })

        expect(result.shouldParse).toBe(shouldParse)
      })
    })
  })
})
