/** Read visible HTML as compact Markdown in one pass. Never build or recurse through a DOM. */
import { Parser } from 'htmlparser2'
import { WebError } from '@deepseek-ai/dsh-web'

const omit = new Set([
  'script', 'style', 'template', 'noscript', 'svg', 'iframe', 'object',
  'embed', 'canvas', 'audio', 'video', 'textarea', 'select', 'button',
])
const blocks = new Set([
  'div', 'section', 'article', 'main', 'aside', 'footer', 'header', 'nav', 'p', 'title',
  'blockquote', 'dl', 'dt', 'dd', 'figure', 'figcaption', 'ul', 'ol', 'li', 'pre',
  'br', 'hr', 'table', 'tr', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
])

function hidden(name, attrs) {
  if (omit.has(name) || Object.hasOwn(attrs, 'hidden') || attrs['aria-hidden']?.toLowerCase() === 'true') return true
  return /(?:^|;)\s*(?:display\s*:\s*none|visibility\s*:\s*(?:hidden|collapse))\s*(?:!important\s*)?(?:;|$)/i
    .test(attrs.style ?? '')
}

function link(href, base) {
  if (!href || href.length > 2048) return ''
  const target = URL.parse(href, base)
  if (!target || !['http:', 'https:'].includes(target.protocol) || target.username || target.password) return ''
  return target.href.replaceAll('(', '%28').replaceAll(')', '%29').replaceAll('|', '%7C')
}

const tick = String.fromCharCode(96)

/** Limit both element depth and output expansion, including repeated relative links. */
export function renderHtml(html, base) {
  const stack = []
  let output = ''
  let pending = ''
  let pre = false
  let cell = false
  let cells = 0
  let header = false

  function write(value) {
    if (!value) return
    output += (output ? pending : '') + value
    pending = ''
    if (output.length > 10_000_000) {
      throw new WebError('Rendered HTML exceeds the text limit.', 'WEB_FETCH_TOO_LARGE')
    }
  }
  function words(data) {
    if (!data) return
    const value = cell ? data.replaceAll('|', '\\|') : data
    if (pre) return write(value)
    if (/^\s/u.test(value) && !pending) pending = ' '
    write(value.trim().replace(/\s+/gu, ' '))
    if (/\s$/u.test(value) && !pending) pending = ' '
  }
  function line() {
    if (!pre) pending = cell ? ' ' : '\n'
  }

  const parser = new Parser({
    onopentag(name, attrs) {
      if (stack.length >= 512) {
        throw new WebError('HTML nesting exceeds 512 elements.', 'WEB_HTML_TOO_DEEP')
      }
      const parent = stack.at(-1)
      const skip = parent?.skip || hidden(name, attrs)
      const frame = { skip, pre, cell, suffix: '' }
      stack.push(frame)
      if (skip) return

      if (blocks.has(name)) line()
      if (name === 'title') write('# ')
      if (/^h[1-6]$/.test(name)) write('#'.repeat(Number(name[1])) + ' ')
      if (name === 'li') write('- ')
      if (name === 'img') words(attrs.alt)
      if (name === 'pre' && !pre) {
        write(tick.repeat(3) + '\n')
        pre = true
        frame.suffix = '\n' + tick.repeat(3)
      }
      if (name === 'code' && !pre) {
        write(tick)
        frame.suffix = tick
      }
      if (name === 'a' && !pre) {
        const url = link(attrs.href, base)
        if (url) {
          write('[')
          frame.suffix = '](' + url + ')'
        }
      }
      if (name === 'tr' && !cell) {
        cells = 0
        header = true
        write('|')
      }
      if ((name === 'td' || name === 'th') && !cell) {
        cell = true
        cells++
        header &&= name === 'th'
        pending = ' '
        frame.suffix = ' |'
      }
    },
    ontext(data) {
      if (!stack.at(-1)?.skip) words(data)
    },
    onclosetag(name) {
      const frame = stack.pop()
      if (!frame || frame.skip) return
      if (frame.suffix) {
        pending = ''
        write(frame.suffix)
      }
      pre = frame.pre
      cell = frame.cell
      if (name === 'tr' && !cell && header && cells) write('\n|' + ' --- |'.repeat(cells))
      if (blocks.has(name)) line()
    },
  })
  parser.end(html)
  return output.trim().toWellFormed()
}
