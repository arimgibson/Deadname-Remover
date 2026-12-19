import { getDataKey } from '@/entrypoints/content/utils'
import { isInSubtitleContainer, isSubtitleElement } from './subtitleDetection'
import { debugLog } from '@/utils'
import type { ReplacementsMap } from '@/utils/types'

interface TextMatch {
  text: string
  index: number
  pattern: RegExp
  replacement: string
}

export const createReplacementPattern = (name: string): RegExp => {
  const escaped = name
    .replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    .replace(/['']/g, '[\'\']')
    .replace(/[-]/g, '[-]')
  // case insensitive and unicode -- case matching is done in the replaceTextInNode method
  return new RegExp(`(?<!\\p{L})${escaped}(?!\\p{L})`, 'giu')
}

/*
This function doesn't provide an exact case match, which is by design.
It will either match all uppercase, all lowercase, or
default to capitalizing the first letter, i.e Ari

An exact case match could cause problems depending on the length of your name.
For example, with the proper name Aaron and deadname Isabella, this would be an exact match:
Isabella --> Aaron
isaBella --> aarOn
isabeLLA --> aaron (because Aaron is a shorter name, i.e. doesn't have 6th character to capitalize)
*/
function caseMatchReplacement(original: string, replacement: string): string {
  if (original === original.toUpperCase()) return replacement.toUpperCase()
  if (original === original.toLowerCase()) return replacement.toLowerCase()
  return replacement.charAt(0).toUpperCase() + replacement.slice(1)
}

/**
 * Widens a removed name to include one neighboring space, so "Jane Marie Doe" becomes "Jane Doe"
 * and not "Jane  Doe". Uses the space before the name, or the one after it if the name comes first.
 */
