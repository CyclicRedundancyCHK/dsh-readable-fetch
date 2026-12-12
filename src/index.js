/** Optional DSH provider. The host owns provider selection, tool output and session history. */
import z from '@deepseek-ai/schemastery'
import { WebError } from '@deepseek-ai/dsh-web'
import { download } from './http.js'
import { decode } from './decode.js'
import { renderHtml } from './html.js'
import { page, splitRequest } from './pages.js'

export const name = 'readable-fetch'
export const inject = ['web']

const defaults = { maxResponseBytes: 5_000_000, pageChars: 100_000, timeoutMs: 30_000, maxRedirects: 5 }
export const Config = z.object({
  maxResponseBytes: z.number().default(defaults.maxResponseBytes),
  pageChars: z.number().default(defaults.pageChars),
  timeoutMs: z.number().default(defaults.timeoutMs),
  maxRedirects: z.number().default(defaults.maxRedirects),
})

function check(config, key, min, max) {
  const n = config[key]
  if (!Number.isSafeInteger(n) || n < min || n > max) {
    throw new Error(name + ': ' + key + ' must be an integer in [' + min + ', ' + max + ']')
  }
}

const known = new Set(['ENOTFOUND', 'EAI_AGAIN', 'ECONNRESET', 'ETIMEDOUT', 'ECONNREFUSED',
  'ENETUNREACH', 'EHOSTUNREACH', 'UND_ERR_SOCKET', 'UND_ERR_CONNECT_TIMEOUT', 'CERT_HAS_EXPIRED'])

/** Create a provider without changing the web service's default or the search provider. */
export function createProvider(options = {}) {
  const config = { ...defaults, ...options }
  check(config, 'pageChars', 2, 100_000)
  check(config, 'maxResponseBytes', 1, 20_000_000)
  check(config, 'timeoutMs', 1, 2_147_483_647)
  check(config, 'maxRedirects', 0, 20)

  return {
    id: 'readable-http',
    title: 'Readable fetch',
    description: {
      en: 'Anonymous HTTP(S), including local addresses. Reads HTML, YAML and code without running scripts.',
      zh: '匿名访问 HTTP(S)，包括本机和内网。提取网页正文、YAML 和源码，不执行脚本。',
    },
    available: () => true,
    async fetch({ url: raw }, caller) {
      const start = performance.now()
      const timeout = AbortSignal.timeout(config.timeoutMs)
      const signal = caller ? AbortSignal.any([caller, timeout]) : timeout
      try {
        signal.throwIfAborted()
        const { url, cursor } = splitRequest(raw)
        const result = await download(url, config, signal)
        signal.throwIfAborted()
        const source = decode(result.bytes, result.type)
        const text = result.type.html ? renderHtml(source, result.url) : source.toWellFormed()
        const { content, truncated } = page(text, result.url, cursor, config.pageChars)
        // A timer cannot interrupt synchronous decoding or rendering.
        if (performance.now() - start >= config.timeoutMs) {
          throw new WebError('Web fetch timed out.', 'WEB_FETCH_TIMEOUT')
        }
        return { url: result.url, statusCode: result.statusCode, body: { kind: 'text', content }, truncated }
      } catch (error) {
        if (signal.aborted) {
          if (timeout.aborted && signal.reason === timeout.reason) {
            throw new WebError('Web fetch timed out.', 'WEB_FETCH_TIMEOUT')
          }
          throw new WebError('Web fetch cancelled.', 'WEB_ABORTED')
        }
        if (error instanceof WebError) throw error
        const code = error?.cause?.code ?? error?.code
        const detail = known.has(code) ? ' (' + code + ')' : ''
        throw new WebError('Could not retrieve the page' + detail + '.', 'WEB_PROVIDER_ERROR')
      }
    },
  }
}

/** DSH ties the registration to the current Cordis fiber and disposes it on unload. */
export function apply(ctx, config) {
  ctx.web.registerFetchProvider(createProvider(config))
}
