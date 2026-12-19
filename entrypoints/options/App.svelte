<!-- ESLint ignores explained:
 1. $state.snapshot(settings) is read as Array<T> by type checker,
    losing the constraint that the array has 2 elements. ESLint doesn't
    like that we use a type assertion it deems unnecessary, though otherwise
    TypeScript throws an error
 2. Some uses of document.querySelector intentionally use a non-null assertion,
    because we know the element exists as we define it as an element in the app
 3. Some uses of document.querySelector are typed via `as` to be HTMLInputElement,
    because we know the element is an input and focusable, which prevents other
    ESLint errors about unsafe calls (`.focus()`) on the element
 -->

<script lang="ts">
  import { onMount } from 'svelte'
  import type { SvelteComponent } from 'svelte'
  import {
    getConfig,
    setConfig,
    defaultSettings,
    setupConfigListener,
    deleteSyncedData,
  } from '@/services/configService'
  import {
    filterEmptyArraysFromDiff,
    formatKeyboardShortcut,
    debugLog,
    errorLog,
    getReplacedNameHighlightStyle,
  } from '@/utils'
  import { getHighlightCssError, getHighlightCssSafetyError } from '@/utils/validations'
  import type { UserSettings, CustomHighlightColor } from '@/utils/types'
  import { themes } from '@/utils/types'
  import {
    generalSettingKeys,
    siteFilteringSettingKeys,
    getDefaultCustomHighlightColor,
  } from '@/utils/constants'
  import toast, { Toaster } from 'svelte-french-toast'
  import 'text-security/text-security-disc.css'
  import diff from 'microdiff'
  import ToastWithButton from '@/components/UnsavedChangesToast.svelte'
  import WarningIcon from '@/components/WarningIcon.svelte'
  import { fade } from 'svelte/transition'
  import UpgradeModal from './components/UpgradeModal.svelte'
  import FaqModal from './components/FaqModal.svelte'
  import NameMappings from './components/NameMappings.svelte'
  import TagInput from './components/TagInput.svelte'
  import HighlightCssEditor from './components/HighlightCssEditor.svelte'

  let settings = $state<UserSettings>(defaultSettings)
  let initialSettings = $state<UserSettings | null>(null)
  let platform = $state<'mac' | 'windows' | 'linux' | 'other'>('other')

  let isLoading = $state(true)
  let firstSettingsLoaded = $state(false)
  let previousStealthMode = false

  const regularSettings = generalSettingKeys.filter(setting => !setting.advanced)
  const advancedSettings = generalSettingKeys.filter(setting => setting.advanced)

  let hideDeadnames = $state(true)

  let unsavedChanges = $derived.by(() => {
    if (initialSettings) {
      const changes = diff(initialSettings, settings)

      // Find first keybinding change (if any)
      const keybindingChange = changes.find(c => c.path[0] === 'toggleKeybinding')

      // Create a filtered list with at most one keybinding change
      const normalizedChanges = keybindingChange
        ? [
            // Add the representative keybinding change (just use the first one)
            keybindingChange,
            // Add all non-keybinding changes
            ...changes.filter(c => c.path[0] !== 'toggleKeybinding'),
          ]
        : changes

      const filteredChanges = filterEmptyArraysFromDiff(normalizedChanges)
      void debugLog('options page changes', filteredChanges)
      return filteredChanges.length
    }
    return 0
  })

  let showUpgradeModal = $state(false)
  let showFaqModal = $state(false)
  let showFaqTooltip = $state(false)

  let captureShortcut = $state(false)

  // Each is null when valid or when not customizing (following the theme)
  const customHighlightErrors = $derived({
    background: settings.customHighlightColor && getHighlightCssError('background', settings.customHighlightColor.background),
    color: settings.customHighlightColor && getHighlightCssError('color', settings.customHighlightColor.color),
  })
  // Unsafe values always block saving. Unsupported ones only do if they were edited, so a value synced from a
  // newer browser doesn't block saving other settings
  const customHighlightInvalid = $derived.by(() => {
    const custom = settings.customHighlightColor
    if (!custom) return false
    const saved = initialSettings?.customHighlightColor
    return (['background', 'color'] as const).some(property =>
      customHighlightErrors[property] !== null
      && (custom[property] !== saved?.[property] || getHighlightCssSafetyError(custom[property]) !== null))
  })

  // Keep the preview on the last valid custom value while mid-edit (e.g. an unclosed gradient) instead of
  // flashing back to the theme. A plain (non-reactive) variable is intentional: it only remembers the prior result.
  let lastValidCustomHighlightColor: CustomHighlightColor | null = null
  const highlightPreviewStyle = $derived.by(() => {
    const custom = settings.customHighlightColor
    const prev = lastValidCustomHighlightColor
    lastValidCustomHighlightColor = custom && {
      background: customHighlightErrors.background ? prev?.background ?? custom.background : custom.background,
      color: customHighlightErrors.color ? prev?.color ?? custom.color : custom.color,
    }

    return getReplacedNameHighlightStyle({
      theme: settings.theme,
      highlight: settings.highlightReplacedNames,
      customHighlightColor: lastValidCustomHighlightColor,
    })
  })

  // svelte-ignore non_reactive_update
  let allowlistTagInput: TagInput
  // svelte-ignore non_reactive_update
  let blocklistTagInput: TagInput

  onMount(async () => {
    // Detect platform
    const userAgent = navigator.userAgent.toLowerCase()
    if (userAgent.includes('mac')) platform = 'mac'
    else if (userAgent.includes('win')) platform = 'windows'
    else if (userAgent.includes('linux')) platform = 'linux'

    const config = await getConfig()
    settings = config
    // eslint-disable-next-line @typescript-eslint/no-unnecessary-type-assertion
    initialSettings = $state.snapshot(settings) as UserSettings
    isLoading = false
    firstSettingsLoaded = true
    previousStealthMode = settings.stealthMode
    // Check URL parameters for upgrade flag and first time flag
    const params = new URLSearchParams(window.location.search)
    showUpgradeModal = params.get('upgrade') === 'v2.0.0'
    showFaqTooltip = params.get('firstTime') === 'true'
  })

  $effect(() => {
    // Only show if user has updated, not on initial load
    if (!firstSettingsLoaded) {
      return
    }

    if (unsavedChanges === 0) {
      toast.dismiss('unsaved-changes')
      return
    }

    // couple workarounds here til toast package is updated
    // eslint-disable-next-line @typescript-eslint/no-unnecessary-type-assertion
    toast.error(ToastWithButton as unknown as typeof SvelteComponent, {
      // @ts-expect-error -- doesn't exist in expected options because is custom prop
      unsavedChanges,
      onClick: () => {
        if (initialSettings) {
          // eslint-disable-next-line @typescript-eslint/no-unnecessary-type-assertion
          settings = $state.snapshot(initialSettings) as UserSettings
        }
      },
      position: 'bottom-right',
      className: 'h-12 text-lg',
      duration: Infinity,
      id: 'unsaved-changes',
    })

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
    // eslint-disable-next-line @typescript-eslint/no-unnecessary-type-assertion
    initialSettings = $state.snapshot(settings) as UserSettings
  })

  async function handleSubmit() {
    try {
      // Add any pending text in TagInput components before saving
      // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call -- known bug https://github.com/sveltejs/svelte/issues/16264
      const allowlistResult = allowlistTagInput.addPendingText()
      // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call -- known bug https://github.com/sveltejs/svelte/issues/16264
      const blocklistResult = blocklistTagInput.addPendingText()

      if (!allowlistResult || !blocklistResult) {
        return
      }

      await setConfig(settings)
      // eslint-disable-next-line @typescript-eslint/no-unnecessary-type-assertion
      initialSettings = $state.snapshot(settings) as UserSettings
      toast.success('Settings saved', {
        position: 'bottom-right',
        className: 'h-12 text-lg',
      })
    }
    catch (error) {
      errorLog('error saving settings', error)
      toast.error('Invalid settings', {
        position: 'bottom-right',
        className: 'h-12 text-lg',
      })
    }
  }

  function applyShortcut(shortcut: typeof settings.toggleKeybinding) {
    // Create a deep copy of the current settings to avoid reference issues
    const updatedSettings = $state.snapshot(settings)
    updatedSettings.toggleKeybinding = shortcut
    // eslint-disable-next-line @typescript-eslint/no-unnecessary-type-assertion
    settings = updatedSettings as UserSettings
  }
