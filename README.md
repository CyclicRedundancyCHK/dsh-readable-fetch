# DSH Readable Fetch

[中文指南](README.zh-CN.md) · [Test cases and results](VALIDATION.md) · [Releases](https://github.com/CyclicRedundancyCHK/dsh-readable-fetch/releases)

An independent community plugin for [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness). Choose **Readable fetch** to use the existing `web_fetch` tool for YAML, source files, long documents and pages with large inline scripts. The bundle adds one provider named `readable-http`. Installing it leaves the current fetch and search settings alone.

| On the same input | Built-in `http` | `readable-http` |
| --- | --- | --- |
| DeepSeek's Windows update feed | Rejects `application/yaml` | Reads the version field |
| 210,000 characters of inline script before an article | Truncates before the article | Returns `article-633` |
| GB18030 declared only in HTML | `����` | `中文` |
| A table showing a logical OR | Loses one pipe | Keeps both pipes |
| A whale emoji at the 100,000-character cut | No continuation | Next page starts with 🐋 |

Tested with DSH **0.2.2-rc.5** and **0.3.0-rc.1**. This is an optional alternative provider. The upstream packages and existing sessions stay untouched.

## Install

### Desktop or Web

1. Enable **Custom plugin index** in experimental plugins. Under **Plugins → Discover**, add the [single-plugin index](https://raw.githubusercontent.com/CyclicRedundancyCHK/dsh-readable-fetch/main/index.json). Review its Git commit and install. You can also install the Git source directly if your client supports it.
2. Open **Settings → Web search and fetch → Web fetch provider**. Select **Readable fetch** and save. Leave the search provider as it is.
3. Ask DSH to use `web_fetch` on [the public YAML feed](https://download.deepseek.com/dsh-desk/feeds/win-x64/stable.yml) and report its `version` field. The value changes with releases.

### CLI

The CLI needs a compatible Node.js and pnpm on PATH. Start with an existing profile where `web_fetch` is available. For the shipped `headless` profile, the first command initializes it if needed and displays the configuration.

```sh
dsh --profile headless --dump-config
dsh plugin --profile headless add "git+https://github.com/CyclicRedundancyCHK/dsh-readable-fetch.git#v1.0.0"
```

Alternatively, download the [release archive](https://github.com/CyclicRedundancyCHK/dsh-readable-fetch/releases/download/v1.0.0/dsh-readable-fetch-1.0.0.tgz) and run `dsh plugin --profile headless add ./dsh-readable-fetch-1.0.0.tgz`. The package ships plain JavaScript and has no install or build script. Dependency installation still needs a registry or a populated cache.

Save [examples/select.yml](examples/select.yml) locally as `select.yml`. On a customized profile, preserve any `searchProvider` in that same `web.config` mapping because DSH replaces a row's configuration as a unit.

```yaml
- id: web
  config:
    fetchProvider: readable-http
```

Use the overlay for a single invocation. This example runs a model task using your usual DSH credentials and may incur model fees. The provider itself uses no API key.

```sh
dsh --profile headless --patch ./select.yml "Use web_fetch to read https://download.deepseek.com/dsh-desk/feeds/win-x64/stable.yml and report only the version."
```

For a persistent selection, merge that row into the profile's `cordis.patch.yml`. Keep the rest of the file and any custom search settings.

## Read beyond the first page

The provider adds a footer when text continues. Copy the complete `#dsh-read=…` fragment from the footer, replace the original URL fragment with it and pass the resulting URL to `web_fetch`. DSH may also append its own generic truncation notice.

Each continuation requests the resource again. The local fragment never reaches the HTTP server. A digest checks the final URL and the rendered text. If either changed, restart at page one. No page cache is written by the provider. DSH can still record tool calls and their contents.

## Limits and behavior

- HTML is reduced to compact Markdown before paging. The parser skips scripts, styles, comments, templates and common hidden elements. It preserves headings, links, simple lists, code and tables. It does not run JavaScript, apply external CSS or reproduce complex layouts. HTML nesting beyond 512 levels and output above 10 million UTF-16 units are rejected.
- Byte order marks take precedence over HTTP charset, then HTML metadata within the first 1,024 bytes, then UTF-8. HTML metadata is only consulted for HTML. The declared media type controls decoding. There is no filename guessing, PDF decoding or binary fallback.
- Anonymous HTTP(S) GET uses the host's global Undici dispatcher. Like direct fetch it can reach local and intranet addresses. Select it only where that access is appropriate. URL credentials and cross-origin redirects are refused. Page contents and links remain untrusted.
- The byte limit applies to both declared and streamed sizes after decompression. Oversize responses fail instead of offering an incomplete continuation. The deadline covers network reads and is checked after synchronous conversion. DSH may impose a shorter tool timeout or a separate output cap.

Optional settings belong to the `readable-fetch` row in the profile overlay.

```yaml
- id: readable-fetch
  config:
    maxResponseBytes: 5000000
    pageChars: 100000
    timeoutMs: 30000
    maxRedirects: 5
```

`pageChars` counts UTF-16 units, excluding the continuation notice. It accepts 2 to 100,000. Keep it below any custom tool output limit with room for the URL and notices. The byte limit accepts 1 to 20,000,000, the timeout 1 to 2,147,483,647 ms, and redirects 0 to 20.

## Remove

Switch back to **Direct fetch** or restore your prior provider. Remove the selection overlay and any `readable-fetch` settings. Then uninstall in Plugins or run `dsh plugin --profile headless remove dsh-readable-fetch`.

## Development

Run `npm ci --ignore-scripts` and `npm test`. The tests use generated documents and loopback servers. [Validation](VALIDATION.md) covers the two released CLIs and a separate real-model check.

MIT licensed. Independent community work following the [DSH contribution guide](https://github.com/deepseek-ai/deepseek-harness/blob/master/CONTRIBUTING.md).
