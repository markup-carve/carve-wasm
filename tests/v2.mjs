import test from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const wasm = require('../pkg/node/carve_wasm.js')
const title = '# Title'

// C2-T-005 and C2-T-040: the binding keeps the engine's call and error shapes.
test('call preserves the 0.2 JSON response', () => {
  const rendered = JSON.parse(wasm.call(JSON.stringify({ call: 'render', source: 'a *b*' })))
  assert.equal(rendered.ok.html, '<p>a <strong>b</strong></p>')
  const refused = JSON.parse(wasm.call(JSON.stringify({ call: 'render', source: 'x', options: { unknown: true } })))
  assert.equal(refused.error.name, 'CarveOptionError')
  assert.equal(refused.error.category, 'usage')
})

test('version returns the package version', () => {
  assert.equal(wasm.version(), require('../pkg/package.json').version)
})

test('C2-T-005 parse returns a 0.2 document tree', () => {
  assert.equal(wasm.parse(title).type, 'document')
})
test('C2-T-005 parseWithDiagnostics carries the parse record', () => {
  const result = wasm.parseWithDiagnostics(title)
  assert.equal(result.tree.type, 'document')
  assert.ok(Array.isArray(result.diagnostics))
  assert.equal(typeof result.suppressedDiagnostics, 'number')
})
test('C2-T-005 render and the HTML aliases return HTML', () => {
  assert.match(wasm.render(title), /<h1>Title<\/h1>/)
  assert.equal(wasm.toHtml('a *b*'), '<p>a <strong>b</strong></p>')
  assert.equal(wasm.toHtmlWithOptions('Hello', {}), wasm.render('Hello'))
})
test('C2-T-005 renderWithDiagnostics carries the render record', () => {
  const result = wasm.renderWithDiagnostics('Hello')
  assert.equal(result.html, wasm.render('Hello'))
  assert.ok(Array.isArray(result.diagnostics))
})
test('C2-T-005 lint returns diagnostic entries', () => {
  assert.ok(Array.isArray(wasm.lint('Hello')))
})
test('C2-T-005 renderTree accepts a 0.2 tree', () => {
  assert.equal(wasm.renderTree(wasm.parse(title)), wasm.render(title))
})
test('C2-T-005 encodeTree and decodeTree round-trip 0.2 JSON', () => {
  const tree = wasm.parse(title)
  assert.deepEqual(wasm.decodeTree(wasm.encodeTree(tree)), tree)
})
// C2-A-171: the engine reads lists and quotes nested 200 levels deep.
const nestedDepth = (node) => 1 + Math.max(0, ...(node.children ?? []).map(nestedDepth))
test('a tree as deep as the engine allows crosses the binding', () => {
  for (const source of ['- '.repeat(31) + 'x\n', '- '.repeat(200) + 'x\n', '> '.repeat(62) + 'x\n', '> '.repeat(200) + 'x\n']) {
    const tree = JSON.parse(wasm.call(JSON.stringify({ call: 'parse', source }))).ok.tree
    assert.ok(nestedDepth(tree) > 62)
    assert.deepEqual(wasm.parse(source), tree)
    assert.deepEqual(wasm.parseWithDiagnostics(source).tree, tree)
    assert.deepEqual(wasm.parseWithLayout(source).tree, tree)
    assert.deepEqual(wasm.decodeTree(wasm.encodeTree(tree)), tree)
    assert.deepEqual(JSON.parse(wasm.parseSnapshot(source)).document, tree)
    assert.equal(wasm.renderTree(tree), wasm.render(source))
    assert.equal(wasm.toMarkdown(source), wasm.write(tree, 'markdown'))
    assert.deepEqual(wasm.importDocument(wasm.render(source), 'html').tree.type, 'document')
  }
})
const treeCalls = {
  renderTree: wasm.renderTree,
  encodeTree: wasm.encodeTree,
  migrateTree: wasm.migrateTree,
  includeDependencies: wasm.includeDependencies,
  write: (tree) => wasm.write(tree, 'markdown'),
  writeWithDiagnostics: (tree) => wasm.writeWithDiagnostics(tree, 'markdown'),
}
const treeOf = (child) => ({ type: 'document', astVersion: '3.0', srcByteLength: 0, children: [child] })
// The tree has 2 + 2 * quotes levels of JSON: an object and its `children`.
const quoted = (quotes) => {
  let node = { type: 'block_quote', children: [] }
  for (let i = 1; i < quotes; i++) node = { type: 'block_quote', children: [node] }
  return treeOf(node)
}
const cyclic = treeOf({ type: 'block_quote', children: [] })
cyclic.children[0].children.push(cyclic)
const cyclicMap = new Map([['type', 'document']])
cyclicMap.set('children', [cyclicMap])
for (const [name, call] of Object.entries(treeCalls)) {
  test(`${name} takes trees of up to 1000 JSON levels`, () => {
    call(quoted(200))
    assert.throws(() => call(quoted(499)), { name: 'CarveTreeError', reason: 'too-deep', message: /tree nesting exceeds 200 levels/ })
    for (const tree of [quoted(500), quoted(20000), cyclic, cyclicMap]) {
      assert.throws(() => call(tree), {
        name: 'CarveTreeError', category: 'ast-json-invalid', status: 2, path: '', reason: 'too-deep',
        message: '/: JSON nesting exceeds the reader bound',
      })
    }
  })
}
test('a tree object is read once and may share its parts', () => {
  const text = { type: 'text', value: 'a' }
  const paragraph = { type: 'paragraph', children: [text, text] }
  assert.equal(wasm.renderTree({ ...treeOf(paragraph), children: [paragraph, paragraph] }), '<p>aa</p>\n<p>aa</p>')
  let reads = 0
  const once = { type: 'paragraph', get children() { return reads++ ? [] : [text] } }
  assert.equal(wasm.renderTree(treeOf(once)), '<p>a</p>')
  assert.equal(reads, 1)

  const past = quoted(500)
  let node = past
  while (node.children.length) node = node.children[0]
  Object.defineProperty(node, 'unread', { enumerable: true, get() { throw new Error('read') } })
  assert.throws(() => wasm.renderTree(past), { name: 'CarveTreeError', reason: 'too-deep' })
  const self = { type: 'block_quote', get children() { if (this.seen) throw new Error('read twice'); this.seen = true; return [self] } }
  assert.throws(() => wasm.renderTree(treeOf(self)), { name: 'CarveTreeError', reason: 'too-deep' })
})
test('a tree object with other JavaScript values', () => {
  const map = new Map(Object.entries({ ...treeOf(null), children: [new Map([['type', 'thematic_break']])] }))
  assert.equal(wasm.renderTree(map), '<hr>')
  map.entries = undefined
  assert.equal(wasm.renderTree(map), '<hr>')
  const list = treeOf({ type: 'thematic_break' })
  list.children[Symbol.iterator] = function * () {}
  assert.equal(wasm.renderTree(list), '<hr>')
  for (const value of [() => 1, Symbol('x'), new Set([1]), new Uint8Array(1), new ArrayBuffer(1), 2n ** 70n, new Map([[1, 2]])]) {
    assert.throws(() => wasm.renderTree(treeOf(value)), { name: 'TypeError', message: /^invalid tree: / })
  }
})
test('options nested too deeply or inside themselves are refused', () => {
  const cyclicOptions = { extensions: [] }
  cyclicOptions.extensions.push(cyclicOptions)
  let deep = {}
  for (let i = 0; i < 20000; i++) deep = { deep }
  const refused = {
    name: 'CarveOptionError', category: 'usage', option: 'options',
    message: 'invalid options: nested too deeply or inside themselves',
  }
  const tree = wasm.parse('a')
  for (const options of [cyclicOptions, { extensions: deep }]) {
    for (const call of [
      () => wasm.render('a', options), () => wasm.parse('a', options), () => wasm.renderTree(tree, options),
      () => wasm.write(tree, 'markdown', options), () => wasm.importDocument('a', 'html', options),
      () => wasm.toProseMirror('a', options), () => wasm.toHtmlWithRenderers('a', options),
    ]) assert.throws(call, refused)
  }
  const withIterator = (iterator) => Object.assign(new Map([['mode', 'static']]), { [Symbol.iterator]: iterator })
  let reads = 0
  const once = withIterator(() => {
    const entries = [['mode', 'static']]
    return { get next() { if (reads++) throw new Error('read twice'); return () => ({ done: !entries.length, value: entries.pop() }) } }
  })
  assert.equal(wasm.render('a', once), wasm.render('a', { mode: 'static' }))
  for (const map of [new Proxy(new Map(), {}), withIterator(true), withIterator(() => ({ next: () => null }))]) {
    assert.throws(() => wasm.render('a', map), { name: 'CarveOptionError', message: /^invalid options: TypeError/ })
    assert.throws(() => wasm.renderTree(map), { name: 'TypeError', message: /^invalid tree: TypeError/ })
  }
  const shared = { mode: 'static' }
  assert.equal(wasm.render('a', { ...shared, extensions: [] }), wasm.render('a', shared))
  assert.throws(() => wasm.render('a', { mode: () => 1 }), { name: 'CarveOptionError', message: /^invalid options: / })
})
test('the source exports read each option as write reads it', () => {
  const quotes = 'carve.smartQuotes'
  const source = '# A "b" \'c\'...\n\n@ada #tag [d](https://example.com) ![e](f.png)\n\n::: note\ng\n:::\n'
  const outcome = (call) => {
    try { return call() } catch (error) { return { ...error, name: error.name, message: error.message, kind: error.constructor.name } }
  }
  const outcomes = new Set()
  for (const options of [
    undefined, null, {}, { smartTypography: false }, { profile: 'comment' }, { headingShift: 2 }, { headingShift: 0 }, { headingShift: 9 },
    { roundtrip: true }, { strictLosses: true }, { maxLosses: 1 }, { urlPolicy: { deny: ['https'] } }, { urlPolicy: { allow: ['mailto'] } },
    { social: { mentionUrl: 'https://example.com/{name}' } }, { social: { mentionUrl: '/{x}' } }, { extensions: [quotes] },
    { extensions: [quotes], renderers: { [quotes]: 'standard' } }, { extensions: [quotes], renderers: { [quotes]: { standard: { locale: 'de' } } } },
    { renderers: { [quotes]: 'standard' } }, { extensions: ['nope'] }, { rawHtml: true }, { unknown: 1 }, 'text',
  ]) {
    for (const [name, target] of [['toMarkdownWithOptions', 'markdown'], ['toPlainTextWithOptions', 'plain'], ['toAnsiWithOptions', 'ansi']]) {
      const expected = outcome(() => wasm.write(wasm.parse(source), target, options))
      assert.deepEqual(outcome(() => wasm[name](source, options)), expected, `${name} ${JSON.stringify(options)}`)
      outcomes.add(JSON.stringify(expected))
    }
  }
  assert.ok(outcomes.size > 20)
})
test('C2-H-205 a strict source export keeps at most maxLosses losses', () => {
  const source = '`<b>`{=html} `<b>`{=html}\n'
  for (const [name, target] of [['toMarkdownWithOptions', 'markdown'], ['toPlainTextWithOptions', 'plain'], ['toAnsiWithOptions', 'ansi']]) {
    for (const [maxLosses, suppressed] of [[0, 2], [1, 1], [undefined, 0]]) {
      const options = maxLosses === undefined ? { strictLosses: true } : { strictLosses: true, maxLosses }
      for (const call of [() => wasm[name](source, options), () => wasm.write(wasm.parse(source), target, options)]) {
        assert.throws(call, error => error.diagnostics.length === 2 - suppressed && error.suppressedDiagnostics === suppressed, `${name} ${maxLosses}`)
      }
    }
  }
})
test('C2-A-012 encodeEnvelope and validateTree pass through the JSON boundary', () => {
  const tree = wasm.parse('Hello')
  const validated = JSON.parse(wasm.call(JSON.stringify({ call: 'validateTree', tree })))
  assert.deepEqual(validated.ok, {})
  const encoded = JSON.parse(wasm.call(JSON.stringify({ call: 'encodeEnvelope', tree })))
  assert.equal(JSON.parse(encoded.ok.json).astVersion, '3.0')
})
test('C2-T-022 includeDependencies returns a record', () => {
  assert.ok(Array.isArray(wasm.includeDependencies(wasm.parse('Hello'))))
})
const parts = { 'part.crv': 'Included *text*.\n', 'loop.crv': '{{ loop.crv }}\n' }
const resolver = ({ path }) => (Object.hasOwn(parts, path) ? { text: parts[path], id: path } : { error: 'not_found' })

