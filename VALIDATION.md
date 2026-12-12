# Reproducing the community reports

[English guide](README.md) · [中文使用说明](README.zh-CN.md)

Tested on Windows x64 with Node.js 24.24.0 and pnpm 11.25.0. The comparisons use **released DSH packages**, not a modified checkout. The dates and results below describe the tested versions only.

## What changed

| Community report | Stock `http` on the test case | `readable-http` on the same input |
| --- | --- | --- |
| [#15406](https://github.com/deepseek-ai/deepseek-harness/discussions/15406) · YAML | Unsupported content type | `reading: yml-832` |
| [#14764](https://github.com/deepseek-ai/deepseek-harness/discussions/14764) · JavaScript | Unsupported content type | Returns source containing `source-759` as inert text |
| [#14432](https://github.com/deepseek-ai/deepseek-harness/discussions/14432) · Error feedback | Repeats the raw Content-Type header | Suggests a document reader or text alternative without copying private header parameters |
| [#15359](https://github.com/deepseek-ai/deepseek-harness/discussions/15359) · Inline script | Truncates before the article | Returns `article-633` after a 210,000-character script |
| [#15360](https://github.com/deepseek-ai/deepseek-harness/discussions/15360) · Unclosed inline tags | Omits the page | Returns all 700 links and `tail-125` |
| [#11172](https://github.com/deepseek-ai/deepseek-harness/discussions/11172) · Dotted capital İ | Omits a shallow document | Keeps `tail-908` after 600 sibling spans |
| [#12155](https://github.com/deepseek-ai/deepseek-harness/discussions/12155) · GB18030 | Four replacement characters | `中文` from the original bytes |
| [#9630](https://github.com/deepseek-ai/deepseek-harness/discussions/9630) · Table code | One escaped pipe | Two escaped pipes, preserving the logical OR |
| [#7376](https://github.com/deepseek-ai/deepseek-harness/discussions/7376) · Missing tail | Truncation notice without a continuation | A second request reaches the end of the same document |
| [#10713](https://github.com/deepseek-ai/deepseek-harness/discussions/10713) · Split surrogate | Default cut lands inside an emoji | First page ends before it and page two starts with `🐋tail-192` |

The last two cases share one long fixture. The binary error case is covered by HTTP tests. The remaining cases run through the real CLI. The provider protects its own page cuts. A separate downstream output limit can still truncate text. The plugin does not change host formatters or recover sessions that already contain malformed results.

## Run it

```sh
npm ci --ignore-scripts
npm test
```

The tests exercise the parser, encodings, media classification, byte limits, cancellation, redirects, timeouts and pagination on local fixtures. To compare released CLIs with the packed plugin, run the following from a clone. Use a different empty runtime directory per version.

```sh
npm pack
npm install --prefix ../dsh-check --ignore-scripts --no-audit @deepseek-ai/dsh@0.2.2-rc.5
node test/harness.js ../dsh-check/node_modules/@deepseek-ai/dsh/lib/bin.js "$PWD/dsh-readable-fetch-1.0.0.tgz"
```

Repeat with `0.3.0-rc.1` and a fresh runtime directory. Put pnpm on PATH before running the CLI. The [workflow](https://github.com/CyclicRedundancyCHK/dsh-readable-fetch/actions/workflows/test.yml) includes both versions.

The integration test creates a temporary profile, runs the built-in provider first, installs the bundle, checks that the default provider is still `http`, then selects `readable-http` with an overlay. A loopback server supplies synthetic HTTP documents and scripted Messages API events. It checks the actual tool results sent in the next model request, including DSH's untrusted-content warning. It then removes the bundle and checks the resulting configuration. No live API key is needed.

## Separate live observations

- On 2026-12-12, the built-in `0.2.2-rc.5` provider returned `WEB_UNSUPPORTED_CONTENT_TYPE` for [the Windows YAML feed](https://download.deepseek.com/dsh-desk/feeds/win-x64/stable.yml) and [this JavaScript source file](https://cdn.jsdelivr.net/npm/left-pad@1.3.0/index.js). The plugin returned HTTP 200 with the version field and module export respectively. These external responses may change.
- A separate run on `0.2.2-rc.5` used `deepseek-flash` through a local test relay. It sent a synthetic task, only the `web_fetch` tool definition and the matching tool exchange to the official Messages endpoint. Two successful requests, one real DSH tool call, and an exact match on a random value in a local YAML document. This is a single functional check. The CI tests do not call a paid endpoint.

## 中文摘要

对照测试在同一套官方 CLI 中先运行内置提供方，再安装插件，以覆盖配置选中它，最后验证卸载。模拟服务器只负责生成网页和下发工具调用，实际抓取、格式化及下一轮请求都由 DSH 执行。长文续读与表情边界共用一个样本，二进制报错另有 HTTP 测试。真实模型单独测试了一个随机 YAML 字段，两次请求、一轮工具调用，结果与随机值逐字相符。报告中的讨论链接用于说明问题来源，未代表原帖作者或上游维护者宣布结案。
