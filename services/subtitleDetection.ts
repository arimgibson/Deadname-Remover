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

/**
 * Lowercased prefixes matched against each space-separated token of
 * MARKED_ATTRIBUTES. Prefix (not substring) matching stops page classes like
 * `image-caption-overlay` from matching. When adding a site, prefer the
 * player's namespaced marker (e.g. `jw-captions`) over a bare word.
 */
const SUBTITLE_MARKERS: readonly string[] = [
  // Generic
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

  // Player-specific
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

/** Ancestor search cap; mutation roots are usually 1–2 levels below the container. */
const MAX_ANCESTOR_DEPTH = 20

/** True if the element itself is a subtitle container (TreeWalker skips its subtree). */
export function isSubtitleElement(element: HTMLElement): boolean {
  // <track> has no rendered text, but its label/srclang attributes would be processed
  if (element.tagName.toLowerCase() === 'track') return true

  for (const attr of MARKED_ATTRIBUTES) {
    const value = element.getAttribute(attr)
    if (!value) continue
    const tokens = value.toLowerCase().split(/\s+/)
    if (tokens.some(token => SUBTITLE_MARKERS.some(marker => token.startsWith(marker)))) return true
  }

  return false
}

/**
 * True if the element or an ancestor is a subtitle container. Needed because
 * players swap text inside the container per cue, so mutation roots passed to
 * `processSubtree` are often below the marker element.
 */
export function isInSubtitleContainer(element: HTMLElement): boolean {
  let current: HTMLElement | null = element
  let depth = 0
  while (current && depth < MAX_ANCESTOR_DEPTH) {
    if (isSubtitleElement(current)) return true
    current = current.parentElement
    depth++
  }
  return false
}