// C2-N-003, C2-N-007: the host resolves includes; the engine applies its own rules.
test('includes expand through a host resolver', () => {
  assert.equal(wasm.render('{{ part.crv }}\n', { includes: resolver }), '<p>Included <strong>text</strong>.</p>')
  assert.equal(wasm.render('{{ part.crv }}\n', { includes: { resolver, file: 'main.crv' } }), '<p>Included <strong>text</strong>.</p>')
  const tree = wasm.parse('{{ part.crv }}\n', { includes: resolver })
  assert.equal(tree.children[0].type, 'include')
  assert.equal(tree.children[0].file, 'part.crv')
  const bytes = { resolver: () => ({ text: new TextEncoder().encode('bytes'), id: 'b.crv' }) }
  assert.equal(wasm.render('{{ b.crv }}\n', { includes: bytes }), '<p>bytes</p>')
})
test('host resolver errors, throws and cycles become include diagnostics', () => {
  const codes = (source, includes) => wasm.renderWithDiagnostics(source, { includes }).diagnostics.map((d) => d.code)
  assert.ok(codes('{{ gone.crv }}\n', resolver).includes('include-not-found'))
  assert.ok(codes('{{ x.crv }}\n', () => { throw new Error('boom') }).includes('include-unreadable'))
  assert.ok(codes('{{ loop.crv }}\n', resolver).some((code) => code.startsWith('include-')))
})
test('a host include config refuses unknown fields and bad limits', () => {
  assert.throws(() => wasm.render('x', { includes: { resolver, nope: 1 } }), TypeError)
  assert.throws(() => wasm.render('x', { includes: { resolver, depth: -1 } }), TypeError)
  assert.throws(() => wasm.render('x', { includes: { resolver, count: 1.5 } }), TypeError)
})
// C2-N-067: one expansion tests at most 1,000 includes; `count` only lowers that.
test('a host include config lowers the number of includes', () => {
  const expanded = (directives, includes) => {
    const source = '{{ part.crv }}\n\n'.repeat(directives)
    const { html, diagnostics } = wasm.renderWithDiagnostics(source, { includes })
    return [html.split('Included').length - 1, [...new Set(diagnostics.map((d) => d.code))]]
  }
  assert.deepEqual(expanded(3, { resolver, count: 3 }), [3, []])
  assert.deepEqual(expanded(3, { resolver, count: 2 }), [2, ['include-budget', 'include-unresolved']])
  assert.deepEqual(expanded(3, { resolver, count: 0 }), [0, ['include-budget', 'include-unresolved']])
  for (const includes of [resolver, { resolver, count: 5000 }]) {
    assert.deepEqual(expanded(1001, includes), [1000, ['include-budget', 'include-unresolved']])
  }
})
test('C2-T-005 HTML writer uses the registered target', () => {
  const tree = wasm.parse('Hello')
  assert.equal(wasm.write(tree, 'html'), wasm.render('Hello'))
  assert.equal(wasm.writeWithDiagnostics(tree, 'html').output, wasm.render('Hello'))
})

