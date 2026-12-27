import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { createServer } from 'vite'

const server = await createServer({ server: { host: '127.0.0.1', port: 0 }, logLevel: 'error' })
await server.listen()
const address = server.httpServer.address()
const browser = await chromium.launch({ headless: true })
try {
  const page = await browser.newPage()
  await page.goto(`http://127.0.0.1:${address.port}/tests/v2-browser.html`)
  const result = await page.evaluate(async () => {
    const bundled = await import('/pkg/carve_wasm.js')
    const wasm = await import('/pkg/web/carve_wasm.js')
    await wasm.default()
    const renderOnly = await import('/pkg/render/carve_wasm.js')
    await renderOnly.default()
    const tree = wasm.parse('# Browser')
    const worker = new Worker('/pkg/examples/carve-worker.mjs', { type: 'module' })
    const reply = await new Promise((resolve, reject) => {
      worker.onmessage = event => resolve(event.data)
      worker.onerror = reject
      worker.postMessage({ id: 1, action: 'render', source: 'a *b*' })
    })
    worker.terminate()
    // A worker has a smaller stack than the page. The file has 806 levels of tree JSON.
    const deep = '> '.repeat(200) + '{*{/'.repeat(100) + 'a' + '/}*}'.repeat(100)
    const calls = ['toMarkdown', 'toPlainText', 'toAnsi', 'render']
    const body = `import init, * as wasm from '${location.origin}/pkg/web/carve_wasm.js'
      onmessage = async ({ data: { source, calls } }) => {
        try {
          await init()
          postMessage(calls.map((name) => {
            let output
            for (let i = 0; i < 150; i++) output = wasm[name](source)
            return output
          }))
        } catch (error) { postMessage(String(error)) }
      }`
    const deepWorker = new Worker(URL.createObjectURL(new Blob([body], { type: 'text/javascript' })), { type: 'module' })
    const deepReply = await new Promise((resolve, reject) => {
      deepWorker.onmessage = event => resolve(event.data)
      deepWorker.onerror = reject
      deepWorker.postMessage({ source: deep, calls })
    })
    deepWorker.terminate()
    return {
      deepReply,
      deepPage: calls.map(name => wasm[name](deep)),
      html: wasm.render('# Browser'),
      bundledHtml: bundled.render('# Browser'),
      treeType: tree.type,
      safe: wasm.render('```=html\n<script>alert(1)</script>\n```'),
      reply,
      renderOnly: renderOnly.toHtml('Hello'),
      renderOnlyParse: typeof renderOnly.parse,
    }
  })
  assert.match(result.html, /<h1>Browser<\/h1>/)
  assert.equal(result.bundledHtml, result.html)
  assert.equal(result.treeType, 'document')
  assert.ok(!result.safe.includes('<script>'))
  assert.equal(result.reply.value, '<p>a <strong>b</strong></p>')
  assert.deepEqual(result.deepReply, result.deepPage)
  assert.equal(result.renderOnly, '<p>Hello</p>')
  assert.equal(result.renderOnlyParse, 'undefined')
  console.log('browser WASM and worker smoke: pass')
} finally {
  await browser.close()
  await server.close()
}
