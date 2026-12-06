# carve-wasm

[![CI](https://img.shields.io/github/actions/workflow/status/markup-carve/carve-wasm/ci.yml?branch=main&label=CI)](https://github.com/markup-carve/carve-wasm/actions/workflows/ci.yml)
[![npm](https://img.shields.io/npm/v/@markup-carve/carve-wasm)](https://www.npmjs.com/package/@markup-carve/carve-wasm)
[![License](https://img.shields.io/github/license/markup-carve/carve-wasm)](LICENSE)

`@markup-carve/carve-wasm` brings the Carve 0.2 Rust parser and renderer to Node and browsers. It is for applications that work with [Carve documents](https://markup-carve.github.io/carve/).

## Install

```sh
npm install @markup-carve/carve-wasm
```

Node requires version 22.12 or newer. To build from source, use Rust 1.89 or newer with the `wasm32-unknown-unknown` target, Node 22.12 or newer, and wasm-pack 0.15.0. Run `npm run build` to create `pkg/`.

## Usage

Browser modules initialize the web entry before calling it:

```js
import init, { render, parse, lint } from '@markup-carve/carve-wasm/web'
await init()
const html = render('# Hello')
const tree = parse('# Hello')
const diagnostics = lint('# Hello')
```

`render` returns HTML, `parse` returns a tree, and `lint` returns diagnostics. The default renderer disables raw HTML and applies the engine's URL policy.

## Documentation

- [Carve documentation](https://markup-carve.github.io/carve/)
- [API reference](docs/reference.md)
- [Package compatibility](docs/compatibility.md)
- [Building and testing](docs/building.md)
- [Engine pin](docs/engine-pin.md)
