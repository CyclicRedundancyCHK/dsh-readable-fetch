/** Accept only explicit text media types. A file extension never overrides the response. */
import { MIMEType } from 'node:util'
import sniffEncoding from 'html-encoding-sniffer'
import { WebError } from '@deepseek-ai/dsh-web'

const applications = new Set([
  'json', 'xml', 'yaml', 'x-yaml', 'toml', 'javascript', 'x-javascript',
  'ecmascript', 'x-ecmascript', 'x-ndjson', 'jsonlines',
])

function unsupported() {
  return new WebError(
    'Expected a text response. For PDF, images or downloads, use a document reader or request a text/HTML version.',
    'WEB_UNSUPPORTED_CONTENT_TYPE',
  )
}

/** Validate the header before reading the body. Avoid echoing server-controlled parameters. */
export function mediaType(header) {
  let mime
  try {
    mime = new MIMEType(header ?? '')
  } catch {
    throw unsupported()
  }
  const html = mime.essence === 'text/html' || mime.essence === 'application/xhtml+xml'
  if (!html && mime.type !== 'text' &&
      !(mime.type === 'application' && applications.has(mime.subtype)) &&
      !/^.+\+(?:json|xml|yaml)$/.test(mime.subtype)) throw unsupported()
  return { html, charset: mime.params.get('charset')?.trim() }
}

/** BOM takes precedence. Only HTML may supply a character set through its markup. */
export function decode(bytes, { html, charset }) {
  let label
  if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) label = 'utf-8'
  else if (bytes[0] === 0xff && bytes[1] === 0xfe) label = 'utf-16le'
  else if (bytes[0] === 0xfe && bytes[1] === 0xff) label = 'utf-16be'
  else if (charset) label = charset
  else label = html ? sniffEncoding(bytes, { defaultEncoding: 'UTF-8' }) : 'utf-8'

  try {
    return new TextDecoder(label).decode(bytes)
  } catch {
    // Some servers repeat the UTF-8 label in a single invalid charset field.
    if (label.split(/[,\s]+/).some(token => /^utf-?8$/i.test(token))) {
      try {
        return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
      } catch {
        throw new WebError('Invalid UTF-8 with conflicting charset labels.', 'WEB_UNSUPPORTED_CONTENT_TYPE')
      }
    }
    throw new WebError('Unsupported character encoding. Request a UTF-8 version.', 'WEB_UNSUPPORTED_CONTENT_TYPE')
  }
}
