<script lang="ts">
  import { maxHighlightCssValueLength, type HighlightCssProperty } from '@/utils/validations'
  import type { CustomHighlightColor } from '@/utils/types'

  interface Props {
    value: CustomHighlightColor
    errors: Record<HighlightCssProperty, string | null>
    describedBy?: string
    onUpdate: (value: CustomHighlightColor) => void
  }

  let { value, errors, describedBy, onUpdate }: Props = $props()

  const properties = ['background', 'color'] as const satisfies HighlightCssProperty[]

  // Lazily created canvas used to normalize any CSS color into a hex value for the native color picker
  let colorContext: CanvasRenderingContext2D | null = null

  /**
   * Converts a plain CSS color (e.g. `black`, `rgb(0 0 0)`) to `#rrggbb` for `<input type="color">`.
   * Returns null for non-colors such as gradients.
   */
  function toHexColor(cssValue: string): string | null {
    if (!CSS.supports('color', cssValue)) return null
    colorContext ??= document.createElement('canvas').getContext('2d')
    if (!colorContext) return null

    colorContext.fillStyle = '#000000'
    colorContext.fillStyle = cssValue
    const normalized = colorContext.fillStyle
    if (normalized.startsWith('#')) return normalized

    const match = /^rgba?\((\d+),\s*(\d+),\s*(\d+)/.exec(normalized)
    if (!match) return null
    return `#${match.slice(1, 4).map(n => Number(n).toString(16).padStart(2, '0')).join('')}`
  }

  function update(property: HighlightCssProperty, cssValue: string) {
    onUpdate({ ...value, [property]: cssValue })
  }

  /**
   * Keeps the textarea's text in sync with `content` (including resets from outside this component)
   * and grows it to fit long gradients instead of scrolling. Re-runs whenever `content` changes.
   */
  function syncAndFit(content: string) {
    return (textarea: HTMLTextAreaElement) => {
      if (textarea.value !== content) textarea.value = content
      textarea.style.height = 'auto'
      textarea.style.height = `${String(textarea.scrollHeight)}px`
    }
  }
</script>

<div
  class="mt-2 rounded-lg border border-gray-200 bg-gray-50 p-3 font-mono text-sm text-gray-700"
  role="group"
  aria-label="Custom highlight CSS"
  aria-describedby={describedBy}
>
  <div><span class="text-theme-600">span[deadname]</span> {'{'}</div>

  {#each properties as property (property)}
    {@const id = `custom-highlight-${property}`}
    {@const error = errors[property]}
    {@const hex = toHexColor(value[property])}
    <div class="pl-4 mt-1">
      <div class="flex items-start gap-1">
        <label for={id} class="shrink-0 py-1 text-sky-700">{property}:</label>
        <textarea
          {id}
          rows="1"
          spellcheck="false"
          autocomplete="off"
          class="min-w-0 flex-1 resize-none overflow-hidden rounded border bg-white px-1.5 py-1 leading-snug outline-none focus:ring-2 focus:ring-gray-300 {error ? 'border-red-500' : 'border-gray-300'}"
          aria-invalid={error ? 'true' : 'false'}
          aria-errormessage={error ? `${id}-error` : undefined}
          maxlength={maxHighlightCssValueLength}
          {@attach syncAndFit(value[property])}
          oninput={(e) => {
            update(property, e.currentTarget.value)
          }}
        ></textarea>
        <span class="py-1">;</span>
        <input
          type="color"
          class="ml-1 h-7 w-8 shrink-0 cursor-pointer rounded border border-gray-300 bg-white p-0.5"
          value={hex ?? '#808080'}
          title={hex ? `Pick a ${property} color` : `Pick a solid ${property} color (replaces the current value)`}
          aria-label={`Pick a solid ${property} color`}
          oninput={(e) => {
            update(property, e.currentTarget.value)
          }}
        />
      </div>
      {#if error}
        <p id={`${id}-error`} class="mt-1 font-sans text-xs text-red-600" role="alert">{error}</p>
      {/if}
    </div>
  {/each}

  <div class="mt-1">}</div>
</div>