test('C2-H-127: raw HTML stays off by default and is an explicit option', () => {
  const source = '```=html\n<script>alert(1)</script>\n```'
  assert.ok(!wasm.render(source).includes('<script>'))
  assert.ok(wasm.render(source, { rawHtml: true }).includes('<script>'))
  assert.throws(() => wasm.render('text', { rawHtml: 'false' }), /rawHtml/)
})

test('source patches keep UTF-8 boundaries and stale-source refusal', () => {
  const source = 'a😀b'
  const patch = wasm.createSourcePatch(source, 'a😀c', 'quick-fix', 'change-last')
  assert.equal(wasm.applySourcePatch(source, patch), 'a😀c')
  assert.throws(() => wasm.applySourcePatch('stale', patch))
})

test('unknown writer options fail clearly', () => {
  const tree = wasm.parse('Hello')
  assert.throws(() => wasm.write(tree, 'carve', { nope: true }), /unknown option/)
  assert.throws(() => wasm.format('Hello', { nope: true }), /unknown option/)
})

// C2-T-080: a thrown error carries the fields of the engine's error row.
test('convenience calls throw the fields of the JSON error', () => {
  const thrown = (run) => {
    try { run() } catch (error) { return error }
    assert.fail('the call did not throw')
  }
  const long = 'x'.repeat(200000)
  for (const [request, run] of [
    [{ call: 'render', source: 'x', options: { foo: true } }, () => wasm.render('x', { foo: true })],
    [{ call: 'render', source: 'x', options: { social: { mentionUrl: '/{x}' } } }, () => wasm.render('x', { social: { mentionUrl: '/{x}' } })],
    [{ call: 'render', source: long, options: { profile: 'comment' } }, () => wasm.render(long, { profile: 'comment' })],
    [{ call: 'render', source: '[x](javascript:a)', options: { strictLosses: true } }, () => wasm.render('[x](javascript:a)', { strictLosses: true })],
    [{ call: 'decodeTree', json: '{}' }, () => wasm.decodeTree('{}')],
    [{ call: 'importDocument', source: '<p>x</p>', from: 'html', options: { maxNodes: 0 } }, () => wasm.importDocument('<p>x</p>', 'html', { maxNodes: 0 })],
  ]) {
    const { message, ...fields } = JSON.parse(wasm.call(JSON.stringify(request))).error
    const error = thrown(run)
    assert.ok(error instanceof Error)
    assert.equal(error.message, message)
    assert.deepEqual({ ...error }, fields)
  }
  assert.equal(thrown(() => wasm.render('x', { foo: true })).reason, 'unknown-option')
  assert.equal(thrown(() => wasm.decodeTree('{}')).path, '/type')
})
test('an option the binding refuses itself throws CarveOptionError', () => {
  for (const [option, run] of [
    ['options', () => wasm.render('x', 3)],
    ['includes', () => wasm.render('x', { includes: { resolver, nope: 1 } })],
    ['includes', () => wasm.render('x', { includes: { resolver, depth: -1 } })],
    ['options', () => wasm.toHtmlWithRenderers('x', 3)],
    ['transforms', () => wasm.toHtmlWithRenderers('x', { transforms: ['x'] })],
    ['renderers', () => wasm.toHtmlWithRenderers('x', { renderers: { 'ex.a': 1 } })],
  ]) {
    assert.throws(run, (error) => {
      assert.ok(error instanceof TypeError)
      assert.deepEqual({ ...error }, {
        name: 'CarveOptionError', category: 'usage', status: 2, option, path: `/${option}`, reason: 'invalid-value',
      })
      return true
    })
  }
})

