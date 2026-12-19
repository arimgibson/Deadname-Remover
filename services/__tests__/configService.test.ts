import { beforeEach, describe, expect, it } from 'vitest'
import { fakeBrowser } from 'wxt/testing/fake-browser'
import { defaultSettings, getConfig, setConfig } from '../configService'

describe('setConfig', () => {
  beforeEach(() => {
    fakeBrowser.reset()
  })

  it.each(['allowlist', 'blocklist'] as const)('should save localhost in the %s', async (list) => {
    const settings = { ...defaultSettings, [list]: ['localhost'] }

    await setConfig(settings)

    expect(await getConfig()).toEqual(settings)
  })

  it('should save a middle name with a blank proper name', async () => {
    const names = { ...defaultSettings.names, middle: [{ mappings: ['Marie', ''] as [string, string] }] }

    await setConfig({ ...defaultSettings, names })

    expect((await getConfig()).names).toEqual(names)
  })

  it('should reject a first name with a blank proper name', async () => {
    const names = { ...defaultSettings.names, first: [{ mappings: ['Jane', ''] as [string, string] }] }

    await expect(setConfig({ ...defaultSettings, names })).rejects.toThrow()
    expect(await getConfig()).toEqual(defaultSettings)
  })

  it('should drop fully blank middle name rows', async () => {
    const names = {
      ...defaultSettings.names,
      middle: [{ mappings: ['Marie', ''] as [string, string] }, { mappings: ['', ''] as [string, string] }],
    }

    await setConfig({ ...defaultSettings, names })

    expect((await getConfig()).names.middle).toEqual([{ mappings: ['Marie', ''] }])
  })
})
