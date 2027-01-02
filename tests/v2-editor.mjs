import test from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const wasm = require('../pkg/node/carve_wasm.js')

const DOC = 'intro\n%% #region setup\none\ntwo\n%% #endregion\n// #region code\nx = 1\n// #endregion\n'

test('selectIncludeRegion returns the content lines', () => {
  assert.deepEqual(wasm.selectIncludeRegion(DOC, 'setup', 'carve'), { start: 3, end: 4 })
  assert.deepEqual(wasm.selectIncludeRegion(DOC, 'code', 'code'), { start: 7, end: 7 })
  assert.deepEqual(wasm.selectIncludeRegion('%% #region e\n%% #endregion\n', 'e', 'carve'), { start: 2, end: 1 })
  assert.deepEqual(wasm.selectIncludeRegion('\ufeff%% #region b\ny\n%% #endregion\n', 'b', 'carve'), { start: 2, end: 2 })
})

test('selectIncludeRegion throws IncludeRegionError for an invalid region', () => {
  for (const [source, name, mode] of [
    [DOC, 'code', 'carve'],
    [DOC, 'missing', 'code'],
    ['%% #region a\nx\n', 'a', 'carve'],
    ['%% #region a\n%% #endregion\n%% #region a\n%% #endregion\n', 'a', 'code'],
  ]) {
    assert.throws(() => wasm.selectIncludeRegion(source, name, mode),
      error => error.name === 'IncludeRegionError' && error.rule === 'include-region-invalid')
  }
  assert.throws(() => wasm.selectIncludeRegion(DOC, 'setup', 'markdown'), TypeError)
})

test('parseSnapshot and reparse return the tree parse writes', () => {
  const source = '# One\n\nText\n'
  const first = JSON.parse(wasm.parseSnapshot(source))
  assert.equal(first.source, source)
  assert.deepEqual(first.document, wasm.parse(source))
  assert.deepEqual(first.changedSource, [[0, Buffer.byteLength(source)]])
  const next = JSON.parse(wasm.reparse(source, '[{"range":[2,5],"replacement":"Two"}]'))
  assert.equal(next.source, '# Two\n\nText\n')
  assert.deepEqual(next.document, wasm.parse(next.source))
  assert.throws(() => wasm.reparse(source, '[{"range":[0,999],"replacement":""}]'), TypeError)
  assert.throws(() => wasm.reparse(source, '{}'), TypeError)
})

test('ParserSession keeps its snapshot and survives a rejected edit', () => {
  const source = 'First paragraph.\n\nSecond paragraph.\n\nThird paragraph.\n'
  const session = new wasm.ParserSession(source)
  try {
    const first = JSON.parse(session.snapshot())
    assert.equal(first.parsedSourceBytes, Buffer.byteLength(source))
    const next = JSON.parse(session.edit('[{"range":[0,5],"replacement":"Other"}]'))
    assert.equal(next.source, source.replace('First', 'Other'))
    assert.deepEqual(next.document, wasm.parse(next.source))
    assert.equal(next.reusedPreviousTree, true)
    assert.ok(next.parsedSourceBytes < Buffer.byteLength(next.source))
    const before = session.snapshot()
    assert.throws(() => session.edit('[{"range":[0,9999],"replacement":"X"}]'), TypeError)
    assert.equal(session.snapshot(), before)
    const syntax = JSON.parse(session.edit('[{"range":[0,0],"replacement":"= "}]'))
    assert.deepEqual(syntax.document, wasm.parse(syntax.source))
    assert.equal(syntax.reusedPreviousTree, false)
  } finally { session.free() }
})

test('ParserSession applies an edit whole or not at all', () => {
  const session = new wasm.ParserSession('x')
  try {
    let source = 'x'
    try {
      source = JSON.parse(session.edit(JSON.stringify([{ range: [0, 0], replacement: '- '.repeat(31) }]))).source
    } catch { /* the session must still hold the old source */ }
    assert.equal(JSON.parse(session.snapshot()).source, source)
  } finally { session.free() }
})

test('ParserSession applies an edit that nests the document deeply', () => {
  const session = new wasm.ParserSession('x')
  try {
    const nested = '- '.repeat(200)
    const next = JSON.parse(session.edit(JSON.stringify([{ range: [0, 0], replacement: nested }])))
    assert.equal(next.source, nested + 'x')
    assert.deepEqual(next.document, wasm.parse(next.source))
    const back = JSON.parse(session.edit(JSON.stringify([{ range: [0, nested.length], replacement: '' }])))
    assert.equal(back.source, 'x')
  } finally { session.free() }
})