// C2-W-035: the canonical writer writes a heading with `=`.
test('C2-W-001 source writer and format', () => {
  assert.equal(wasm.toCarve('# Hi'), '= Hi\n')
  assert.equal(wasm.toCarveWithOptions('# Hi', {}), '= Hi\n')
  assert.equal(wasm.write(wasm.parse('# Hi'), 'carve'), '= Hi\n')
  assert.equal(wasm.formatWithDiagnostics('# Hi').source, '= Hi\n')
  assert.equal(wasm.toCarvePatch('# Hi').edits[0].replacement, '= Hi\n')
})

test('C2-T-005 importDocument imports HTML', () => {
  const imported = wasm.importDocument('<p>Hello <strong>world</strong></p>', 'html')
  assert.equal(imported.source, 'Hello *world*\n')
  assert.equal(imported.tree.type, 'document')
  assert.deepEqual(imported.diagnostics, [])
})

test('importDocument keeps the id of a table with a width gap', () => {
  const imported = wasm.importDocument('<table id="t"><colgroup><col><col style="width:30%"></colgroup><tr><td>a</td><td>b</td></tr></table>', 'html')
  assert.equal(imported.source, '{#t}\n| a | b |\n')
  assert.deepEqual(imported.diagnostics.map(({ code }) => code), ['field-unspellable'])
})

