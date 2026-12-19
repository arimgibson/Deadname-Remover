// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createReplacementsMap } from '@/entrypoints/content/utils'
import type { Names, ReplacementsMap } from '@/utils/types'
import { DOMObserver } from '../domObserver'
import { TextProcessor } from '../textProcessor'

function replacementsFor(names: Partial<Names>): ReplacementsMap {
  return createReplacementsMap({ first: [], middle: [], last: [], email: [], ...names })
}

/** Builds a map of middle names, where a blank proper name is a removal. */
function middle(...mappings: [string, string][]): ReplacementsMap {
  return replacementsFor({ middle: mappings.map(mapping => ({ mappings: mapping })) })
}

function render(text: string): HTMLElement {
  const p = document.createElement('p')
  p.textContent = text
  document.body.replaceChildren(p)
  return p
}

function processText(text: string, replacements: ReplacementsMap): string | null {
  const p = render(text)
  void new TextProcessor().processSubtree(document.body, replacements, false)
  return p.textContent
}

const removeMarie = middle(['Marie', ''])

// [description, original, expected]
const spacingCases = [
  ['in the middle', 'Jane Marie Doe', 'Jane Doe'],
  ['at the start', 'Marie Doe', 'Doe'],
  ['at the end', 'Jane Marie', 'Jane'],
  ['alone', 'Marie', ''],
  ['before a comma', 'Jane Marie, hello', 'Jane, hello'],
  ['after an opening bracket', 'Hi (Marie Doe)', 'Hi (Doe)'],
  ['after an opening quote', 'Hi "Marie Doe"', 'Hi "Doe"'],
  ['between non-breaking spaces', 'Jane\u00A0Marie\u00A0Doe', 'Jane\u00A0Doe'],
  ['between newlines', 'Jane\nMarie\nDoe', 'Jane\nDoe'],
  ['in all caps', 'JANE MARIE DOE', 'JANE DOE'],
  ['in lowercase', 'jane marie doe', 'jane doe'],
  ['more than once', 'Marie Doe and Jane Marie Doe', 'Doe and Jane Doe'],
  ['after a hyphen, without joining the names around it', 'Jane-Marie Doe', 'Jane- Doe'],
  ['inside a longer word (not a match)', 'Mariella Doe', 'Mariella Doe'],
] as const

afterEach(() => {
  TextProcessor.revertAllReplacements()
  document.body.replaceChildren()
  document.title = ''
})

describe('removing a name', () => {
  it.each(spacingCases)('tidies spacing in text when the name is %s', (_description, original, expected) => {
    expect(processText(original, removeMarie)).toBe(expected)
  })

  it.each(spacingCases)('tidies spacing in attributes when the name is %s', (_description, original, expected) => {
    const p = render('')
    p.setAttribute('title', original)
    void new TextProcessor().processSubtree(document.body, removeMarie, false)

    expect(p.getAttribute('title')).toBe(expected)
  })

  it.each([
    ['Marie Rose Doe', 'Doe'],
    ['Jane Marie Rose Doe', 'Jane Doe'],
    ['Jane Rose Marie', 'Jane'],
    ['Marie Marie Doe', 'Doe'],
    ['(Marie Rose Doe)', '(Doe)'],
  ])('removes neighbouring names from %j', (original, expected) => {
    expect(processText(original, middle(['Marie', ''], ['Rose', '']))).toBe(expected)
  })

  it('works alongside replacements', () => {
    const replacements = replacementsFor({
      first: [{ mappings: ['John', 'Jane'] }],
      middle: [{ mappings: ['Marie', ''] }],
      last: [{ mappings: ['Smith', 'Doe'] }],
    })

    expect(processText('Hello John Marie Smith!', replacements)).toBe('Hello Jane Doe!')
    expect(processText('JOHN MARIE SMITH', replacements)).toBe('JANE DOE')
  })

  it.each([
    ['alt'],
    ['aria-label'],
    ['aria-description'],
    ['title'],
    ['placeholder'],
  ])('removes the name from the %s attribute and restores it on revert', (attribute) => {
    const p = render('')
    p.setAttribute(attribute, 'Jane Marie Doe')
    void new TextProcessor().processSubtree(document.body, removeMarie, false)
    expect(p.getAttribute(attribute)).toBe('Jane Doe')

    TextProcessor.revertAllReplacements()
    expect(p.getAttribute(attribute)).toBe('Jane Marie Doe')
  })

  it.each([true, false])('handles the page title and body with asyncProcessing: %s', async (asyncProcessing) => {
    document.title = 'Jane Marie Doe - Profile'
    const p = render('Jane Marie Doe')
    await new TextProcessor().processDocument({ root: document.body, replacements: removeMarie, asyncProcessing })
    expect(document.title).toBe('Jane Doe - Profile')
    expect(p.textContent).toBe('Jane Doe')

    TextProcessor.revertAllReplacements()
    expect(document.title).toBe('Jane Marie Doe - Profile')
    expect(p.textContent).toBe('Jane Marie Doe')
  })

  it.each(spacingCases)('restores the exact original text when the name is %s', (_description, original) => {
    processText(original, removeMarie)
    TextProcessor.revertAllReplacements()

    expect(document.body.textContent).toBe(original)
    expect(document.querySelector('span[deadname]')).toBeNull()
  })

  it('can be changed to a replacement and back', () => {
    const p = render('Jane Marie Doe')
    const process = (replacements: ReplacementsMap) => {
      TextProcessor.revertAllReplacements()
      void new TextProcessor().processSubtree(document.body, replacements, false)
    }

    process(removeMarie)
    expect(p.textContent).toBe('Jane Doe')
    process(middle(['Marie', 'Rose']))
    expect(p.textContent).toBe('Jane Rose Doe')
    process(removeMarie)
    // The name is in its own text node by now, so the spaces around it can't be tidied
    expect(p.textContent.replace(/\s+/g, ' ')).toBe('Jane Doe')
  })

  it('removes the name from content added later', async () => {
    const observer = new DOMObserver(new TextProcessor())
    observer.setup(removeMarie)
    try {
      const p = render('Jane Marie Doe')
      await vi.waitFor(() => {
        expect(p.textContent).toBe('Jane Doe')
      })
    }
    finally {
      observer.disconnect()
    }
  })
})

describe('overlapping deadnames', () => {
  it.each([
    ['removal listed last', middle(['Marie Claire', 'Alex'], ['Marie', ''])],
    ['removal listed first', middle(['Marie', ''], ['Marie Claire', 'Alex'])],
    ['replacement listed last', middle(['Marie Claire', 'Alex'], ['Marie', 'Sam'])],
    ['replacement listed first', middle(['Marie', 'Sam'], ['Marie Claire', 'Alex'])],
  ])('uses the longest match, with the %s', (_description, replacements) => {
    expect(processText('Marie Claire Doe', replacements)).toBe('Alex Doe')

    const p = render('')
    p.setAttribute('title', 'Marie Claire Doe')
    void new TextProcessor().processSubtree(document.body, replacements, false)
    expect(p.getAttribute('title')).toBe('Alex Doe')
  })
})

describe('replacing a name', () => {
  it.each([
    ['Jane Marie Doe', 'Jane Rose Doe'],
    ['Marie Doe', 'Rose Doe'],
    ['JANE MARIE DOE', 'JANE ROSE DOE'],
    ['jane marie doe', 'jane rose doe'],
    ['(Marie  Doe)', '(Rose  Doe)'],
  ])('keeps spacing and capitalization in %j', (original, expected) => {
    expect(processText(original, middle(['Marie', 'Rose']))).toBe(expected)
  })
})
