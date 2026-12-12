# DSH Readable Fetch · 网页正文与源码抓取

[English](README.md) · [讨论与复现记录](VALIDATION.md) · [安装包](https://github.com/CyclicRedundancyCHK/dsh-readable-fetch/releases)

这是为 [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) 开发的独立社区插件。它为已有的 `web_fetch` 增加一个可选提供方 `readable-http`，用来读取 YAML、脚本源码、长文和含大量内嵌脚本的网页。安装后仍保留原来的网页搜索和获取设置。

| 同一份输入 | 内置 `http` | 选择 Readable fetch 后 |
| --- | --- | --- |
| DeepSeek Windows 更新清单 | 拒绝 `application/yaml` | 能读到版本号 |
| 正文前有 21 万字符脚本 | 只读到页头就被截断 | 能读到正文 `article-633` |
| 仅在 HTML 中声明 GB18030 | `����` | `中文` |
| 表格里的逻辑或表达式 | 两个竖线变成一个 | 两个竖线都保留 |
| 鲸鱼表情恰好卡在第 10 万个 UTF-16 码元 | 无法续读 | 下一页从完整的 🐋 开始 |

已在 DSH **0.2.2-rc.5** 和 **0.3.0-rc.1** 上测试。插件不修改官方安装目录，也不会修复历史会话里已经截断的内容。

## 桌面端或 Web 端

1. 在「插件」的实验性插件里启用「自定义插件索引」。打开「发现」→「添加索引源」，粘贴下方地址。索引只列出本项目，安装前可以核对仓库和提交。
2. 安装后打开「设置」→「网页搜索与获取」→「网页获取提供方」，选中 **Readable fetch** 并保存。网页搜索提供方保留原值。
3. 让 DSH 使用 `web_fetch` 读取 [DeepSeek 的公开更新清单](https://download.deepseek.com/dsh-desk/feeds/win-x64/stable.yml)，只返回 `version` 字段。版本号会随官方发布变化。

```text
https://raw.githubusercontent.com/CyclicRedundancyCHK/dsh-readable-fetch/main/index.json
```

## 命令行安装

需要与当前 DSH 匹配的 Node.js，以及可用的 pnpm。以下以自带的 `headless` 配置为例。第一条命令会在配置尚不存在时初始化它，并显示配置内容。

```sh
dsh --profile headless --dump-config
dsh plugin --profile headless add "git+https://github.com/CyclicRedundancyCHK/dsh-readable-fetch.git#v1.0.0"
```

也可以下载 [发布包](https://github.com/CyclicRedundancyCHK/dsh-readable-fetch/releases/download/v1.0.0/dsh-readable-fetch-1.0.0.tgz)，在下载目录执行 `dsh plugin --profile headless add ./dsh-readable-fetch-1.0.0.tgz`。插件使用可直接运行的 JavaScript，无安装脚本，无需授权编译。安装依赖仍需可访问的软件源或已有缓存。

把下面的内容保存为 [select.yml](examples/select.yml)。如果已配置 `searchProvider`，请把它的原值也写在同一个 `config` 中。DSH 会整体替换这一行的配置。

```yaml
- id: web
  config:
    fetchProvider: readable-http
```

只对本次调用生效的示例命令如下。模型任务会使用你在 DSH 中配置的凭证，可能产生模型费用。插件本身无需 API Key。

```sh
dsh --profile headless --patch ./select.yml "请使用 web_fetch 读取 https://download.deepseek.com/dsh-desk/feeds/win-x64/stable.yml ，只返回 version 字段。"
```

如需长期使用，可以把相同的设置合并到对应配置的 `cordis.patch.yml` 中，保留文件内已有的其他条目。

## 继续读长文

如果正文超过单页上限，插件会在末尾给出 `#dsh-read=…`。复制完整标记，替换原网址中从 `#` 开始的部分，再把新网址交给 `web_fetch`。DSH 可能还会附加一条通用截断提示。

每次续读都会重新请求网页。标记只在本地处理，网站收不到它。插件通过摘要核对最终网址和渲染后的全文，如果中途发生变化，则提示重新读取首页。插件不把页面缓存写入磁盘，DSH 本身仍可能在会话中记录工具调用和内容。

## 范围与限制

- HTML 先提取正文再分页。跳过脚本、样式、注释、模板及常见隐藏元素，保留标题、链接、简单列表、代码和表格。不会执行脚本或加载外部 CSS，复杂排版可能简化。嵌套超过 512 层或渲染结果超过 1,000 万个 UTF-16 码元会被拒绝。
- 解码顺序为 BOM、HTTP 声明、HTML 前 1,024 字节内的编码声明、UTF-8。非 HTML 不读取页面内的声明。按实际响应类型判断，不靠扩展名猜测，也不解析 PDF 或任意二进制。
- 通过宿主的全局 Undici 调度器发起匿名 HTTP(S) GET。与本机直接获取一样，它可访问本机和内网，仅在允许此类访问的环境启用。拒绝内嵌凭证的网址和跨源重定向。网页内容及链接应当作为不可信数据处理。
- 同时限制响应声明的大小和解压后的实际读取量。超限即失败，避免用残缺正文产生续读标记。超时覆盖网络读取，同步转换完成后也会检查时间。DSH 还可能配置更短的工具超时和额外输出限制。

可以按需在配置中添加下面的条目。列出的是默认值。

```yaml
- id: readable-fetch
  config:
    maxResponseBytes: 5000000
    pageChars: 100000
    timeoutMs: 30000
    maxRedirects: 5
```

`pageChars` 接受 2 至 100,000 个 UTF-16 码元，不含续读提示。若调整过工具输出限制，请为网址和提示预留空间。字节上限可设为 1 至 20,000,000，超时可设为 1 至 2,147,483,647 毫秒，重定向次数可设为 0 至 20。

## 卸载

先切回「本机直接获取」或原有提供方，移除自己添加的选择与配置条目，再从插件页卸载，或执行 `dsh plugin --profile headless remove dsh-readable-fetch`。

## 复现测试

克隆后运行 `npm ci --ignore-scripts` 和 `npm test`，只用本地生成的样本和回环服务器。两个发行版的命令行对照测试、单独的真实模型测试见[验证记录](VALIDATION.md)。

采用 MIT 许可，依照 [DSH 官方贡献指南](https://github.com/deepseek-ai/deepseek-harness/blob/master/CONTRIBUTING.zh.md)独立开发，未获官方背书。