const MERMAID = '```mermaid\ngraph TD;\n```\n'
function claim(tree) {
  tree.extensions = [{ name: 'ex.mermaid', version: '1', required: false, slots: [] }]
  tree.children = tree.children.map(node => node.type === 'code_block' && node.syntax === 'mermaid'
    ? { type: 'block_extension', name: 'ex.mermaid', version: '1', children: [], fallback: [node] }
    : node)
  return tree
}

test('toHtmlWithRenderers calls a host renderer on a claimed node', () => {
  const svg = node => `<svg>${node.fallback[0].value.trim()}</svg>`
  const result = wasm.toHtmlWithRenderers(MERMAID, {
    mode: 'static', transforms: [claim], renderers: { 'ex.mermaid': { static: svg } },
  })
  assert.equal(result.html, '<svg>graph TD;</svg>')
  assert.deepEqual(result.diagnostics, [])
  assert.equal(result.suppressedDiagnostics, 0)
  const interactive = wasm.toHtmlWithRenderers(MERMAID, {
    transforms: [claim], renderers: { 'ex.mermaid': { static: svg } },
  })
  assert.equal(interactive.html, wasm.render(MERMAID))
  const both = wasm.toHtmlWithRenderers(MERMAID, { transforms: [claim], renderers: { 'ex.mermaid': svg } })
  assert.equal(both.html, '<svg>graph TD;</svg>')
})

const NOTE = { type: 'block_extension', name: 'ex.note', version: '1', children: [], fallback: [] }
const noteTree = (node, more = {}, declaration = {}) => ({
  type: 'document', astVersion: '3.0', children: [{ ...NOTE, ...node }],
  extensions: [{ name: 'ex.note', version: '1', required: false, slots: [], ...declaration }], ...more,
})
function renderNote(tree, options = {}) {
  const seen = []
  const renderers = { 'ex.note': node => { seen.push(node); return '<b>note</b>' } }
  return { ...wasm.toHtmlWithRenderers('Hi', { transforms: [() => tree], renderers, ...options }), seen }
}

test('a host renderer receives a node with references outside it', () => {
  const resources = [{ id: 'cover', mediaType: 'image/png', digest: `sha256:${'0'.repeat(64)}` }]
  const row = cell => [{ type: 'table_row', children: [{ type: 'table_cell', ...cell,
    children: [{ type: 'cell_paragraph', children: [{ type: 'text', value: 'x' }] }] }] }]
  const table = (type, cell) => ({ type: 'table', columns: [], children: [{ type, children: row(cell) }] })
  const headers = noteTree({ children: [table('table_body', { header: false, headerIds: ['h'] })] })
  headers.children.push(table('table_head', { header: true, attrs: { id: 'h' } }))
  for (const tree of [noteTree({ resourceIds: ['cover'] }, { resources }), headers]) {
    const result = renderNote(tree)
    assert.ok(result.html.startsWith('<b>note</b>'), result.html)
    assert.deepEqual(result.diagnostics, [])
    assert.deepEqual(result.seen, [tree.children[0]])
  }
})

test('a refused transform keeps the declarations of its input', () => {
  const inner = { ...NOTE, name: 'ex.inner' }
  const tree = noteTree({ children: [inner] })
  tree.extensions.push({ name: 'ex.inner', version: '1', required: false, slots: [] })
  const twice = { type: 'paragraph', attrs: { id: 'x' }, children: [] }
  const repeatId = view => ({ ...view, extensions: [], children: [twice, twice] })
  const result = renderNote(tree, { transforms: [() => tree, repeatId] })
  assert.equal(result.html, '<b>note</b>')
  assert.deepEqual(result.diagnostics.map(d => d.code), ['extension-transform-failed'])
})