test('importDocument reads Markdown, GFM, Djot and BBCode', () => {
  for (const [from, source] of [['markdown', '**a**'], ['gfm', '**a**'], ['djot', '*a*'], ['bbcode', '[b]a[/b]']]) {
    assert.equal(wasm.importDocument(source, from).source, '*a*\n', from)
  }
  assert.throws(() => wasm.importDocument('a', 'org'), Error)
})

test('C2-T-005 importDocument forwards its options', () => {
  const html = '<p>a<!-- c -->b</p>'
  assert.equal(wasm.importDocument(html, 'html').source, 'ab\n')
  assert.equal(wasm.importDocument(html, 'html', { rawHtml: true }).source, 'a`<!-- c -->`{=html}b\n')
  assert.throws(() => wasm.importDocument(html, 'html', { unknown: true }), { name: 'CarveOptionError' })
})

test('C2-X-039 standard extensions are selected by name', () => {
  assert.ok(wasm.extensions().includes('carve.tabs'))
  for (const name of ['carve.fencedRender.dot', 'carve.fencedRender.puml', 'carve.indexTerm', 'carve.tab', 'carve.term']) {
    assert.ok(wasm.extensions().includes(name), name)
  }
  for (const name of wasm.extensions()) wasm.render('Hi', { extensions: [name] })
  assert.ok(wasm.render('::: details\nBody\n:::\n', { extensions: ['carve.details'], renderers: { 'carve.details': 'standard' } }).includes('<details>'))
  assert.equal(wasm.render(':wiki[Page]', { extensions: ['carve.wiki'] }), '<p>Page</p>')
  const source = '::: tabs\n::: tab {title=A}\nx\n:::\n:::\n'
  const html = wasm.render(source, { extensions: ['carve.tabs'], renderers: { 'carve.tabs': 'standard' } })
  assert.ok(html.includes('class="tabs"'))
  assert.throws(() => wasm.render('x', { extensions: ['math-block'] }), /extensions/)
  assert.throws(() => wasm.render('x', { renderers: { 'carve.tabs': 'host' } }), /standard/)
})

