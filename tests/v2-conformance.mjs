import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'

const file = process.env.CARVE_V2_EXAMPLES
if (!file) throw new Error('CARVE_V2_EXAMPLES must name the pinned engine examples.json')
const require = createRequire(import.meta.url)
const wasm = require('../pkg/node/carve_wasm.js')
const rows = JSON.parse(readFileSync(file, 'utf8')).examples.filter(row =>
  row.kind === 'render' && typeof row.expected?.html === 'string'
)

for (const row of rows) {
  test(`0.2 ${row.id}`, () => {
    assert.equal(wasm.render(row.input, row.options), row.expected.html)
  })
}
assert.equal(rows.length, 521, 'conformance population changed; review the engine pin')
assert.ok(rows.some(row => row.id === 'html-69'))

test('extensions() lists every extension of the pinned catalog', () => {
  const catalog = JSON.parse(readFileSync(join(dirname(file), '../spec-data/extensions.json'), 'utf8'))
  const listed = wasm.extensions()
  assert.deepEqual(catalog.extensions.map(({ name }) => name).filter((name) => !listed.includes(name)), [])
})
