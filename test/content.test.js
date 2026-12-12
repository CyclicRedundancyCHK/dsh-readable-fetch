import test from 'node:test'
import assert from 'node:assert/strict'
import { WebError } from '@deepseek-ai/dsh-web'
import { decode, mediaType } from '../src/decode.js'
import { renderHtml } from '../src/html.js'
import { page, splitRequest } from '../src/pages.js'
import { createProvider, apply } from '../src/index.js'
import { fixtures } from './fixtures.js'

const base = 'https://example.org/manual/'
for (const { id, type, body, token } of fixtures) {
  test('community reproduction #' + id, () => {
    const media = mediaType(type)
    const source = decode(Buffer.from(body), media)
    const content = media.html ? renderHtml(source, base) : source
    assert.ok(content.includes(token))
    assert.ok(content.isWellFormed())
    if (id === '15360') assert.equal(content.match(/\[link\]/g).length, 700)
    if (id === '15359') assert.equal(content, token)
  })
}

test('text media cover vendor suffixes, legacy source types and existing JSON/XML', () => {
  for (const mime of ['text/plain', 'text/csv', 'text/javascript', 'application/x-yaml', 'application/toml',
    'Application/vnd.api+YAML', 'application/x-javascript', 'application/ecmascript', 'application/x-ecmascript',
    'application/json', 'application/activity+json', 'application/xml', 'application/atom+xml', 'application/x-ndjson']) {
    assert.equal(mediaType(mime).html, false, mime)
  }
  assert.deepEqual(mediaType('APPLICATION/XHTML+XML; CHARSET="UTF-8"'), { html: true, charset: 'UTF-8' })
})

test('reject unknown or binary content without echoing the raw header', () => {
  for (const type of [null, 'not a media type', 'image/png', 'application/octet-stream', 'application/pdf; token=private',
    'application/yaml.zip', 'application/+yaml', 'application/javascript, text/html']) {
    assert.throws(() => mediaType(type), error =>
      error instanceof WebError && error.code === 'WEB_UNSUPPORTED_CONTENT_TYPE' &&
      !error.message.includes('private') && error.message.includes('document reader'))
  }
})

test('HTML follows BOM, HTTP, meta, UTF-8 order and skips commented declarations', () => {
  const html = mediaType('text/html')
  const header = mediaType('text/html; charset=gbk')
  const bytes = Buffer.from('d6d0cec4', 'hex')
  assert.equal(decode(Buffer.concat([Buffer.from('<meta charset=GB18030>'), bytes]), html), '<meta charset=GB18030>中文')
  assert.equal(decode(Buffer.concat([Buffer.from('<meta charset=utf-8>'), bytes]), header), '<meta charset=utf-8>中文')
  assert.equal(decode(Buffer.from('\ufeff中文'), header), '中文')
  assert.equal(decode(Buffer.from('\ufeff中文', 'utf16le'), html), '中文')
  assert.equal(decode(Buffer.from('feff0041', 'hex'), html), 'A')
  const commented = '<!--<meta charset=gbk>-->中文'
  assert.equal(decode(Buffer.from(commented), html), commented)
  const text = '<meta charset=gbk>中文'
  assert.equal(decode(Buffer.from(text), mediaType('text/plain')), text)
})

test('recover repeated UTF-8 labels only for valid UTF-8', () => {
  const media = mediaType('text/plain; charset="utf-8, utf-8"')
  assert.equal(decode(Buffer.from('中文'), media), '中文')
  assert.throws(() => decode(Buffer.from([0xff]), media), { code: 'WEB_UNSUPPORTED_CONTENT_TYPE' })
  assert.throws(() => decode(Buffer.from('x'), mediaType('text/plain; charset=invalid')), { code: 'WEB_UNSUPPORTED_CONTENT_TYPE' })
})

