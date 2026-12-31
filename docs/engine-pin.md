# Rust 0.2 engine pin

`Cargo.toml` pins the published `carve-lang` 0.2.5 crate (library `carve`) exactly, with default features off so the WASM build carries no file-system code. `Cargo.lock` records the registry release. The CI conformance checkout uses the engine tag `0.2.5`, and the spec corpus uses the spec tag `0.2.4`. A pin change updates those references and runs `cargo test --locked`, the WASM build, and the Node smoke tests.

The Rust engine's `README.md` is the migration guide and API reference. Its `api::json::call` function is the binding boundary. The pinned release provides Markdown, plain-text and ANSI writers, layout sidecars and migration of saved 0.1 trees.