test('navigation extensions are listed and selectable', () => {
  for (const name of ["carve.autolink", "carve.externalLinks", "carve.headingNumbers", "carve.headingPermalinks", "carve.headingReference", "carve.linkPolicy", "carve.toc", "carve.tocPlacement"]) {
    assert.ok(wasm.extensions().includes(name), name)
    assert.equal(wasm.render('Hi', { extensions: [name] }), '<p>Hi</p>')
  }
})

test('C2-W-001: Markdown writer is registered', () => {
  assert.equal(wasm.toMarkdown('Hello'), 'Hello\n')
  assert.equal(wasm.toMarkdownWithOptions('Hello', {}), 'Hello\n')
})
test('C2-W-001: plain writer is registered', () => {
  assert.equal(wasm.toPlainText('Hello'), 'Hello\n')
  assert.equal(wasm.toPlainTextWithOptions('Hello', {}), 'Hello\n')
})
test('C2-W-001: ANSI writer is registered', () => {
  assert.equal(wasm.toAnsi('Hello'), 'Hello\n')
  assert.equal(wasm.toAnsiWithOptions('Hello', {}), 'Hello\n')
})
test('C2-A-003: parseWithLayout returns a layout sidecar', () => {
  const result = wasm.parseWithLayout('Hello')
  assert.equal(result.tree.type, 'document')
  assert.equal(result.layout.source, 'Hello')
  assert.equal(result.layout.version, 2)
})
test('C2-A-178: migrateTree returns a 0.2 tree', () => {
  const result = wasm.migrateTree({ type: 'document', children: [] })
  assert.equal(result.tree.astVersion, '3.0')
  assert.deepEqual(result.tree.children, [])
})

// C2-I-115: the 0.2.1 engine recognizes the six long-arrow spellings.
test('long arrows and literal comparison arrow follow the pinned engine', () => {
  assert.equal(wasm.render('<=>'), '<p>&lt;=&gt;</p>')
  for (const [source, glyph, kind] of [
    ['--->', '⟶', 'long_rightwards_arrow'],
    ['<---', '⟵', 'long_leftwards_arrow'],
    ['<--->', '⟷', 'long_left_right_arrow'],
    ['===>', '⟹', 'long_rightwards_double_arrow'],
    ['<===', '⟸', 'long_leftwards_double_arrow'],
    ['<===>', '⟺', 'long_left_right_double_arrow'],
  ]) {
    assert.equal(wasm.render(source), `<p>${glyph}</p>`)
    assert.equal(wasm.parse(source).children[0].children[0].kind, kind)
  }
})

// carve-rs 0.2.3 (markup-carve/carve#8308): style rules are off until `rules` turns them on.
test('lint style rules are opt-in through the rules option', () => {
  const codes = (options) => wasm.lint('```\nx\n  ```\n', options).map((entry) => entry.code)
  assert.deepEqual(codes(), [])
  assert.deepEqual(codes({ rules: { 'fence-closer-indented': 'on' } }), ['fence-closer-indented'])
  assert.deepEqual(wasm.lint('Send GET /health\n'), [])
})

// C2-B fence openers (markup-carve/carve#8304): attributes after the info string.
test('a code fence opener carries attributes', () => {
  assert.equal(
    wasm.render('```js {#id .k}\ncode\n```\n'),
    '<pre id="id" class="k"><code class="language-js">code\n</code></pre>',
  )
})

// C2-H-226 and C2-H-227: frontmatter survives an HTML round trip.
test('frontmatter survives render with roundtrip and HTML import', () => {
  const source = '---\ntitle: Doc\n---\n\nBody.\n'
  const html = wasm.render(source, { roundtrip: true })
  assert.equal(html, '<template data-carve-frontmatter>---\ntitle: Doc\n---</template>\n<p>Body.</p>')
  assert.equal(wasm.importDocument(html, 'html').source, source)
})