</script>

<Toaster />
<main class="min-h-screen flex items-center justify-center p-4 bg-gray-50 font-sans">
  {#if isLoading}{:else}
    <form
      class="w-full max-w-2xl mx-auto bg-white/90 backdrop-blur rounded-xl shadow-lg p-8 border border-gray-200"
      onsubmit={(e) => {
        e.preventDefault()
        void handleSubmit()
      }}
      aria-label="Settings form"
    >
      <h1 class="text-3xl font-medium text-gray-800 mb-6 flex items-center justify-between">
        Deadname Remover Settings
        <div class="relative">
          <button
          type="button"
          class="btn theme-400 text-sm"
          onclick={() => {
            showFaqModal = true
            showFaqTooltip = false
          }}
          aria-label="Show FAQ"
        >
          <i class="i-material-symbols:help-outline text-lg" aria-hidden="true"></i>
            FAQ
          </button>
          {#if showFaqTooltip}
            <span
              class="right-tooltip animate-fade-in-right-horizontal"
              transition:fade={{ duration: 200 }}
            >
              <div class="flex items-center justify-between gap-4">
                <div class="text-lg font-medium">First time? 👋</div>
                <button
                  type="button"
                  class="text-gray-400 hover:text-gray-600 flex items-center justify-center"
                  onclick={() => showFaqTooltip = false}
                  aria-label="Close tooltip"
                >
                  <i class="i-material-symbols:close text-lg"></i>
                </button>
              </div>
              <div class="text-sm max-w-[200px]">Check out our FAQs before you start configuring your settings</div>
            </span>
          {/if}
        </div>
      </h1>

      <!-- General Settings -->
      <section class="mb-8" aria-labelledby="general-settings-heading">
        <h2
          id="general-settings-heading"
          class="text-xl font-medium text-gray-700 mb-4"
        >
          General Settings
        </h2>
        <div
          class="space-y-6"
          role="group"
          aria-labelledby="general-settings-heading"
        >
          {#each regularSettings as setting (setting.value)}
            <!-- Divider above the highlight/theme settings -->
            {#if setting.value === 'highlightReplacedNames'}
              <hr class="border-gray-200" />
            {/if}
            <div>
              <label
                for={setting.value}
                class="flex justify-between items-center text-gray-700 text-base"
                >{setting.label}
                <div class="accessible-switch switch-theme-400">
                  <input
                    type="checkbox"
                    id={setting.value}
                    class="peer"
                    bind:checked={settings[setting.value]}
                    aria-describedby={`${setting.value}-description`}
                  />
                  <span class="switch-dot" role="presentation"></span>
                </div>
              </label>
              <p
                id={`${setting.value}-description`}
                class="text-sm text-gray-500 mt-2"
              >
                {setting.description}
              </p>
              {#if setting.value === 'syncSettingsAcrossDevices'}
                <button
                  type="button"
                  class="mt-2 text-red-500 hover:text-red-700 text-sm flex items-center gap-1"
                  onclick={async () => {
                    if (
                      confirm(
                        'This will migrate your synced settings to local settings on this device, and reset all other devices relying on synced settings to default settings. Are you sure?',
                      )
                    ) {
                      const isSynced
                        = initialSettings?.syncSettingsAcrossDevices ?? false
                      await deleteSyncedData(isSynced)
                      toast.success('Synced data deleted', {
                        position: 'bottom-right',
                        className: 'h-12 text-lg',
                      })
                      const config = await getConfig()
                      settings = config
                      // eslint-disable-next-line @typescript-eslint/no-unnecessary-type-assertion
                      initialSettings = $state.snapshot(settings) as UserSettings
                    }
                  }}
                >
                  <i
                    class="i-material-symbols:delete-outline text-lg"
                    aria-hidden="true"
                  ></i>
                  Delete Synced Data
                </button>
              {/if}
            </div>
          {/each}

          <div>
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
            <p class="text-sm text-gray-500 mt-2">
              Changes the color of the highlight on replaced names and extension icon.
            </p>
          </div>

          <div>
            <fieldset class="border-0 p-0 m-0 min-w-0">
              <div class="flex justify-between items-center h-8">
                <legend class="float-left w-auto p-0 text-gray-700 text-base"
                  >Custom Highlight Color</legend
                >
                {#if settings.customHighlightColor}
                  <button
                    type="button"
                    class="text-gray-500 hover:text-gray-700 text-sm flex items-center gap-1"
                    onclick={() => {
                      settings.customHighlightColor = null
                    }}
                  >
                    <i class="i-material-symbols:refresh text-lg" aria-hidden="true"></i>
                    Reset to theme
                  </button>
                {:else}
                  <button
                    type="button"
                    class="text-gray-500 hover:text-gray-700 text-sm"
                    onclick={() => {
                      settings.customHighlightColor = getDefaultCustomHighlightColor(settings.theme)
                    }}
                    aria-describedby="custom-highlight-color-description"
                  >
                    Using theme - Click to change
                  </button>
                {/if}
              </div>
              <p
                id="custom-highlight-color-description"
                class="text-sm text-gray-500 mt-2"
              >
                Replaces the theme's highlight with your own CSS. Background accepts colors and gradients; text color accepts colors only.
              </p>
              {#if !settings.highlightReplacedNames}
                <p class="text-sm text-amber-700 mt-1 flex items-center gap-2">
                  <WarningIcon class="shrink-0" />
                  Highlight Replaced Names is off, so these colors won't show on pages.
                </p>
              {/if}
              {#if settings.customHighlightColor}
                <HighlightCssEditor
                  value={settings.customHighlightColor}
                  errors={customHighlightErrors}
                  describedBy="custom-highlight-color-description"
                  onUpdate={(value: CustomHighlightColor) => {
                    settings.customHighlightColor = value
                  }}
                />
              {/if}
            </fieldset>
            <figure class="mt-3 rounded-lg border border-gray-200 bg-gray-50 px-3 py-2">
              <figcaption class="text-xs text-gray-500 mb-1">Preview</figcaption>
              <p class="text-base text-gray-700">
                Replaced names look like
                <span
                  style:background={highlightPreviewStyle.background}
                  style:color={highlightPreviewStyle.color}
                >this</span>.
              </p>
            </figure>
          </div>

          <!-- Divider to mark end of theme/highlight settings -->
          <hr class="border-gray-200" />

          <div>
            <label for="keyboard-shortcut" class="text-gray-700 text-base">Enable/Disable Extension Keyboard Shortcut</label>
            <div class="mt-2">
              <div
                id="keyboard-shortcut"
                class="input border rounded flex items-center justify-between p-2 cursor-pointer"
                tabindex="0"
                role="button"
                aria-label="Press keys to set shortcut"
                onclick={() => captureShortcut = true}
                onkeydown={(e) => {
                  if (captureShortcut) {
                    e.preventDefault()

                    // Skip if only modifier keys are pressed
                    const isModifierKey = ['Control', 'Alt', 'Shift', 'Meta'].includes(e.key)
                    if (!isModifierKey) {
                      settings.toggleKeybinding = {
                        key: e.key,
                        alt: e.altKey,
                        ctrl: e.ctrlKey,
                        shift: e.shiftKey,
                        meta: e.metaKey,
                      }
                      captureShortcut = false
                    }
                  }
                }}
                onblur={() => captureShortcut = false}
              >
                <span class={captureShortcut ? 'text-theme-500' : 'text-gray-700'}>
                  {captureShortcut
                    ? 'Press keys...'
                    : settings.toggleKeybinding
                      ? formatKeyboardShortcut(settings.toggleKeybinding)
                      : 'Disabled - Click Here to Set'}
                </span>
                <button
                  type="button"
                  class="text-gray-500 hover:text-gray-700"
                  onclick={(e) => {
                    e.stopPropagation()
                    settings.toggleKeybinding = defaultSettings.toggleKeybinding
                  }}
                  aria-label="Reset to default shortcut"
                >
                  <i class="i-material-symbols:refresh text-lg" aria-hidden="true"></i>
                </button>
              </div>

              <!-- Suggested shortcuts section -->
              <div class="mt-4">
                <p class="text-sm text-gray-700 mb-2">
                  Suggested shortcuts {platform === 'mac' ? '(for Mac)' : '(for Windows/Linux)'}:
                </p>
                <div class="flex flex-wrap gap-2">
                  {#if platform === 'mac'}
                    {#each [
                      { label: '⌥ Option+Q', shortcut: { key: 'q', alt: true, ctrl: false, shift: false, meta: false } },
                      { label: '⌥⇧ Option+Shift+Q', shortcut: { key: 'q', alt: true, ctrl: false, shift: true, meta: false } },
                      { label: '⌥ Option+W', shortcut: { key: 'w', alt: true, ctrl: false, shift: false, meta: false } },
                      { label: '⌘⌥ Command+Option+Z', shortcut: { key: 'z', alt: true, ctrl: false, shift: false, meta: true } },
                    ] as suggestion (suggestion.label)}
                      <button
                        type="button"
                        class="btn btn-sm border border-gray-300 hover:bg-gray-100"
                        onclick={() => {
                          applyShortcut(suggestion.shortcut)
                        }}
                      >
                        {suggestion.label}
                      </button>
                    {/each}
                  {:else}
                    {#each [
                      { label: 'Alt+Q', shortcut: { key: 'q', alt: true, ctrl: false, shift: false, meta: false } },
                      { label: 'Alt+Shift+Q', shortcut: { key: 'q', alt: true, ctrl: false, shift: true, meta: false } },
                      { label: 'Alt+W', shortcut: { key: 'w', alt: true, ctrl: false, shift: false, meta: false } },
                      { label: 'Ctrl+Alt+Z', shortcut: { key: 'z', alt: true, ctrl: true, shift: false, meta: false } },
                    ] as suggestion (suggestion.label)}
                      <button
                        type="button"
                        class="btn btn-sm border border-gray-300 hover:bg-gray-100"
                        onclick={() => {
                          applyShortcut(suggestion.shortcut)
                        }}
                      >
                        {suggestion.label}
                      </button>
                    {/each}
                  {/if}
                </div>
              </div>
            </div>
            <p class="text-sm text-gray-500 mt-2">
              <strong class="mb-4 inline-block">Note: it is recommended to ensure the key combination used is not already in use by another browser feature or extension.</strong>
              <br />
              Keyboard shortcut to quickly enable or disable the extension. Does not show any indication of being toggled for privacy purposes. Shortcut does not work on this page, please test on a different page after setting.
            </p>
          </div>
        </div>
      </section>

      <!-- Name Mappings -->
      <NameMappings
        settings={settings}
        hideDeadnames={hideDeadnames}
        onToggleHideDeadnames={() => hideDeadnames = !hideDeadnames}
      />

      <!-- Site Filtering -->
      <section class="mb-8" aria-labelledby="site-filtering-heading">
        <h2
          id="site-filtering-heading"
          class="text-xl font-medium text-gray-700 mb-4"
        >
          Site Filtering
        </h2>
        <div class="space-y-6">
          {#each siteFilteringSettingKeys as setting (setting.value)}
            <div>
              <label
                for={setting.value}
                class="flex justify-between items-center text-gray-700 text-base"
              >
                {setting.label}
                <div class="accessible-switch switch-theme-400">
                  <input
                    type="checkbox"
                    id={setting.value}
                    class="peer"
                    bind:checked={settings[setting.value]}
                    aria-describedby={`${setting.value}-description`}
                  />
                  <span class="switch-dot" role="presentation"></span>
                </div>
              </label>
              <p
                id={`${setting.value}-description`}
                class="text-sm text-gray-500 mt-2"
              >
                {setting.description}
              </p>
            </div>
          {/each}
          <div class="bg-blue-50 border border-blue-200 rounded-lg p-4 space-y-2">
            <div class="flex items-start gap-2">
              <i class="i-material-symbols:info-outline text-blue-600 text-lg mt-0.5" aria-hidden="true"></i>
              <div class="flex-1">
                <h3 class="text-sm font-medium text-blue-900 mb-1">Wildcard Patterns</h3>
                <p class="text-sm text-blue-800 mb-2">
                  You can use <code class="bg-blue-100 px-1 rounded">*</code> as a wildcard to match multiple sites or paths. The wildcard matches any characters except URL separators (<code class="bg-blue-100 px-1 rounded">/</code>, <code class="bg-blue-100 px-1 rounded">?</code>, <code class="bg-blue-100 px-1 rounded">#</code>).
                </p>
                <div class="text-sm text-blue-800 space-y-1">
                  <p class="font-medium">Examples:</p>
                  <ul class="list-disc list-inside space-y-1 ml-2">
                    <li><code class="bg-blue-100 px-1 rounded">*.example.com</code> - Matches all subdomains (e.g., <code class="bg-blue-100 px-1 rounded">mail.example.com</code>, <code class="bg-blue-100 px-1 rounded">www.example.com</code>)</li>
                    <li><code class="bg-blue-100 px-1 rounded">example.com/ma*</code> - Matches paths starting with "ma" (e.g., <code class="bg-blue-100 px-1 rounded">example.com/maps</code>, <code class="bg-blue-100 px-1 rounded">example.com/mail</code>)</li>
                    <li><code class="bg-blue-100 px-1 rounded">example.com/admin/*</code> - Matches all paths under /admin/</li>
                  </ul>
                </div>
              </div>
            </div>
          </div>
          <TagInput
            bind:this={allowlistTagInput}
            type="domain"
            tags={settings.allowlist}
            id="allowlist-tag-input"
            label="Allowlist"
            description="When Default Allow is disabled, only replace names on these sites."
            onUpdate={(newTags: string[]) => settings.allowlist = newTags}
          />
          <TagInput
            bind:this={blocklistTagInput}
            type="domain"
            tags={settings.blocklist}
            id="blocklist-tag-input"
            label="Blocklist"
            description="Sites where names won't be replaced, unless overridden by a more specific allowlist entry."
            onUpdate={(newTags: string[]) => settings.blocklist = newTags}
          />
        </div>
      </section>

      <!-- Advanced Settings -->
      <section class="mb-8" aria-labelledby="advanced-settings-heading">
        <details class="group">
          <summary class="flex items-center gap-2 mb-4 cursor-pointer">
            <h2
              id="advanced-settings-heading"
              class="text-xl font-medium text-gray-700"
            >
              Advanced Settings
            </h2>
            <i class="i-material-symbols:expand-more text-lg transition-transform duration-200 group-open:-rotate-180" aria-hidden="true"></i>
        </summary>
        <div class="space-y-6">
          {#each advancedSettings as setting (setting.value)}
            <div>
              <label
                for={setting.value}
                class="flex justify-between items-center text-gray-700 text-base"
                >{setting.label}
                <div class="accessible-switch switch-theme-400">
                  <input
                    type="checkbox"
                    id={setting.value}
                    class="peer"
                    bind:checked={settings[setting.value]}
                    aria-describedby={`${setting.value}-description`}
                  />
                  <span class="switch-dot" role="presentation"></span>
                </div>
              </label>
              <p
                id={`${setting.value}-description`}
                class="text-sm text-gray-500 mt-2"
              >
                {setting.description}
              </p>
            </div>
          {/each}
          </div>
        </details>
      </section>

      <!-- Save Button -->
      <button
        type="submit"
        class="btn solid w-full"
        aria-label="Save settings"
        disabled={customHighlightInvalid}
      >
        Save Settings
      </button>
    </form>
  {/if}
</main>

{#if showUpgradeModal}
  <UpgradeModal
    settings={settings}
    onClose={() => showUpgradeModal = false}
  />
{/if}

{#if showFaqModal}
  <FaqModal
    onClose={() => showFaqModal = false}
  />
{/if}