function includeNeighboringSpace(text: string, match: TextMatch, previousEnd: number): TextMatch {
  const end = match.index + match.text.length
  const textBefore = text.slice(previousEnd, match.index)

  if (/\s$/.test(textBefore)) {
    return { ...match, index: match.index - 1, text: text.slice(match.index - 1, end) }
  }

  // Comes first in the text, or first inside brackets or quotes, e.g. "(Marie Doe)"
  const comesFirst = textBefore === '' || /[\p{Ps}\p{Pi}"']$/u.test(textBefore)
  if (comesFirst && /\s/.test(text.charAt(end))) {
    return { ...match, text: text.slice(match.index, end + 1) }
  }

  return match
}

/**
 * Puts matches in order and drops overlapping ones. The earliest match wins, or the longest if they
 * start at the same place (e.g. "Marie Claire" over "Marie").
 */
export function resolveMatches(text: string, matches: TextMatch[]): TextMatch[] {
  const sorted = [...matches].sort((a, b) => a.index - b.index || b.text.length - a.text.length)
  const resolved: TextMatch[] = []
  let previousEnd = 0

  for (const match of sorted) {
    const overlapsPrevious = match.index < previousEnd
    if (overlapsPrevious) continue

    const isRemoval = match.replacement === ''
    const result = isRemoval ? includeNeighboringSpace(text, match, previousEnd) : match

    resolved.push(result)
    previousEnd = result.index + result.text.length
  }

  return resolved
}

export class TextProcessor {
  private static originalTitle: string | null = null

  // https://developer.mozilla.org/en-US/docs/Web/HTML/Element#forms
  private static readonly formElements = new Set([
    'datalist',
    'fieldset',
    'form',
    'input',
    'optgroup',
    'option',
    'select',
    'textarea',
  ])

  // https://developer.mozilla.org/en-US/docs/Web/HTML/Attributes
  // https://developer.mozilla.org/en-US/docs/Web/HTML/Global_attributes
  // https://developer.mozilla.org/en-US/docs/Web/Accessibility/ARIA/Attributes
  private static readonly excludedAttributes: Record<string, readonly string[]> = {
    'contenteditable': ['true', ''],
    'role': [
      'checkbox',
      'input',
      'option',
      'searchbox',
      'select',
      'slider',
      'spinbutton',
      'switch',
      'textbox',
    ],
    'spellcheck': ['true'], // Often indicates editable content
    // ARIA attributes
    'aria-autocomplete': ['inline', 'list', 'both', 'none'],
    'aria-multiline': ['true'],
    'aria-readonly': ['false'],
    'aria-disabled': ['false'],
    'data-editable': ['true'], // Common custom attribute
  }

  private processedNodes = new WeakSet<Node>()
  private metrics = {
    nodesProcessed: 0,
    replacementsMade: 0,
    accessibilityAttributesUpdated: 0,
    processingTime: 0,
  }

  static readonly accessibilityAttributes = [
    'alt',
    'aria-label',
    'aria-description',
    'title',
    'placeholder',
  ] as const

  getMetrics() {
    return { ...this.metrics }
  }

  resetMetrics(): void {
    this.metrics = {
      nodesProcessed: 0,
      replacementsMade: 0,
      accessibilityAttributesUpdated: 0,
      processingTime: 0,
    }
  }

  /**
   * Processes the subtree either asynchronously (in batches) or synchronously.
   * @param root - The root element.
   * @param replacements - Map of replacement regex patterns and strings.
   * @param asyncProcessing - If true, process nodes in batches asynchronously; if false, process synchronously.
   *
   * When asyncProcessing is false, the entire subtree is processed in one go (which is useful
   * for the initial page load when you need to block until processing finishes).
   */
  processSubtree(
    root: HTMLElement,
    replacements: ReplacementsMap,
    asyncProcessing = true,
  ): Promise<void> | void {
    // TreeWalker.nextNode() doesn't yield the root — handle it explicitly.
    // The subtitle check walks ancestors here because mutation roots are often
    // already inside a caption container (see subtitleDetection.ts).
    if (!this.shouldProcessElement(root) || isInSubtitleContainer(root)) {
      return asyncProcessing ? Promise.resolve() : undefined
    }
    this.processElementNode(root, replacements)
    const skipTextUntil: { current: HTMLElement | null } = {
      current: this.isFormOrEditable(root) ? root : null,
    }

    if (asyncProcessing) {
      return new Promise((resolve) => {
        const walker = this.createTreeWalker(root)
        const batchSize = 30 // Adjust as needed.
        let count = 0
        let node: Node | null = null

        const processBatch = () => {
          count = 0
          while (count < batchSize && (node = walker.nextNode())) {
            this.processWalkerNode(node, walker, replacements, skipTextUntil)
            count++
          }
          if (!node) {
            // No more nodes to process.
            resolve()
          }
          else {
            // Schedule the next batch.
            requestAnimationFrame(processBatch)
          }
        }

        requestAnimationFrame(processBatch)
      })
    }
    else {
      // Synchronous processing.
      const walker = this.createTreeWalker(root)
      let node: Node | null
      while ((node = walker.nextNode())) {
        this.processWalkerNode(node, walker, replacements, skipTextUntil)
      }
    }
  }

  async processDocument({
    root,
    replacements,
    asyncProcessing = true,
  }: {
    root: HTMLElement
    replacements: ReplacementsMap
    asyncProcessing?: boolean
  }): Promise<void> {
    const startTime = performance.now()

    // Process document title synchronously.
    if (document.title) {
      TextProcessor.originalTitle = document.title
      const matches = this.findMatches(document.title, replacements)
      if (matches.length > 0) {
        document.title = this.replaceInString(document.title, matches)
        this.metrics.replacementsMade += matches.length
      }
    }

    await this.processSubtree(root, replacements, asyncProcessing)

    this.metrics.processingTime = performance.now() - startTime

    // @ts-expect-error -- values are defined by WXT
    if ((import.meta.env as { DEV: boolean }).DEV) {
      await debugLog('replacement metrics', {
        nodesProcessed: this.metrics.nodesProcessed,
        replacementsMade: this.metrics.replacementsMade,
        accessibilityAttributesUpdated: this.metrics.accessibilityAttributesUpdated,
        processingTime: `${this.metrics.processingTime.toFixed(2)}ms`,
      })
    }
  }

  private createTreeWalker(root: HTMLElement): TreeWalker {
    return document.createTreeWalker(
      root,
      NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT,
      { acceptNode: (node: Node) => this.acceptWalkerNode(node) },
    )
  }

  private acceptWalkerNode(node: Node): number {
    if (node.nodeType === Node.TEXT_NODE) {
      return this.processedNodes.has(node)
        ? NodeFilter.FILTER_REJECT
        : NodeFilter.FILTER_ACCEPT
    }

    if (node.nodeType === Node.ELEMENT_NODE) {
      const el = node as HTMLElement
      if (!this.shouldProcessElement(el)) return NodeFilter.FILTER_REJECT
      return NodeFilter.FILTER_ACCEPT
    }

    // Path shouldn't reach here
    return NodeFilter.FILTER_ACCEPT
  }

  /**
   * Form controls and editable regions: process attributes but not descendant text (matches legacy shouldProcessText).
   */
  private isFormOrEditable(element: HTMLElement): boolean {
    if (TextProcessor.formElements.has(element.tagName.toLowerCase())) return true
    for (const [attr, values] of Object.entries(TextProcessor.excludedAttributes)) {
      const attrValue = element.getAttribute(attr)?.toLowerCase()
      if (attrValue !== undefined && values.includes(attrValue)) return true
    }
    return false
  }

  private processWalkerNode(
    node: Node,
    walker: TreeWalker,
    replacements: ReplacementsMap,
    skipTextUntil: { current: HTMLElement | null },
  ): void {
    if (skipTextUntil.current && !skipTextUntil.current.contains(node)) {
      skipTextUntil.current = null
    }
    if (node.nodeType === Node.ELEMENT_NODE) {
      const el = node as HTMLElement
      this.processElementNode(node, replacements)
      if (!skipTextUntil.current && this.isFormOrEditable(el)) {
        skipTextUntil.current = el
      }
    }
    else if (node.nodeType === Node.TEXT_NODE) {
      if (!skipTextUntil.current) {
        const textNode = node as Text
        const matches = this.findMatches(textNode.nodeValue ?? '', replacements)
        if (matches.length > 0) {
          const lastInserted = this.replaceTextInNode(textNode, matches)
          // TreeWalker keeps a detached currentNode after replaceChild; sync to inserted subtree.
          if (lastInserted) walker.currentNode = lastInserted
        }
      }
    }
  }

  private findMatches(text: string, replacements: ReplacementsMap): TextMatch[] {
    const matches: TextMatch[] = []

    for (const [pattern, replacement] of replacements) {
      pattern.lastIndex = 0 // Reset for global patterns
      let match
      while ((match = pattern.exec(text)) !== null) {
        matches.push({
          text: match[0],
          index: match.index,
          pattern,
          replacement,
        })
      }
    }

    return matches.length > 0 ? resolveMatches(text, matches) : matches
  }

  /** Applies matches from findMatches to a plain string, for places that can't hold elements (attributes, title) */
  private replaceInString(text: string, matches: TextMatch[]): string {
    let result = ''
    let lastIndex = 0
    for (const { text: matched, index, replacement } of matches) {
      result += text.slice(lastIndex, index) + caseMatchReplacement(matched, replacement)
      lastIndex = index + matched.length
    }
    return result + text.slice(lastIndex)
  }

  private processElementNode(node: Node, replacements: ReplacementsMap): void {
    this.metrics.nodesProcessed++

    const element = node as HTMLElement

    for (const attr of TextProcessor.accessibilityAttributes) {
      if (element.hasAttribute(attr)) {
        const value = element.getAttribute(attr)
        if (value) {
          const newValue = this.replaceInString(value, this.findMatches(value, replacements))

          if (newValue !== value) {
            // Store original value before replacement (camelCase)
            element.dataset[getDataKey(attr)] = value
            element.setAttribute(attr, newValue)
            this.metrics.accessibilityAttributesUpdated++
          }
        }
      }
    }
  }

  private replaceTextInNode(textNode: Text, matches: TextMatch[]): Node | null {
    const originalText = textNode.nodeValue
    if (!originalText || !textNode.parentNode) return null

    let lastIndex = 0
    // Create a fragment to hold the text and replacement spans before replacement
    const fragments = new DocumentFragment()

    matches.forEach(({ text, index, replacement }) => {
      // Add any unmatched text that appears before the current match to the container
      if (index > lastIndex) {
        fragments.appendChild(
          document.createTextNode(originalText.slice(lastIndex, index)),
        )
      }

      // Create span replacement (highlight determined by theme, set in style).
      // Removed names still get an empty span, since it holds the original text for reverting.
      const spanElement = document.createElement('span')
      spanElement.setAttribute('deadname', '')
      spanElement.dataset.original = text
      spanElement.textContent = caseMatchReplacement(text, replacement)
      fragments.appendChild(spanElement)

      this.metrics.replacementsMade++

      lastIndex = index + text.length
    })

    // Add any remaining text that appears after the last match to the container
    if (lastIndex < originalText.length) {
      fragments.appendChild(
        document.createTextNode(originalText.slice(lastIndex)),
      )
    }

    const lastInserted = fragments.lastChild
    textNode.parentNode.replaceChild(fragments, textNode)
    this.processedNodes.add(textNode)
    return lastInserted
  }

  private shouldProcessElement(element: HTMLElement): boolean {
    return !(
      (element.tagName.toLowerCase() === 'span' && element.hasAttribute('deadname'))
      || element.tagName.toLowerCase() === 'script'
      || element.tagName.toLowerCase() === 'style'
      || element.tagName.toLowerCase() === 'noscript'
      || element.tagName.toLowerCase() === 'template'
      || element.tagName.toLowerCase() === 'svg'
      // Rejecting here skips the whole subtitle subtree, so only the container
      // itself needs to match
      || isSubtitleElement(element)
    )
  }

  static revertAllReplacements(): void {
    void debugLog('reverting all replacements')

    // Revert document title
    if (TextProcessor.originalTitle !== null) {
      document.title = TextProcessor.originalTitle
      TextProcessor.originalTitle = null
    }

    TextProcessor.accessibilityAttributes.forEach((attr) => {
      const selector = `[data-deadname-${attr}]`
      const dataKey = getDataKey(attr)
      document.querySelectorAll(selector).forEach((el) => {
        const original = (el as HTMLElement).dataset[dataKey]
        if (original) {
          (el as HTMLElement).setAttribute(attr, original)
          // eslint-disable-next-line @typescript-eslint/no-dynamic-delete
          delete (el as HTMLElement).dataset[dataKey]
        }
      })
    })

    const replacedSpans = document.querySelectorAll('span[deadname]')
    replacedSpans.forEach((span) => {
      const original = (span as HTMLElement).dataset.original
      if (original) {
        const textNode = document.createTextNode(original)
        span.parentNode?.replaceChild(textNode, span)
      }
    })
  }
}
