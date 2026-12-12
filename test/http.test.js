import test, { before, after } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { gzipSync } from 'node:zlib'
import { createProvider } from '../src/index.js'

let base
const seen = []
const original = 'a🐋0123456🐋last'
const server = createServer((req, res) => {
  seen.push({ path: req.url, headers: req.headers })
  const redirect = where => res.writeHead(302, where ? { location: where } : {}).end('moved')
  const text = (body, status = 200, type = 'text/plain') =>
    res.writeHead(status, { 'content-type': type }).end(body)
  switch (req.url) {
    case '/go': return redirect('/doc#dsh-read=bad')
    case '/loop': return redirect('/loop')
    case '/external': return redirect('https://example.invalid/other')
    case '/auth': return redirect(base.replace('http://', 'http://user:secret@') + '/doc')
    case '/empty': return redirect()
    case '/big': return res.writeHead(200, { 'content-type': 'text/plain', 'content-length': '8000' }).flushHeaders()
    case '/gzip': return res.writeHead(200, { 'content-type': 'text/plain', 'content-encoding': 'gzip' })
      .end(gzipSync('a'.repeat(10_000)))
    case '/binary.yml': return text('bad', 200, 'application/pdf; private=redacted')
    case '/missing': return text('missing', 404)
    case '/stall': return
    case '/stream': res.writeHead(200, { 'content-type': 'text/plain' }); return res.write('start')
    case '/cut': return res.destroy()
    case '/long?rev=2': return text(original)
    case '/doc': return text('title: 阅读', 200, 'application/yaml')
    case '/chunk':
      res.writeHead(200, { 'content-type': 'text/plain' })
      res.write('a')
      return res.end('bc')
    default: return text('bad', 500)
  }
})

before(async () => {
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  base = 'http://127.0.0.1:' + server.address().port
})
after(() => {
  server.close()
  server.closeAllConnections()
})

const fetchPath = (path, options, signal) => createProvider(options).fetch({ url: base + path }, signal)

test('follow a relative same-origin redirect and omit credentials and fragments', async () => {
  const value = await fetchPath('/go#local')
  assert.deepEqual(value, {
    url: base + '/doc', statusCode: 200,
    body: { kind: 'text', content: 'title: 阅读' }, truncated: false,
  })
  assert.deepEqual(seen.slice(-2).map(x => x.path), ['/go', '/doc'])
  const { headers } = seen.at(-1)
  assert.equal(headers.authorization, undefined)
  assert.equal(headers.cookie, undefined)
  assert.match(headers.accept, /application\/yaml/)
})

test('refuse credentialed or invalid requests without dispatching', async () => {
  const count = seen.length
  const p = createProvider()
  for (const url of ['file:///tmp/config', 'not a URL', base + '/'.repeat(2048), base + '#'.repeat(2200)]) {
    await assert.rejects(p.fetch({ url }), { code: 'WEB_INVALID_URL' })
  }
  await assert.rejects(p.fetch({ url: 'https://user:secret@example.org' }), { code: 'WEB_BLOCKED_URL' })
  assert.equal(seen.length, count)
})

test('redirect budget includes every hop, validates credentials and rejects a change in origin', async () => {
  for (const path of ['/loop', '/empty', '/external']) {
    await assert.rejects(fetchPath(path, { maxRedirects: 1 }), { code: 'WEB_REDIRECT_BLOCKED' })
  }
  await assert.rejects(fetchPath('/go', { maxRedirects: 0 }), { code: 'WEB_REDIRECT_BLOCKED' })
  await assert.rejects(fetchPath('/auth'), { code: 'WEB_BLOCKED_URL' })
})

test('return non-2xx status and text, refuse mislabeled binary downloads', async () => {
  const value = await fetchPath('/missing')
  assert.equal(value.statusCode, 404)
  assert.equal(value.body.content, 'missing')
  await assert.rejects(fetchPath('/binary.yml'), e =>
    e.code === 'WEB_UNSUPPORTED_CONTENT_TYPE' && !e.message.includes('redacted'))
})

test('byte budget covers declared size, chunking and decoded gzip, allowing an exact fit', async () => {
  for (const [path, maxResponseBytes] of [['/big', 200], ['/chunk', 2], ['/gzip', 200]]) {
    await assert.rejects(fetchPath(path, { maxResponseBytes }), { code: 'WEB_FETCH_TOO_LARGE' })
  }
  const result = await fetchPath('/chunk', { maxResponseBytes: 3 })
  assert.equal(result.body.content, 'abc')
  assert.equal(result.truncated, false)
})

test('a timeout covers headers and body, distinct from cancellation or network failure', async () => {
  for (const path of ['/stall', '/stream']) {
    await assert.rejects(fetchPath(path, { timeoutMs: 100 }), { code: 'WEB_FETCH_TIMEOUT' })
  }
  await assert.rejects(fetchPath('/stall', {}, AbortSignal.abort()), { code: 'WEB_ABORTED' })
  await assert.rejects(fetchPath('/stream', {}, AbortSignal.timeout(100)), { code: 'WEB_ABORTED' })
  await assert.rejects(fetchPath('/cut'), { code: 'WEB_PROVIDER_ERROR' })
})

test('re-fetching with each continuation reconstructs long text exactly (#7376)', async () => {
  const path = '/long?rev=2'
  let fragment = ''
  let recovered = ''
  for (let i = 0; i < 12; i++) {
    const result = await fetchPath(path + fragment, { pageChars: 3 })
    assert.equal(result.url, base + path)
    assert.equal(seen.at(-1).path, path)
    assert.equal(result.body.content.isWellFormed(), true)
    const [data, notice] = result.body.content.split('\n\n')
    recovered += data
    if (!result.truncated) break
    fragment = notice.match(/#dsh-read=[\w.]+/)[0]
  }
  assert.equal(recovered, original)
})
