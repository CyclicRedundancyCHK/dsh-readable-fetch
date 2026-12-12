/** Anonymous HTTP(S) transport. Use the host's global Undici dispatcher and validate every hop. */
import { WebError } from '@deepseek-ai/dsh-web'
import { fetch } from 'undici'
import { mediaType } from './decode.js'

const redirects = new Set([301, 302, 303, 307, 308])
const headers = {
  'user-agent': 'dsh-readable-fetch/1.0 (+https://github.com/CyclicRedundancyCHK/dsh-readable-fetch)',
  accept: 'text/html, application/xhtml+xml, text/*, application/json, application/yaml, application/toml, application/javascript, */*;q=0.1',
}

function validate(url) {
  if (!url || !['http:', 'https:'].includes(url.protocol) || url.href.length > 2048) {
    throw new WebError('Expected an HTTP(S) URL of at most 2048 characters.', 'WEB_INVALID_URL')
  }
  if (url.username || url.password) {
    throw new WebError('URLs containing credentials are not supported.', 'WEB_BLOCKED_URL')
  }
}

function tooLarge() {
  return new WebError('Response exceeds the byte limit. Request a smaller resource.', 'WEB_FETCH_TOO_LARGE')
}

async function read(response, limit) {
  if (Number(response.headers.get('content-length')) > limit) throw tooLarge()
  if (!response.body) return new Uint8Array()
  const chunks = []
  let size = 0
  for await (const chunk of response.body) {
    size += chunk.byteLength
    if (size > limit) throw tooLarge()
    chunks.push(chunk)
  }
  return Buffer.concat(chunks, size)
}

/** Discard all intermediate bodies, including redirects rejected by policy. */
export async function download(url, { maxRedirects, maxResponseBytes }, signal) {
  validate(url)
  for (let hop = 0; ; hop++) {
    const response = await fetch(url, { headers, redirect: 'manual', credentials: 'omit', signal })
    try {
      if (!redirects.has(response.status)) {
        const type = mediaType(response.headers.get('content-type'))
        const bytes = await read(response, maxResponseBytes)
        return { bytes, type, url: url.href, statusCode: response.status }
      }
      const location = response.headers.get('location')
      const target = location ? URL.parse(location, url) : null
      if (hop >= maxRedirects || !target || target.origin !== url.origin) {
        throw new WebError('Refused redirect. Check the destination and request its URL directly.', 'WEB_REDIRECT_BLOCKED')
      }
      target.hash = ''
      validate(target)
      url = target
    } finally {
      if (response.body && !response.bodyUsed) {
        // An aborted or closed stream may already be unusable. Keep the original failure.
        await response.body.cancel().catch(() => undefined)
      }
    }
  }
}