test('script, style, inline hiding and inert subtrees cannot use the visible text budget', () => {
  const source = '<title>Title</title><!--comment-->' +
    '<style>hide</style><script>if(a<b)document.write("hide")</script><template>hide</template>' +
    '<noscript>hide</noscript><svg><title>hide</title></svg><iframe>hide</iframe>' +
    '<aside aria-hidden="TRUE"><div>hide</div></aside><p hidden>hide</p>' +
    '<p style="color:red; Display : none !important">hide</p><p style="visibility:collapse">hide</p>' +
    '<main><h2>Body</h2><p>Keep &amp; read</p></main>'
  assert.equal(renderHtml(source, base), '# Title\n## Body\nKeep & read')
})

test('relative links resolve without evaluating scripts, expanding table spans or exposing URL credentials', () => {
  const text = renderHtml('<a href="../read?a=1&amp;b=2">Go</a> <a href="javascript:alert(1)">label</a>' +
    '<a href="https://name:secret@example.org/">private</a><img alt="Diagram">' +
    '<table><tr><th colspan="999999">x&#124;&#x7c;</th></tr></table>', base)
  assert.ok(text.includes('[Go](https://example.org/read?a=1&b=2)'))
  assert.ok(text.includes('label') && text.includes('Diagram') && text.includes('x\\|\\|'))
  assert.doesNotMatch(text, /secret|javascript:/)
  assert.ok(text.length < 180)
})

test('real depth still stops parsing while ordinary code, entities and whitespace survive', () => {
  assert.throws(() => renderHtml('<div>'.repeat(513) + 'x', base), { code: 'WEB_HTML_TOO_DEEP' })
  assert.throws(() => renderHtml('<span>'.repeat(600), base), { code: 'WEB_HTML_TOO_DEEP' })
  const html = '<pre><code>if (a &lt; b) {\n  return 1\n}</code></pre>'
  assert.ok(renderHtml(html, base).includes('if (a < b) {\n  return 1\n}'))
})

test('a repeated relative link cannot expand the rendered page without bound', () => {
  const source = '<a href="b">a</a>'.repeat(5200)
  assert.throws(() => renderHtml(source, base + 'x'.repeat(2000) + '/'), { code: 'WEB_FETCH_TOO_LARGE' })
})

test('provider registration is additive and the provider validates limits', () => {
  const rows = []
  apply({ web: { registerFetchProvider: row => rows.push(row) } }, { maxRedirects: 0 })
  assert.equal(rows.length, 1)
  assert.equal(rows[0].id, 'readable-http')
  assert.equal(rows[0].available(), true)
  for (const config of [{ pageChars: 1 }, { pageChars: 2.1 }, { maxResponseBytes: 0 }, { timeoutMs: 2 ** 31 },
    { maxRedirects: -1 }, { pageChars: Infinity }]) assert.throws(() => createProvider(config), /integer/)
})

test('page boundaries never split a surrogate pair, including at the stock 100k boundary (#10713)', () => {
  const original = 'x'.repeat(99_999) + '🐋last'
  const first = page(original, base, undefined, 100_000)
  const fragment = first.content.match(/#dsh-read=[\w.]+/)[0]
  const second = page(original, base, splitRequest(base + fragment).cursor, 100_000)
  assert.ok(first.truncated && first.content.isWellFormed())
  assert.equal(first.content.split('\n\n')[0] + second.content, original)
  assert.deepEqual(second, { content: '🐋last', truncated: false })
  assert.deepEqual(page('ab', base, undefined, 2), { content: 'ab', truncated: false })
})

test('cursors reject stale text, changed URL, out-of-range offset and half a character', () => {
  const text = 'a🐋b'
  const first = page(text, base, undefined, 2)
  const { cursor } = splitRequest(base + first.content.match(/#dsh-read=[\w.]+/)[0])
  const stale = { code: 'WEB_PAGE_CHANGED' }
  assert.throws(() => page(text + '!', base, cursor, 2), stale)
  assert.throws(() => page(text, base + 'other', cursor, 2), stale)
  for (const offset of [2, 4, 999]) assert.throws(() => page(text, base, { ...cursor, offset }, 2), stale)
  assert.throws(() => splitRequest(base + '#dsh-read=0.foo'), stale)
  assert.equal(splitRequest(base + '#overview').cursor, undefined)
})
