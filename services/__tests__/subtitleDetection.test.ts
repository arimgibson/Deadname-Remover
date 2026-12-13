import { describe, expect, it } from 'vitest'
import { isInSubtitleContainer, isSubtitleElement } from '../subtitleDetection'
import { TextProcessor } from '../textProcessor'

// This project's test environment has no real DOM (see domObserver.test.ts and
// siteFiltering.test.ts), so we stand in minimal fakes for the handful of
// properties subtitleDetection.ts reads.
function fakeElement({
  tag = 'div',
  attributes = {},
  parent = null,
}: {
  tag?: string
  attributes?: Record<string, string>
  parent?: HTMLElement | null
} = {}): HTMLElement {
  return {
    tagName: tag.toUpperCase(),
    parentElement: parent,
    getAttribute: (name: string) => attributes[name] ?? null,
    hasAttribute: (name: string) => name in attributes,
  } as unknown as HTMLElement
}

describe('isSubtitleElement', () => {
  it.each([
    ['Netflix', { class: 'player-timedtext-text-container' }],
    ['YouTube', { class: 'ytp-caption-segment' }],
    ['Video.js', { class: 'vjs-text-track-display' }],
    ['JW Player', { class: 'jw-captions jw-reset' }],
    ['Plyr', { class: 'plyr__captions' }],
    ['Vimeo', { class: 'vp-captions' }],
    ['Shaka Player', { class: 'shaka-text-container' }],
    ['libjass (Crunchyroll, Plex)', { class: 'libjass-subs' }],
    ['Twitch', { class: 'player-captions-container' }],
    ['Hulu', { class: 'ClosedCaption' }],
    ['Bitmovin', { class: 'bmpui-ui-subtitle-overlay' }],
    ['a player exposing only a test hook', { 'data-testid': 'closed-caption-text' }],
    ['an id instead of a class', { id: 'caption-window-1' }],
  ])('detects the %s caption container', (_name, attributes) => {
    expect(isSubtitleElement(fakeElement({ attributes }))).toBe(true)
  })

  it('detects <track>, whose label/srclang would otherwise be rewritten', () => {
    expect(isSubtitleElement(fakeElement({ tag: 'track' }))).toBe(true)
  })

  it.each([
    ['an article subheading', { class: 'article-subtitle' }],
    ['an image caption', { class: 'figure-caption' }],
    ['a table caption', { class: 'caption' }],
    ['a hero subtitle', { class: 'hero-subtitle-container' }],
    ['a gallery caption overlay', { class: 'image-caption-overlay' }],
    ['a class that merely contains a marker', { class: 'context-track' }],
    ['a plain element', {}],
  ])('does not treat %s as a subtitle', (_name, attributes) => {
    expect(isSubtitleElement(fakeElement({ attributes }))).toBe(false)
  })
})

describe('isInSubtitleContainer', () => {
  it('detects a cue nested inside a caption container', () => {
    const container = fakeElement({ attributes: { class: 'player-timedtext' } })
    const window = fakeElement({ parent: container })
    const cue = fakeElement({ tag: 'span', parent: window })

    expect(isInSubtitleContainer(cue)).toBe(true)
  })

  it('does not walk past unrelated ancestors', () => {
    const body = fakeElement({ tag: 'body' })
    const article = fakeElement({ attributes: { class: 'article-body' }, parent: body })
    const paragraph = fakeElement({ tag: 'p', parent: article })

    expect(isInSubtitleContainer(paragraph)).toBe(false)
  })
})

describe('TextProcessor subtitle handling', () => {
  // Processing a root reaches document.createTreeWalker, which throws in this
  // DOM-less environment — so "does not throw" is the signal that the subtitle
  // early return fired, and the control case below proves the signal is real.
  it('skips a subtree rooted inside a caption container', () => {
    const container = fakeElement({ attributes: { class: 'ytp-caption-window-container' } })
    const cue = fakeElement({ tag: 'span', parent: container })

    expect(() => new TextProcessor().processSubtree(cue, new Map(), false)).not.toThrow()
  })

  it('still walks a subtree that is not a subtitle', () => {
    const article = fakeElement({ attributes: { class: 'article-body' } })
    const paragraph = fakeElement({ tag: 'p', parent: article })

    expect(() => new TextProcessor().processSubtree(paragraph, new Map(), false)).toThrow()
  })
})
