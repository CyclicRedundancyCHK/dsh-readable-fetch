/** Stateless pagination. Only a fragment sent back by the caller selects a later page. */
import { createHash } from 'node:crypto'
import { WebError } from '@deepseek-ai/dsh-web'

const prefix = '#dsh-read='

function stale() {
  return new WebError('Page changed or cursor is invalid. Fetch the original URL again.', 'WEB_PAGE_CHANGED')
}

export function splitRequest(raw) {
  // Leave space for our fragment on a full-length 2048-character resource URL.
  if (raw.length > 2091) throw new WebError('URL too long.', 'WEB_INVALID_URL')
  let url
  try {
    url = new URL(raw)
  } catch {
    throw new WebError('Expected a valid HTTP(S) URL.', 'WEB_INVALID_URL')
  }
  let cursor
  if (url.hash.startsWith(prefix)) {
    const match = /^#dsh-read=([1-9]\d{0,7})\.([a-f0-9]{24})$/.exec(url.hash)
    if (!match) throw stale()
    cursor = { offset: Number(match[1]), digest: match[2] }
  }
  url.hash = ''
  return { url, cursor }
}

/** A cursor refers to the final URL and complete rendered text, not a stored copy. */
export function page(text, finalUrl, cursor, pageChars) {
  const start = cursor?.offset ?? 0
  if (!cursor && text.length <= pageChars) return { content: text, truncated: false }
  const digest = createHash('sha256').update(finalUrl).update('\0').update(text).digest('hex').slice(0, 24)
  if (cursor && (cursor.digest !== digest || start >= text.length || isLow(text.charCodeAt(start)))) throw stale()
  let end = Math.min(text.length, start + pageChars)
  if (isLow(text.charCodeAt(end))) end--
  const truncated = end < text.length
  const next = truncated ? '\n\n[Readable fetch: next page at the same URL with fragment ' +
    prefix + end + '.' + digest + ']' : ''
  return { content: text.slice(start, end) + next, truncated }
}

function isLow(code) {
  return code >= 0xdc00 && code <= 0xdfff
}
