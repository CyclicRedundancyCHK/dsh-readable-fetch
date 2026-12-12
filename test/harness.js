/**
 * Exercise the released CLI twice. Requests hit a loopback model fixture and a loopback
 * site. The real tool executor, HTTP transport, output formatter and next request run in DSH.
 */
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { fixtures } from './fixtures.js'

const cli = resolve(process.argv[2] ?? 'node_modules/@deepseek-ai/dsh/lib/bin.js')
const spec = process.argv[3] ?? process.cwd()
const root = await mkdtemp(join(tmpdir(), 'dsh-readable-'))
const cwd = join(root, 'workspace')
await mkdir(cwd)
const patch = join(root, 'select.yml')
const results = []
const long = { id: '7376', type: 'text/plain', body: 'x'.repeat(99_999) + '🐋tail-192', token: '#dsh-read=' }
let cases
let fragment
let next = 0
let failure

const server = createServer(async (req, res) => {
  try {
    if (req.method === 'GET') {
      const item = [...fixtures, long].find(f => req.url === '/' + f.id)
      if (!item) return res.writeHead(404).end()
      return res.writeHead(200, { 'content-type': item.type }).end(item.body)
    }
    assert.equal(req.url, '/v1/messages')
    const chunks = []
    for await (const chunk of req) chunks.push(chunk)
    const body = JSON.parse(Buffer.concat(chunks))
    assert.ok(body.tools.some(t => t.name === 'web_fetch'), 'web_fetch must be advertised')
    if (next) {
      const item = cases[next - 1]
      const result = body.messages.flatMap(m => m.content)
        .find(b => b.type === 'tool_result' && b.tool_use_id === 'read_' + item.id)
      assert.ok(result, 'missing tool result for #' + item.id)
      const text = typeof result.content === 'string' ? result.content : result.content.map(b => b.text).join('')
      const found = !result.is_error && text.includes(item.token)
      if (item === long) {
        fragment = text.match(/#dsh-read=\d+\.[0-9a-f]{24}/)?.[0]
        if (fragment) assert.ok(text.isWellFormed())
      }
      results.push({ id: item.id, found, notice: text.includes('untrusted'), sample: text.slice(0, 270),
        wellFormed: text.isWellFormed(), truncated: text.includes('Content truncated') })
    }
    const item = cases[next++]
    const block = item
      ? { type: 'tool_use', name: 'web_fetch', id: 'read_' + item.id, input: {} }
      : { type: 'text', text: '' }
    const delta = item
      ? { type: 'input_json_delta', partial_json: JSON.stringify({
        url: item.id === '10713' ? site + '/7376' + fragment : site + '/' + item.id,
      }) }
      : { type: 'text_delta', text: 'finished' }
    const stream = [
      { type: 'message_start', message: { id: 'm' + next, role: 'assistant', type: 'message', model: body.model,
        content: [], usage: { input_tokens: 8, output_tokens: 0 } } },
      { type: 'content_block_start', index: 0, content_block: block },
      { type: 'content_block_delta', index: 0, delta },
      { type: 'content_block_stop', index: 0 },
      { type: 'message_delta', delta: { stop_reason: item ? 'tool_use' : 'end_turn' }, usage: { output_tokens: 8 } },
      { type: 'message_stop' },
    ]
    res.writeHead(200, { 'content-type': 'text/event-stream' })
    for (const event of stream) res.write('event: ' + event.type + '\ndata: ' + JSON.stringify(event) + '\n\n')
    res.end()
  } catch (error) {
    failure ??= error
    res.writeHead(400).end()
  }
})
server.listen(0, '127.0.0.1')
await once(server, 'listening')
const site = 'http://127.0.0.1:' + server.address().port

async function dsh(...args) {
  const child = spawn(process.execPath, [cli, ...args], {
    cwd, windowsHide: true, timeout: 120_000, stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, DSH_HOME: join(root, 'home'), DSH_TELEMETRY_DISABLED: '1',
      DEEPSEEK_BASE_URL: site, DEEPSEEK_API_KEY: 'local-test-only' },
  })
  let out = ''
  let err = ''
  child.stderr.on('data', b => { err += b })
  child.stdout.on('data', b => { out += b })
  const [code] = await once(child, 'close')
  if (failure) throw failure
  assert.equal(code, 0, err.slice(-1800) + out.slice(-600))
  return out
}

async function run(usePlugin) {
  next = 0
  cases = [...fixtures, long]
  if (usePlugin) cases.push({ id: '10713', token: '🐋tail-192' })
  results.length = 0
  await writeFile(patch, '- id: session-title-llm\n  disabled: true\n' +
    (usePlugin ? '- id: web\n  config:\n    fetchProvider: readable-http\n' : ''))
  const output = await dsh('--patch', patch, '--profile', 'headless', '--permission-mode', 'read-only',
    '--json', 'Read the fixture pages using web_fetch.')
  assert.match(output, /finished/)
  assert.equal(results.length, cases.length)
  for (const row of results) {
    console.log(usePlugin ? 'readable-http' : 'http', '#' + row.id, row.found ? 'found' : 'missing')
    if (usePlugin) assert.ok(row.found && row.notice && row.wellFormed, '#' + row.id + ' ' + row.sample)
    else {
      if (process.env.SHOW_BASELINE) console.log(row.sample)
      const baseline = {
        15406: 'unsupported content type', 14764: 'unsupported content type',
        15359: 'truncated', 15360: 'unable to convert safely', 11172: 'unable to convert safely',
        12155: '�', 9630: 'one\\|two', 7376: 'xxxx',
      }
      assert.ok(!row.found && row.sample.includes(baseline[row.id]), 'Recheck baseline #' + row.id + ' ' + row.sample)
      if (row.id === '7376') assert.ok(row.truncated, 'Expected a cut response at the old page limit')
    }
  }
}

try {
  console.log('DSH', (await dsh('--version')).trim())
  await run(false)
  await dsh('plugin', '--profile', 'headless', 'add', spec)
  const dump = await dsh('--profile', 'headless', '--dump-config')
  assert.match(dump, /name: ['"]?dsh-readable-fetch/)
  assert.match(dump, /fetchProvider: http\b/)
  await run(true)
  await dsh('plugin', '--profile', 'headless', 'remove', 'dsh-readable-fetch')
  assert.doesNotMatch(await dsh('--profile', 'headless', '--dump-config'), /dsh-readable-fetch/)
  console.log('Install, selection, model-visible results and removal verified.')
} finally {
  server.close()
  server.closeAllConnections()
  await rm(root, { recursive: true, force: true, maxRetries: 4 })
}
