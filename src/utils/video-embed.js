/**
 * The address a YouTube or Vimeo video is embedded from — one place, for both `Media` components.
 *
 * `playlist` is how YouTube loops a single video: it names the video again. So it is sent only for
 * a video that loops. ⛔ Until 2026-11-06 each `Media` built the address itself, and both sent an
 * empty `playlist=` on every video that didn't loop. YouTube answers that with "This video is
 * unavailable", so no YouTube video played through kit unless it looped (reported by a site's
 * developer, with two frames side by side identical but for that parameter).
 *
 * YouTube is embedded from its privacy-enhanced host, which sets no cookie until the visitor
 * plays, as Vimeo is asked not to track (`dnt=1`): a site serving visitors anywhere should not
 * have to opt into either.
 *
 * @module @uniweb/kit/utils/video-embed
 */

const YOUTUBE_HOST = /(^|\.)(youtube\.com|youtube-nocookie\.com)$/

/** The characters a video's id is made of: what follows them in a pasted address (`?t=30`) is not the id. */
const VIDEO_ID = /^[\w-]+/

/**
 * An address as an author wrote it, made absolute: a pasted `youtu.be/…` or `www.youtube.com/…`
 * often has no scheme. Null for a path on the site itself, which names no video of YouTube's.
 *
 * @param {string} url
 * @returns {URL|null}
 */
function absolute(url) {
  const written = url.trim()
  let address = written
  if (written.startsWith('//')) address = `https:${written}`
  else if (written.startsWith('/')) return null
  else if (!/^[a-z][a-z\d+.-]*:/i.test(written)) address = `https://${written}`
  try {
    return new URL(address)
  } catch {
    return null
  }
}

/**
 * A YouTube video's id, from any address that names one: `watch?v=`, `youtu.be/`, `embed/`,
 * `shorts/` or `live/`, with or without a scheme. Null for anything else.
 *
 * ⛔ For part of 2026-11-06 an address with no scheme was read as a path on youtube.com, and
 * `youtu.be/ID` or `www.youtube.com/embed/ID` named no video: the old pattern had found the id in
 * the text, and those videos stopped playing.
 *
 * @param {string} url
 * @returns {string|null}
 */
export function youTubeId(url) {
  if (!url || typeof url !== 'string') return null
  const address = absolute(url)
  if (!address) return null
  let id = null
  if (address.hostname === 'youtu.be') {
    id = address.pathname.split('/')[1]
  } else if (YOUTUBE_HOST.test(address.hostname)) {
    const [, kind, segment] = address.pathname.split('/')
    id = address.searchParams.get('v') || (['embed', 'shorts', 'live'].includes(kind) ? segment : null)
  }
  return id?.match(VIDEO_ID)?.[0] || null
}

/**
 * Seconds from a written time: `90`, `90s`, `1m30s`, `1h2m3s`. Null for none, zero or anything else.
 *
 * @param {string|null} value
 * @returns {number|null}
 */
function seconds(value) {
  const written = typeof value === 'string' ? value.trim() : ''
  const m = written && /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s?)?$/.exec(written)
  if (!m) return null
  const total = Number(m[1] || 0) * 3600 + Number(m[2] || 0) * 60 + Number(m[3] || 0)
  return total > 0 ? total : null
}

/**
 * Where a YouTube video starts, in seconds, as its address says: `t=` on a shared link
 * (`youtu.be/ID?t=90`, `watch?v=ID&t=1m30s`, or after `#`, as older links have it) and `start=`
 * on an embed's. Null for an address that names no time.
 *
 * ⛔ Until 2026-12-09 the time was dropped when the embed's address was rebuilt, so a video an
 * author shared from a moment started at its beginning.
 *
 * @param {string} url
 * @returns {number|null}
 */
export function youTubeStart(url) {
  if (!youTubeId(url)) return null
  const address = absolute(url)
  const hash = new URLSearchParams(address.hash.slice(1))
  return seconds(address.searchParams.get('t') ?? address.searchParams.get('start') ?? hash.get('t'))
}

/**
 * Where a Vimeo video starts, in seconds, as its address says (`vimeo.com/ID#t=90s`). Null for none.
 *
 * @param {string} url
 * @returns {number|null}
 */
export function vimeoStart(url) {
  if (!vimeoId(url)) return null
  return seconds(new URLSearchParams(url.split('#')[1] || '').get('t'))
}

/**
 * A Vimeo video's id. Null for anything else.
 *
 * @param {string} url
 * @returns {string|null}
 */
export function vimeoId(url) {
  if (!url || typeof url !== 'string') return null
  return url.match(/vimeo\.com\/(?:video\/)?(\d+)/)?.[1] || null
}

/**
 * The address to embed a YouTube video from.
 *
 * @param {string} id - the video's id (`youTubeId`)
 * @param {{ autoplay?: boolean, muted?: boolean, loop?: boolean, start?: number|null }} [options] -
 *   `start`, in seconds, from `youTubeStart`
 * @returns {string}
 */
export function youTubeEmbedUrl(id, { autoplay = false, muted = false, loop = false, start = null } = {}) {
  const params = new URLSearchParams({ enablejsapi: '1', rel: '0' })
  if (start > 0) params.set('start', String(Math.floor(start)))
  if (autoplay) params.set('autoplay', '1')
  if (muted) params.set('mute', '1')
  if (loop) {
    params.set('loop', '1')
    params.set('playlist', id)
  }
  return `https://www.youtube-nocookie.com/embed/${encodeURIComponent(id)}?${params}`
}

/**
 * The address to embed a Vimeo video from.
 *
 * @param {string} id - the video's id (`vimeoId`)
 * @param {{ autoplay?: boolean, muted?: boolean, loop?: boolean, start?: number|null }} [options] -
 *   `start`, in seconds, from `vimeoStart`
 * @returns {string}
 */
export function vimeoEmbedUrl(id, { autoplay = false, muted = false, loop = false, start = null } = {}) {
  const params = new URLSearchParams({ dnt: '1' })
  if (autoplay) params.set('autoplay', '1')
  if (muted) params.set('muted', '1')
  if (loop) params.set('loop', '1')
  const at = start > 0 ? `#t=${Math.floor(start)}s` : ''
  return `https://player.vimeo.com/video/${encodeURIComponent(id)}?${params}${at}`
}