test('a required extension needs a renderer for its name and version', () => {
  const title = [{ type: 'text', value: 'T' }]
  const tree = noteTree({ slots: { title } }, {}, { required: true, slots: ['title'] })
  for (const view of [tree, { astVersion: '3.0', document: tree }, { astVersion: '3.0', extensions: [], document: tree }, { toJSON: () => tree }]) {
    const result = renderNote(view)
    assert.deepEqual([result.html, result.diagnostics], ['<b>note</b>', []])
  }
  for (const renderers of [{}, { 'ex.note': { version: '2', interactive: () => 'x' } }]) {
    const refused = renderNote(tree, { renderers })
    assert.equal(refused.html, '<p>Hi</p>')
    assert.deepEqual(refused.diagnostics.map(d => d.code), ['extension-transform-failed'])
  }
})

test('a malformed document does not hide the declarations of its envelope', () => {
  const tree = noteTree({}, {}, { required: true })
  const partial = noteTree({}, {}, { required: true, slots: undefined })
  for (const [document, message] of [[partial, '/extensions: envelope and document extension declarations differ'], ['x', '/type: required field is missing']]) {
    const result = renderNote({ astVersion: '3.0', extensions: tree.extensions, document })
    assert.equal(result.html, '<p>Hi</p>')
    assert.equal(result.diagnostics.length, 1)
    assert.ok(result.diagnostics[0].message.endsWith(`failed: ${message}`), result.diagnostics[0].message)
  }
})

test('a failing renderer or transform keeps the fallback and reports it', () => {
  const boom = () => { throw new Error('callback failed') }
  const failed = wasm.toHtmlWithRenderers(MERMAID, { transforms: [claim], renderers: { 'ex.mermaid': boom } })
  assert.equal(failed.html, wasm.render(MERMAID))
  assert.deepEqual(failed.diagnostics.map(d => d.code), ['extension-renderer-failed'])
  const notText = wasm.toHtmlWithRenderers(MERMAID, { transforms: [claim], renderers: { 'ex.mermaid': () => 42 } })
  assert.deepEqual(notText.diagnostics.map(d => d.code), ['extension-renderer-failed'])
  const transform = wasm.toHtmlWithRenderers('= Guide\n', { transforms: [boom] })
  assert.equal(transform.html, wasm.render('= Guide\n'))
  assert.deepEqual(transform.diagnostics.map(d => d.code), ['extension-transform-failed'])
})

test('host callbacks receive a deeply nested tree', () => {
  for (const depth of [31, 90]) {
    const source = '- '.repeat(depth) + 'x\n'
    let calls = 0
    const same = wasm.toHtmlWithRenderers(source, { transforms: [tree => { calls += 1; return tree }] })
    assert.deepEqual(same, { html: wasm.render(source), diagnostics: [], suppressedDiagnostics: 0 })
    assert.equal(calls, 1)
    const wrap = tree => {
      tree.extensions = [{ name: 'ex.wrap', version: '1', required: false, slots: [] }]
      tree.children = [{ type: 'block_extension', name: 'ex.wrap', version: '1', children: [], fallback: tree.children }]
      return tree
    }
    const wrapped = wasm.toHtmlWithRenderers(source, { transforms: [wrap], renderers: { 'ex.wrap': node => node.fallback[0].type } })
    assert.deepEqual(wrapped, { html: 'list', diagnostics: [], suppressedDiagnostics: 0 })
  }
})

test('toHtmlWithRenderers keeps render options and standard renderers', () => {
  assert.equal(wasm.toHtmlWithRenderers('Ship :rocket:', { symbols: { rocket: '🚀' } }).html,
    wasm.render('Ship :rocket:', { symbols: { rocket: '🚀' } }))
  const tabs = '::: tabs\n::: tab {title=A}\nx\n:::\n:::\n'
  for (const selection of ['standard', { standard: { mode: 'aria' } }]) {
    const options = { extensions: ['carve.tabs'], renderers: { 'carve.tabs': selection } }
    assert.equal(wasm.toHtmlWithRenderers(tabs, options).html, wasm.render(tabs, options))
    assert.equal(wasm.toHtmlWithRenderers(tabs, { ...options, transforms: [tree => tree] }).html,
      wasm.render(tabs, options))
  }
})

