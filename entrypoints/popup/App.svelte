<script lang="ts">
  import { onMount } from 'svelte'
  import {
    getConfig,
    setConfig,
    defaultSettings,
    setupConfigListener,
  } from '@/services/configService'
  import { checkForStealthUpgradeNotification, clearStealthUpgradeNotification } from '@/utils/migrations'
  import { errorLog, formatKeyboardShortcut, registerKeyboardShortcut } from '@/utils'
  import type { UserSettings } from '@/utils/types'
  import { themes } from '@/utils/types'
  import { generalSettingKeys, siteFilteringSettingKeys } from '@/utils/constants'
  import toast, { Toaster } from 'svelte-french-toast'
  import StealthMode from '@/components/StealthMode.svelte'
  import WarningIcon from '@/components/WarningIcon.svelte'
  import InfoIcon from '@/components/MediumInfoIcon.svelte'
  import type { ParsingStatus } from '@/utils/types'
  import { siteFiltering } from '@/services/siteFiltering'

  let settings: UserSettings = $state(defaultSettings)

  let isLoading = $state(true)
  let firstSettingsLoaded = $state(false)
  let previousStealthMode = false
  let upgradeVersion = $state<string | null>(null)
  let keyboardListener: ((event: KeyboardEvent) => void) | null = null
  let parsingStatus = $state<ParsingStatus | null>(null)
  let showMatchDetails = $state(false)

  const availableSettings = [
    ...generalSettingKeys.filter(setting => !setting.advanced),
    ...siteFilteringSettingKeys,
  ]
  type PopupSetting = (typeof availableSettings)[number]
  type PopupSettingValue = PopupSetting['value']

  const popupOrder: PopupSettingValue[] = [
    'enabled',
    'defaultAllowMode',
    'highlightReplacedNames',
    'stealthMode',
    'blockContentBeforeDone',
    'syncSettingsAcrossDevices',
  ]

  const settingsToShow: PopupSetting[] = [
    ...popupOrder.flatMap(value => availableSettings.find(setting => setting.value === value) ?? []),
    ...availableSettings.filter(setting => !popupOrder.includes(setting.value)),
  ]

  onMount(() => {
    // Use a non-async function for onMount that returns the cleanup directly
    void (async () => {
      const config = await getConfig()
      parsingStatus = await siteFiltering.getParsingStatus()
      settings = config
      isLoading = false
      firstSettingsLoaded = true
      previousStealthMode = settings.stealthMode

      // Set up keyboard shortcut
      keyboardListener = await registerKeyboardShortcut({
        config: settings,
        listener: keyboardListener,
      })

      upgradeVersion = await checkForStealthUpgradeNotification()
      if (upgradeVersion) {
        toast(`Extension upgraded to v${upgradeVersion}! Visit options page for more information.`, {
          icon: InfoIcon,
          position: 'bottom-right',
          className: 'h-10 text-sm',
          duration: 5000,
        })
        await clearStealthUpgradeNotification()
      }
    })()

    // Return the cleanup function directly, not in an async context
    return () => {
      if (keyboardListener) {
        document.removeEventListener('keydown', keyboardListener, true)
      }
    }
  })

  $effect(() => {
    // Only show if user has updated, not on initial load
    if (!firstSettingsLoaded) {
      return
    }

    // Dismiss toast if either setting is disabled
    if (!settings.stealthMode || !settings.highlightReplacedNames) {
      toast.dismiss('stealth-mode-warning')
    }
    // Only show warning when stealthMode is specifically toggled from false to true
    // This prevents the toast from showing when highlightReplacedNames changes
    // or when the page first loads with both settings enabled
    else if (!previousStealthMode) {
      toast(
        'When using Stealth Mode, consider disabling highlights for privacy',
        {
          icon: WarningIcon,
          position: 'bottom-right',
          className: 'text-base',
          duration: 3000,
          id: 'stealth-mode-warning',
        },
      )

      setTimeout(() => {
        toast.dismiss('stealth-mode-warning')
      }, 3000)
    }

    // Update the previous state for the next effect run
    previousStealthMode = settings.stealthMode
  })

  // Reset page state if config changes (to keep in sync with popup changes)
  setupConfigListener((config) => {
    settings = config

    // Update keyboard shortcut whenever config changes
    void (async () => {
      keyboardListener = await registerKeyboardShortcut({
        config,
        listener: keyboardListener,
      })
    })()
  })

  // Update the parsing status in the popup when it changes
  siteFiltering.setupParsingStatusListener((status) => {
    parsingStatus = status
  })

  async function handleSubmit(successMessage?: string) {
    try {
      await setConfig(settings)
      toast.success(successMessage ?? 'Settings saved', {
        position: 'bottom-right',
        className: 'h-10 text-base',
      })
    }
    catch (error) {
      errorLog('Failed to save settings', error)
      toast.error('Failed to save', {
        position: 'bottom-right',
        className: 'h-10 text-base',
      })
    }
  }

  function getParsingStatusInfo() {
    if (!parsingStatus) {
      return { text: 'Unknown', color: 'text-gray-500', bgColor: 'bg-gray-100' }
    }

    switch (parsingStatus.reason) {
      case 'enabled':
        return {
          text: 'Active',
          color: 'text-green-800',
          bgColor: 'bg-green-100',
          description: 'Extension is enabled and site is not blocked by the blocklist',
          addOrRemoveAction: {
            type: 'add',
            label: 'Add to blocklist',
            icon: 'i-material-symbols:add-circle',
            onclick: () => { mutateAllowOrBlocklist('add', 'blocklist') },
            tooltip: 'Add this site to the blocklist',
            ariaLabel: 'Add to blocklist',
            ariaDescribedby: 'add-to-blocklist-tooltip',
          },
        } as const
      case 'extension_disabled':
        return {
          text: 'Disabled',
          color: 'text-gray-700',
          bgColor: 'bg-gray-100',
          description: 'Extension is disabled; name replacement is disabled for all sites',
        } as const
      case 'blocked_by_blocklist':
        return {
          text: 'Blocked',
          color: 'text-orange-800',
          bgColor: 'bg-orange-100',
          description: `Site is blocked by blocklist pattern: ${(parsingStatus.blockMatch ?? 'unknown')}`,
          addOrRemoveAction: {
            type: 'remove',
            label: 'Remove from blocklist',
            icon: 'i-material-symbols:cancel',
            onclick: () => { mutateAllowOrBlocklist('remove', 'blocklist') },
            tooltip: 'Remove this site from the blocklist',
            ariaLabel: 'Remove from blocklist',
            ariaDescribedby: 'remove-from-blocklist-tooltip',
          },
        } as const
      case 'blocked_by_default':
        return {
          text: 'Blocked',
          color: 'text-orange-800',
          bgColor: 'bg-orange-100',
          description: 'Site is not in allowlist and default allow is disabled (all sites besides allowlist are blocked)',
          addOrRemoveAction: {
            type: 'add',
            label: 'Add to allowlist',
            icon: 'i-material-symbols:add-circle',
            onclick: () => { mutateAllowOrBlocklist('add', 'allowlist') },
            tooltip: 'Add this site to the allowlist',
            ariaLabel: 'Add to allowlist',
            ariaDescribedby: 'add-to-allowlist-tooltip',
          },
        } as const
      case 'allowed_by_allowlist':
        return {
          text: 'Active',
          color: 'text-green-800',
          bgColor: 'bg-green-100',
          description: `Site is allowed by allowlist pattern: ${(parsingStatus.allowMatch ?? 'unknown')}`,
          addOrRemoveAction: {
            type: 'remove',
            label: 'Remove from allowlist',
            icon: 'i-material-symbols:cancel',
            onclick: () => { mutateAllowOrBlocklist('remove', 'allowlist') },
            tooltip: 'Remove this site from the allowlist',
            ariaLabel: 'Remove from allowlist',
            ariaDescribedby: 'remove-from-allowlist-tooltip',
          },
        } as const
      default:
        return { text: 'Unknown', color: 'text-gray-500', bgColor: 'bg-gray-100' } as const
    }
  }

  function mutateAllowOrBlocklist(action: 'add' | 'remove', list: 'allowlist' | 'blocklist') {
    if (!parsingStatus?.site) {
      return
    }

    const { site } = parsingStatus

    if (list === 'allowlist') {
      settings.allowlist = action === 'add' ? [...settings.allowlist, site] : settings.allowlist.filter(s => s !== site)
      settings.blocklist = settings.blocklist.filter(s => s !== site)
    }
    else {
      settings.blocklist = action === 'add' ? [...settings.blocklist, site] : settings.blocklist.filter(s => s !== site)
      settings.allowlist = settings.allowlist.filter(s => s !== site)
    }

    void handleSubmit(`Site ${action === 'add' ? 'added to' : 'removed from'} ${list}`)
  }

  let statusInfo = $derived(getParsingStatusInfo())
