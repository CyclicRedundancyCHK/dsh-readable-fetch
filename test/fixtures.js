/** Generated test pages. No downloaded content or model credentials. */
const row = '<div><a href="/doc"><span>link</div>'
const gb = Buffer.from('d6d0cec4', 'hex') // 中文 in GB18030

export const fixtures = [
  { id: '15406', type: 'application/yaml', body: 'reading: yml-832', token: 'yml-832' },
  { id: '14764', type: 'application/javascript; charset=utf-8', body: 'throw Error("source-759")', token: 'source-759' },
  { id: '15359', type: 'text/html', token: 'article-633',
    body: '<head><script>' + 'x'.repeat(210_000) + '</script></head><main>article-633</main>' },
  { id: '15360', type: 'text/html', body: row.repeat(700) + '<p>tail-125</p>', token: 'tail-125' },
  { id: '11172', type: 'text/html', body: '<p>İ</p>' + '<span>z</span>'.repeat(600) + '<p>tail-908</p>', token: 'tail-908' },
  { id: '12155', type: 'text/html', token: '中文',
    body: Buffer.concat([Buffer.from('<meta http-equiv="Content-Type" content="text/html; charset=gb18030"><p>'), gb, Buffer.from('</p>')]) },
  { id: '9630', type: 'text/html', body: '<table><tr><th>value</th></tr><tr><td><code>one||two</code></td></tr></table>',
    token: 'one\\|\\|two' },
]