test('toHtmlWithRenderers reads every option render reads', () => {
  const source = '{#x}\n# Hi </#x>\n\n```js\na < b\n```\n\n```\nplain\n```\n\n[a](ftp:b)\n'
  for (const options of [
    { idPrefix: 'p-' }, { xrefDisplay: true }, { urlPolicy: {} }, { includes: null },
    { codeBlockRenderer: null }, { codeBlockRenderer: { result: null } }, { codeBlockRenderer: { result: '<b>hi</b>' } },
    { codeBlockRenderer: { syntax: 'js', result: '<i>{syntax}|{{default}}|{other}</i>' } },
  ]) {
    assert.equal(wasm.toHtmlWithRenderers(source, options).html, wasm.render(source, options), JSON.stringify(options))
  }
  assert.match(wasm.toHtmlWithRenderers(source, { idPrefix: 'p-' }).html, /id="p-x"/)
  // Source has no spelling for the display form, so a transform sets it.
  const titled = (tree) => JSON.parse(JSON.stringify(tree).replaceAll('"type":"xref"', '"type":"xref","display":"title"'))
  const label = (xrefDisplay) => wasm.toHtmlWithRenderers('{#t}\n| a |\n^ Table #: Prices\n\nSee </#t>\n', { xrefDisplay, transforms: [titled] })
    .html.match(/<a href="#t">(.*?)<\/a>/)[1]
  assert.deepEqual([label(false), label(true)], ['Table 1', 'Prices'])
})

test('C2-X-075 toHtmlWithRenderers keeps the smart quote options', () => {
  const html = (standard) => {
    const options = { extensions: ['carve.smartQuotes'], renderers: { 'carve.smartQuotes': standard } }
    const result = wasm.toHtmlWithRenderers('"a" \'b\'', options)
    assert.deepEqual(result, { html: wasm.render('"a" \'b\'', options), diagnostics: [], suppressedDiagnostics: 0 })
    return result.html
  }
  assert.equal(html({ standard: { locale: 'de' } }), '<p>„a“ ‚b‘</p>')
  assert.equal(html({ standard: { openDoubleQuote: '<<', closeDoubleQuote: '>>', openSingleQuote: '(', closeSingleQuote: ')' } }),
    '<p>&lt;&lt;a&gt;&gt; (b)</p>')
  assert.equal(html('standard'), '<p>“a” ‘b’</p>')
})

test('toHtmlWithRenderers enables each listed extension', () => {
  for (const name of wasm.extensions()) {
    assert.equal(wasm.toHtmlWithRenderers('Hi', { extensions: [name] }).html, wasm.render('Hi', { extensions: [name] }), name)
  }
  const tabs = '::: tabs\n::: tab {title=A}\nx\n:::\n:::\n'
  const options = { extensions: ['carve.tabs', 'carve.tab'], renderers: { 'carve.tabs': 'standard' } }
  assert.equal(wasm.toHtmlWithRenderers(tabs, options).html, wasm.render(tabs, options))
  assert.throws(() => wasm.toHtmlWithRenderers('Hi', { renderers: { 'carve.term': () => '' } }), /C2-T-010/)
})

test('C2-X-072 toHtmlWithRenderers renders a member that an enabled extension brings', () => {
  for (const [extension, member, source] of [
    ['carve.glossary', 'carve.term', 'A :term[cell].\n\n::: glossary\n: cell\n  A box.\n:::\n'],
    ['carve.index', 'carve.indexTerm', 'A :index[cell].\n\n::: index\n:::\n'],
    ['carve.references', 'carve.cite', 'A :cite[doe].\n\n::: references\n:::\n'],
  ]) {
    const options = { extensions: [extension], renderers: { [member]: 'standard' } }
    const expected = wasm.renderWithDiagnostics(source, options)
    assert.notDeepEqual(expected, wasm.renderWithDiagnostics(source, { extensions: [extension] }))
    assert.deepEqual(wasm.toHtmlWithRenderers(source, options), expected)
    options.renderers[extension] = 'standard'
    assert.deepEqual(wasm.toHtmlWithRenderers(source, options), wasm.renderWithDiagnostics(source, options))
  }
})

