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
 * Markers are lowercased prefixes matched against each space-separated token of
 * MARKED_ATTRIBUTES. Prefix (not substring) matching stops page classes like
 * `image-caption-overlay` from matching. When adding a site, prefer the
 * player's namespaced marker (e.g. `jw-captions`) over a bare word.
 */

/** Generic markers: only count near a `<video>`, since pages reuse these names. */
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
 * Built once for native `matches`/`closest`. `^=` matches the first token,
 * `*=" …"` later ones (space-separated only), `i` ignores case.
 */
function buildSelector(markers: readonly string[]): string {
  return MARKED_ATTRIBUTES.flatMap(attr => markers.flatMap(marker => [
    `[${attr}^="${marker}" i]`,
    `[${attr}*=" ${marker}" i]`,
  ])).join(',')
}

// <track> has no rendered text, but label/srclang would be processed
const PLAYER_SELECTOR = `track,${buildSelector(PLAYER_MARKERS)}`
const GENERIC_SELECTOR = buildSelector(GENERIC_MARKERS)

/** Levels above a generic match to look for its `<video>`; players nest it 1–3 deep. */
const MAX_PLAYER_DEPTH = 5

/** True if a `<video>` sits within the few ancestors around `element`, i.e. its player. */
function isNearVideo(element: Element): boolean {
  let current = element.parentElement
  for (let depth = 0; current && depth < MAX_PLAYER_DEPTH; depth++) {
    if (current.querySelector('video')) return true
    current = current.parentElement
  }
  return false
}

/** True if the element itself is a subtitle container (TreeWalker skips its subtree). */
export function isSubtitleElement(element: HTMLElement): boolean {
  return element.matches(PLAYER_SELECTOR)
    || (element.matches(GENERIC_SELECTOR) && isNearVideo(element))
}

/**
 * True if the element or any ancestor is a subtitle container. Mutation roots
 * are often below the marker element, since players swap cue text inside it.
 */
export function isInSubtitleContainer(element: HTMLElement): boolean {
  if (element.closest(PLAYER_SELECTOR)) return true
  let generic = element.closest(GENERIC_SELECTOR)
  while (generic) {
    if (isNearVideo(generic)) return true
    generic = generic.parentElement?.closest(GENERIC_SELECTOR) ?? null
  }
  return false
}
