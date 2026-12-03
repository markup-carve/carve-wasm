# carve-wasm 0.2 development branch

This branch binds the unreleased Carve 0.2 Rust engine to WebAssembly for Node and browsers. The Rust engine is pinned to an exact carve-rs commit. There is no 0.2 registry release yet.

Building this branch requires Rust 1.89 or newer.

## Use

Build the package locally with `npm run build`. Node can load the generated package synchronously. Browser modules initialize the web entry first.

```js
import init, { render, parse, lint } from './pkg/web/carve_wasm.js'
await init()
const html = render('# Hello')
const tree = parse('# Hello')
const diagnostics = lint('# Hello')
```

`render` returns HTML. `parse` returns a 0.2 tree, and `lint` returns the 0.2 diagnostic record. The raw JSON boundary is available as `call(requestJson)` and returns an engine response with either `ok` or `error`. See [the API reference](docs/reference.md).

The render default is secure: `rawHtml` is false and the engine applies its URL policy. A trusted host may explicitly set `{ rawHtml: true }`. The `mode`, `profile`, `headingIds`, `symbols`, `labels`, `social`, `sections`, `smartTypography`, `sourceLines`, `roundtrip`, `strictLosses`, and `urlPolicy` options follow Carve 0.2.

## Engine capabilities

`toCarve` and `format` run the canonical writer. `importDocument(source, from, options)` imports `html`, `markdown`, `gfm` or `djot`, and passes the optional `options` object to the engine as import options (`rawHtml`, `strictLosses`, `adapter`, and `maxNodes` from the 0.2.0 engine pin); the Markdown, GFM and Djot importers are engine behavior outside the spec (C2-T-003). Markdown, plain text and ANSI writers, `parseWithLayout` and `migrateTree` are available through the pinned engine. The `extensions` option selects the engine's standard extensions, which `extensions()` lists (for example `carve.details`, `carve.mathBlock`, `carve.glossary`, `carve.tabs` and the `carve.fencedRender.*` diagram presets), and `renderers: { name: 'standard' }` turns on a standard renderer. Host extension code has no form on the JSON boundary (C2-T-010), so `toHtmlWithRenderers` takes host renderers and transforms as functions. `selectIncludeRegion`, `parseSnapshot`, `reparse` and `ParserSession` serve editors, and `toProseMirror`, `fromProseMirror`, `fromProseMirrorWithReport` and `proseMirrorToCarve` convert to and from a Tiptap editor's ProseMirror document (see `docs/reference.md`). The original 0.1 importer, AST patch, merge, trace and stamp contracts are not part of the 0.2 engine API. The 0.1 importer calls are gone: `fromMarkdown` becomes `importDocument(source, 'markdown')` or `'gfm'`, and `fromDjot` and `migrateDjot` become `importDocument(source, 'djot')`. `fromBbcode` and `migrateBbcode` have no replacement here: Carve 0.2 imports BBCode in carve-js only. The 0.2 engine provides the navigation extensions, including heading numbers, permalinks, table of contents, external links, and autolink. The local UTF-8 source patch utility remains available.

See [building](docs/building.md), [compatibility](docs/compatibility.md), and [the exact engine pin](docs/engine-pin.md).