</script>

<Toaster />
<main class="w-full bg-gray-50 p-4 font-sans">
  {#if isLoading}{:else}
    {#if settings.stealthMode}
      <StealthMode settings={settings} onSubmit={handleSubmit} />
    {:else}
      <div
        class="bg-white/90 backdrop-blur rounded-lg shadow-md p-4 border border-gray-200 min-h-[200px]"
    >
      <h1 class="text-xl font-medium text-gray-800 mb-4">
        Deadname Remover Settings
      </h1>

      {#if parsingStatus}
        <div class="mb-4 px-3 py-2 rounded-md text-sm {statusInfo.bgColor} {statusInfo.color}">
          <div class="flex items-center justify-between">
            <span>Status: {statusInfo.text.toLowerCase()} on {parsingStatus.site ?? 'this site'}</span>
            <div class="flex items-center gap-2">
            {#if statusInfo.description}
              <button
                type="button"
                class="text-xs opacity-70 hover:opacity-100 transition-opacity"
                onclick={() => showMatchDetails = !showMatchDetails}
                aria-label="Toggle match details"
              >
                <i
                  class="i-material-symbols:expand-more text-sm transition-transform duration-200"
                  class:rotate-180={showMatchDetails}
                  aria-label={showMatchDetails ? 'Hide details' : 'Show details'}
                ></i>
              </button>
            {/if}
            {#if statusInfo.addOrRemoveAction && parsingStatus.site}
              <div class="relative group flex items-center justify-center w-4 h-4">
                <button
                  type="button"
                  class="text-xs opacity-70 hover:opacity-100 transition-opacity"
                  onclick={statusInfo.addOrRemoveAction.onclick}
                  aria-label={statusInfo.addOrRemoveAction.ariaLabel}
                  aria-describedby={statusInfo.addOrRemoveAction.ariaDescribedby}
                >
                  <i class={`${statusInfo.addOrRemoveAction.icon} w-3.5 h-3.5`} aria-hidden="true"></i>
                </button>
                <span
                  id={statusInfo.addOrRemoveAction.ariaDescribedby}
                  class="left-tooltip text-xs opacity-0 pointer-events-none group-hover:opacity-100 transition-opacity z-10"
                  role="tooltip"
                >
                  {statusInfo.addOrRemoveAction.tooltip}
                </span>
              </div>
            {/if}
            </div>
          </div>
          {#if showMatchDetails && statusInfo.description}
            <div class="mt-1 text-xs opacity-80">{statusInfo.description}</div>
          {/if}
        </div>
      {/if}

      <!-- General Settings -->
      <section class="mb-4" aria-labelledby="general-settings-heading">
        <div class="space-y-3" role="group">
          {#each settingsToShow as setting (setting.value)}
            <label
              for={setting.value}
              class="flex justify-between items-center text-gray-700 text-sm"
            >
              {setting.label}
              <div class="accessible-switch switch-theme-400">
                <input
                  type="checkbox"
                  id={setting.value}
                  class="peer"
                  bind:checked={settings[setting.value]}
                  onchange={() => void handleSubmit()}
                  aria-describedby={`${setting.value}-description`}
                />
                <span class="switch-dot" role="presentation"></span>
              </div>
            </label>
          {/each}

          <div class="flex justify-between items-center h-8">
            <label for="theme-select" class="text-gray-700 text-base"
              >Theme</label
            >
            <div class="relative w-fit text-theme-400">
              <select
                id="theme-select"
                class="input input-sm appearance-none pr-6 w-fit"
                bind:value={settings.theme}
                aria-label="Select theme"
                onchange={() => void handleSubmit()}
              >
                {#each themes as theme (theme.value)}
                  <option value={theme.value}>{theme.label}</option>
                {/each}
              </select>
              <i
                class="i-material-symbols:arrow-drop-down text-xl absolute right-2 top-1/2 -translate-y-1/2 pointer-events-none"
              ></i>
            </div>
          </div>

          <div class="flex justify-between items-center h-8 mt-3">
            <span class="text-gray-700 text-base">Current Keyboard Shortcut</span>
            <span
              class="text-sm text-gray-600 bg-gray-100 px-2 py-1 rounded"
              aria-label="Current keyboard shortcut status"
            >
              {settings.toggleKeybinding ? formatKeyboardShortcut(settings.toggleKeybinding) : 'Disabled'}
            </span>
          </div>
        </div>
      </section>

      <!-- Link to Options -->
      <a
        href={`options.html${upgradeVersion ? `?upgrade=v${upgradeVersion}` : ''}`}
        target="_blank"
        rel="noopener noreferrer"
        class="block w-full text-center py-2 text-sm text-theme-400 hover:text-theme-500 transition-colors"
      >
        Open Full Settings
        </a>
      </div>
    {/if}
  {/if}
</main>

<style>
  /* Ensure popup has a fixed width */
  :global(body) {
    width: 500px;
    min-height: fit-content;
    margin: 0;
    padding: 0;
  }
</style>