test('toHtmlWithRenderers refuses host code for a standard extension', () => {
  assert.throws(() => wasm.toHtmlWithRenderers('Hi', { extensions: ['carve.tabs'], renderers: { 'carve.tabs': () => '' } }),
    error => error.name === 'CarveOptionError' && /C2-T-010/.test(error.message))
  assert.throws(() => wasm.toHtmlWithRenderers('Hi', { renderers: { 'carve.tabs': 'standard' } }),
    error => error.name === 'CarveOptionError')
  for (const renderers of [{ 'carve.tabs': { standard: { mode: 'bogus' } } }, { 'carve.details': { standard: { mode: 'aria' } } }]) {
    const options = { extensions: Object.keys(renderers), renderers }
    assert.throws(() => wasm.render('Hi', options), error => error.name === 'CarveOptionError')
    assert.throws(() => wasm.toHtmlWithRenderers('Hi', options), error => error.name === 'CarveOptionError')
  }
  const group = '::: code-group\n``` js [a.js]\nx\n```\n:::\n'
  const aria = { extensions: ['carve.codeGroup'], renderers: { 'carve.codeGroup': { standard: { mode: 'aria' } } } }
  assert.equal(wasm.toHtmlWithRenderers(group, aria).html, wasm.render(group, aria))
  assert.throws(() => wasm.toHtmlWithRenderers('Hi', { transforms: ['x'] }), error => error.name === 'CarveOptionError')
  assert.throws(() => wasm.toHtmlWithRenderers('Hi', { unknown: true }), error => error.name === 'CarveOptionError')
})

test('toHtmlWithRenderers refuses an option with the error of render', () => {
  const thrown = (run) => {
    try { run() } catch (error) { return { message: error.message, ...error } }
    assert.fail('the call did not throw')
  }
  for (const options of [
    { unknown: true }, { alignTables: true }, { rawHtml: 'no' }, { headingShift: 9 }, { mode: 'x' },
    { allowLosses: ['nope'] }, { social: { mentionUrl: '/{x}' } }, { urlPolicy: { allow: 1 } }, { extensions: ['x'] },
    { rawHtml: 1, renderers: 42 }, { renderers: 42, sections: 1 }, { includes: {}, rawHtml: 42 }, { includes: { root: '.' } },
  ]) {
    const error = thrown(() => wasm.toHtmlWithRenderers('Hi', options))
    assert.deepEqual(error, thrown(() => wasm.render('Hi', options)))
    assert.equal(error.status, 2)
    assert.equal(error.option, Object.keys(options)[0])
  }
  const long = 'x'.repeat(200000)
  const profile = { profile: 'comment' }
  assert.deepEqual(thrown(() => wasm.toHtmlWithRenderers(long, profile)), thrown(() => wasm.render(long, profile)))
})

test('typed host renderers keep inline placement and extension versions', () => {
  const versioned = tree => {
    const claimed = claim(tree)
    claimed.extensions[0].version = '2'
    claimed.children[0].version = '2'
    return claimed
  }
  const block = wasm.toHtmlWithRenderers(MERMAID, {
    transforms: [versioned], renderers: { 'ex.mermaid': { version: '2', static: node => `<svg>${node.fallback[0].value.trim()}</svg>` } }, mode: 'static',
  })
  assert.equal(block.html, '<svg>graph TD;</svg>')
  assert.deepEqual(block.diagnostics, [])

  const inline = tree => {
    tree.extensions = [{ name: 'ex.inline', version: '2', required: false, slots: [] }]
    tree.children[0].children = [{ type: 'inline_extension', name: 'ex.inline', version: '2', children: [], fallback: [{ type: 'text', value: 'x' }] }]
    return tree
  }
  const rendered = wasm.toHtmlWithRenderers('x', {
    transforms: [inline], renderers: { 'ex.inline': { version: '2', interactive: node => `<i>${node.fallback[0].value}</i>` } },
  })
  assert.equal(rendered.html, '<p><i>x</i></p>')
  assert.deepEqual(rendered.diagnostics, [])
})

test('host renderers retain nested extension declarations', () => {
  const nested = tree => {
    tree.extensions = ['ex.outer', 'ex.inner'].map(name => ({ name, version: '1', required: false, slots: [] }))
    const fallback = tree.children[0]
    tree.children = [{
      type: 'block_extension', name: 'ex.outer', version: '1',
      children: [{ type: 'block_extension', name: 'ex.inner', version: '1', children: [], fallback: [fallback] }],
      fallback: [fallback],
    }]
    return tree
  }
  const result = wasm.toHtmlWithRenderers(MERMAID, {
    mode: 'static', transforms: [nested], renderers: {
      'ex.outer': { static: node => `<div>${node.children[0].name}</div>` },
      'ex.inner': { static: () => '<i>inner</i>' },
    },
  })
  assert.equal(result.html, '<div>ex.inner</div>')
  assert.deepEqual(result.diagnostics, [])
})
