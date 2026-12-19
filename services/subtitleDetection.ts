/**
 * Detects video subtitle / closed-caption containers so they can be skipped.
 *
 * A deadname in subtitles is almost always a common word or another character's
 * name, not the user's (e.g. a French word in Netflix subtitles). Subtitles are
 * also re-rendered constantly, so we skip them all together.
 *
 * Native `<track>` captions render in the video's closed shadow DOM, out of
 * reach of content scripts. Custom players render into ordinary DOM with no
 * standard naming, so we match a curated list of markers.
 *
 * Matching is conservative: a miss leaves this bug on one site, but a false
 * match leaves a deadname visible, which is worse. So bare `caption` /
 * `subtitle` are not markers; they're too common on article and image captions.
 */

/*
 * Markers are lowercased prefixes matched against each whitespace-separated token of
 * MARKED_ATTRIBUTES. Prefix (not substring) matching stops page classes like
 * `image-caption-overlay` from matching. When adding a site, prefer the
 * player's namespaced marker (e.g. `jw-captions`) over a bare word.
 */

/** Generic markers: only count inside a video player, since pages reuse these names. */
const GENERIC_MARKERS: readonly string[] = [
  'timedtext',
  'timed-text',
  'texttrack',
  'text-track',
  'closedcaption',
  'closed-caption',
  'caption-window',
  'captions-window',
  'caption-overlay',
  'captions-overlay',
  'caption-segment',
  'captions-text',
  'caption-text-track',
  'subtitle-overlay',
  'subtitles-overlay',
  'subtitle-container',
  'subtitles-container',
  'subtitle-window',
  'subtitles-window',
]

/** Player-specific markers: namespaced, so they count anywhere. */
const PLAYER_MARKERS: readonly string[] = [
  'player-timedtext', // Netflix
  'player-captions', // Twitch
  'ytp-caption', // YouTube
  'jw-captions', // JW Player
  'plyr__captions', // Plyr
  'vp-captions', // Vimeo
  'vjs-text-track', // Video.js
  'shaka-text-container', // Shaka Player
  'libjass-subs', // libjass (Crunchyroll, Plex)
  'atvwebplayersdk-caption', // Amazon Prime Video
  'dss-subtitle', // Disney+ / Star+
  'captionsoverlay', // Kaltura
  'bmpui-ui-subtitle', // Bitmovin
]

/** Data attributes cover players with hashed class names but stable test hooks. */
const MARKED_ATTRIBUTES: readonly string[] = [
  'class',
  'id',
  'data-testid',
  'data-a-target',
  'data-purpose',
]

/**
 * Matches a marker at the start of any token, ignoring case. This runs on every
 * element, and a regex is far faster here than one long `matches()` selector.
 */
function buildMarkerPattern(markers: readonly string[]): RegExp {
  return new RegExp(`(?:^|[\\t\\n\\f\\r ])(?:${markers.join('|')})`, 'i')
}

const PLAYER_PATTERN = buildMarkerPattern(PLAYER_MARKERS)
const GENERIC_PATTERN = buildMarkerPattern(GENERIC_MARKERS)

function hasMarkedAttribute(element: Element, pattern: RegExp): boolean {
  return MARKED_ATTRIBUTES.some(attr => pattern.test(element.getAttribute(attr) ?? ''))
}

/** Levels above a generic match to look for its player; players nest it 1–3 deep. */
const MAX_PLAYER_DEPTH = 5

/**
 * True if a nearby ancestor is named like a player and contains a `<video>`. A
 * `<video>` alone isn't enough: pages often share a wrapper with an unrelated one.
 * `<main>` and `<body>` are never the player, whatever they're named.
 */
function isInVideoPlayer(element: Element): boolean {
  let current = element.parentElement
  for (let depth = 0; current && depth < MAX_PLAYER_DEPTH; depth++) {
    if (current.matches('main, body')) return false
    if (hasMarkedAttribute(current, /player/i) && current.querySelector('video')) return true
    current = current.parentElement
  }
  return false
}

/** True if the element itself is a subtitle container (TreeWalker skips its subtree). */
export function isSubtitleElement(element: Element): boolean {
  // <track> has no rendered text, but label/srclang would be processed
  return element.localName === 'track'
    || hasMarkedAttribute(element, PLAYER_PATTERN)
    || (hasMarkedAttribute(element, GENERIC_PATTERN) && isInVideoPlayer(element))
}

/**
 * True if the element or any ancestor is a subtitle container. Mutation roots
 * are often below the marker element, since players swap cue text inside it.
 */
export function isInSubtitleContainer(element: Element): boolean {
  let current: Element | null = element
  while (current) {
    if (isSubtitleElement(current)) return true
    current = current.parentElement
  }
  return false
}
