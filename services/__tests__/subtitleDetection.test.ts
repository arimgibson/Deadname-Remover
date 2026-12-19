// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest'
import { isInSubtitleContainer, isSubtitleElement } from '../subtitleDetection'
import { createReplacementPattern, TextProcessor } from '../textProcessor'

function element(tag: string, attributes: Record<string, string> = {}): HTMLElement {
  const el = document.createElement(tag)
  for (const [name, value] of Object.entries(attributes)) el.setAttribute(name, value)
  return el
}

/** Renders markup into the body and returns the element with the given id. */
function render(html: string, id: string): HTMLElement {
  document.body.innerHTML = html
  const el = document.getElementById(id)
  if (!el) throw new Error(`no element with id "${id}"`)
  return el
}

/** Puts `el` in a player wrapper next to a `<video>`, returning `el`. */
function inPlayer(el: HTMLElement): HTMLElement {
  const player = element('div', { class: 'web-player' })
  player.append(element('video'), el)
  document.body.append(player)
  return el
}

/** Wraps `inner` in `depth` unmarked divs. */
function nest(inner: string, depth: number): string {
  return '<div>'.repeat(depth) + inner + '</div>'.repeat(depth)
}

afterEach(() => {
  document.body.innerHTML = ''
})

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
    ['Bitmovin', { class: 'bmpui-ui-subtitle-overlay' }],
    ['a marker in a later class token', { class: 'jw-reset jw-captions' }],
  ])('detects the %s caption container anywhere', (_name, attributes) => {
    expect(isSubtitleElement(element('div', attributes))).toBe(true)
  })

  it.each([
    ['space', ' '],
    ['tab', '\t'],
    ['newline', '\n'],
    ['form feed', '\f'],
    ['carriage return', '\r'],
  ])('detects a marker after a %s in both detectors', (_name, separator) => {
    const container = element('div', { class: `overlay${separator}player-timedtext-text-container` })
    const cue = element('span')
    container.append(cue)

    expect(isSubtitleElement(container)).toBe(true)
    expect(isInSubtitleContainer(cue)).toBe(true)
  })

  const genericMarkers = [
    ['Hulu', { class: 'ClosedCaption' }],
    ['a player exposing only a test hook', { 'data-testid': 'closed-caption-text' }],
    ['an id instead of a class', { id: 'caption-window-1' }],
    ['a subtitle container', { class: 'subtitle-container' }],
  ] as const

  it.each(genericMarkers)('detects a generic marker (%s) next to a <video>', (_name, attributes) => {
    expect(isSubtitleElement(inPlayer(element('div', attributes)))).toBe(true)
  })

  it.each(genericMarkers)('ignores a generic marker (%s) with no <video> nearby', (_name, attributes) => {
    const el = element('div', attributes)
    document.body.append(el)

    expect(isSubtitleElement(el)).toBe(false)
  })

  it('ignores a generic marker whose <video> is too far up to be its player', () => {
    const el = render(
      `<section class="web-player"><video></video>${nest('<div id="c" class="subtitle-container"></div>', 6)}</section>`,
      'c',
    )

    expect(isSubtitleElement(el)).toBe(false)
  })

  it('detects <track>, whose label/srclang would otherwise be rewritten', () => {
    expect(isSubtitleElement(element('track'))).toBe(true)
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
    expect(isSubtitleElement(element('div', attributes))).toBe(false)
  })
})

describe('isInSubtitleContainer', () => {
  it('detects a cue in the Netflix caption tree', () => {
    const cue = render(
      '<div class="player-timedtext"><div class="player-timedtext-text-container">'
      + '<span><span id="cue">-Then you have to get skates.</span></span>'
      + '</div></div>',
      'cue',
    )

    expect(isInSubtitleContainer(cue)).toBe(true)
  })

  it('detects a cue nested arbitrarily deep inside a caption container', () => {
    const cue = render(
      `<div class="player-timedtext">${nest('<span id="cue">cue</span>', 30)}</div>`,
      'cue',
    )

    expect(isInSubtitleContainer(cue)).toBe(true)
  })

  it('detects a cue inside a generic container next to a <video>', () => {
    const cue = render(
      '<div class="web-player"><video></video><div class="caption-window"><span id="cue">cue</span></div></div>',
      'cue',
    )

    expect(isInSubtitleContainer(cue)).toBe(true)
  })

  it('checks outer generic containers when the nearest one has no <video> nearby', () => {
    const cue = render(
      '<div class="web-player"><video></video><div class="caption-window">'
      + nest('<div class="caption-segment"><span id="cue">cue</span></div>', 6)
      + '</div></div>',
      'cue',
    )

    expect(isInSubtitleContainer(cue)).toBe(true)
  })

  it('ignores a generic container with no <video> nearby', () => {
    const text = render('<h2 class="subtitle-container"><span id="t">text</span></h2>', 't')

    expect(isInSubtitleContainer(text)).toBe(false)
  })

  it('does not match unrelated ancestors', () => {
    const paragraph = render('<article class="article-body"><p id="p">text</p></article>', 'p')

    expect(isInSubtitleContainer(paragraph)).toBe(false)
  })
})

describe('TextProcessor subtitle handling', () => {
  const replacements = new Map([[createReplacementPattern('skates'), 'something']])

  it('leaves text inside a caption container unreplaced', () => {
    const cue = render(
      `<div class="ytp-caption-window-container">${nest('<span id="cue">get skates</span>', 30)}</div>`,
      'cue',
    )

    void new TextProcessor().processSubtree(cue, replacements, false)

    expect(cue.textContent).toBe('get skates')
    expect(cue.querySelector('span[deadname]')).toBeNull()
  })

  it('skips a caption container found while walking the page', () => {
    document.body.innerHTML = '<p id="p">get skates</p>'
      + '<div class="player-timedtext"><span id="cue">get skates</span></div>'

    void new TextProcessor().processSubtree(document.body, replacements, false)

    expect(document.getElementById('p')?.textContent).toBe('get something')
    expect(document.getElementById('cue')?.textContent).toBe('get skates')
  })

  it('replaces a page heading that only shares a generic marker name', () => {
    document.body.innerHTML = '<h2 id="h" class="subtitle-container">get skates</h2>'
    const heading = document.getElementById('h')

    void new TextProcessor().processSubtree(document.body, replacements, false)

    expect(heading?.textContent).toBe('get something')
  })

  it.each([
    ['<body>', '', ''],
    ['<main>', '<main>', '</main>'],
    ['a <main> named after a player', '<main class="player-page">', '</main>'],
    ['an app root', '<div id="root">', '</div>'],
  ])('replaces a heading that shares %s with an unrelated <video>', (_name, open, close) => {
    const heading = render(
      `${open}<h2 id="h" class="subtitle-container">get skates</h2>`
      + `<div class="web-player"><video></video></div>${close}`,
      'h',
    )

    void new TextProcessor().processSubtree(document.body, replacements, false)

    expect(heading.textContent).toBe('get something')
  })

  it('still replaces text that is not a subtitle', () => {
    const paragraph = render('<article class="article-body"><p id="p">get skates</p></article>', 'p')

    void new TextProcessor().processSubtree(paragraph, replacements, false)

    expect(paragraph.textContent).toBe('get something')
  })
})
