import { createReplacementPattern } from '@/services/textProcessor'
import { debugLog, kebabToCamel, getReplacedNameHighlightStyle } from '@/utils'
import type { Names, ReplacementsMap, NameEntry, UserSettings, CustomHighlightColor } from '@/utils/types'

export async function waitUntilDOMReady() {
  if (document.readyState !== 'complete' && document.readyState !== 'interactive') {
    await debugLog('waiting for DOM to be ready')
    await new Promise((resolve) => {
      document.addEventListener('DOMContentLoaded', resolve, { once: true })
    })
    await debugLog('DOM is ready')
  }
}

export function blockContent() {
  if (document.getElementById('deadname-remover-blocker')) return

  // Despite what TypeScript thinks, sometimes these aren't available which causes
  // the extension to err out at this step and not replace names.
  // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition
  document.documentElement?.classList.add('deadname-remover-not-ready')
  // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition
  document.body?.classList.add('deadname-remover-not-ready')

  const style = document.createElement('style')
  style.id = 'deadname-remover-blocker'
  style.textContent = `
    html.deadname-remover-not-ready, body.deadname-remover-not-ready {
      visibility: hidden !important;
    }
  `
  document.head.appendChild(style)
}

export function unblockContent() {
  document.documentElement.classList.remove('deadname-remover-not-ready')
  document.body.classList.remove('deadname-remover-not-ready')
  document.getElementById('deadname-remover-blocker')?.remove()
}

export function createReplacementsMap(names: Names): ReplacementsMap {
  const replacements: ReplacementsMap = new Map<RegExp, string>()
  Object.values(names).forEach((nameArray: NameEntry[]) => {
    nameArray.forEach(({ mappings }) => {
      replacements.set(createReplacementPattern(mappings[0]), mappings[1])
    })
  })
  return replacements
}

export function setStyle({
  document,
  theme,
  highlight,
  customHighlightColor,
}: {
  document: Document
  theme: UserSettings['theme']
  highlight: boolean
  customHighlightColor: CustomHighlightColor | null
}): void {
  document.querySelector('style[deadname]')?.remove()

  const style: Element = document.createElement('style')
  style.setAttribute('deadname', '')
  // Shown in the DOM so users/developers can tell where this styling comes from
  style.textContent = '/* Styling for the Deadname Remover extension. Selection based on attribute to avoid styling conflicts based on class. */'
  document.head.appendChild(style)

  const { background, color } = getReplacedNameHighlightStyle({
    theme,
    highlight,
    customHighlightColor,
  })

  // Add CSS rules directly to the style element
  // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
  const sheet = (style as HTMLStyleElement).sheet!
  const ruleIndex = sheet.insertRule('span[deadname] { all: unset !important; }')
  // Set values through the CSSOM rather than string interpolation, less chance of injection
  const rule = sheet.cssRules[ruleIndex] as CSSStyleRule
  rule.style.setProperty('background', background, 'important')
  rule.style.setProperty('color', color, 'important')
}

/**
 * Converts a kebab-cased attribute name into camelCase format,
 * prefixing it with 'deadname-' to create a data key.
 *
 * @param {string} attr - The attribute name in kebab-case.
 * @returns {string} The converted data key in camelCase.
 */
export function getDataKey(attr: string): string {
  return kebabToCamel(`deadname-${attr}`)
}
