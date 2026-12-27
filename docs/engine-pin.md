# Rust 0.2 engine pin

`Cargo.toml` pins one commit of the `carve-lang` crate (library `carve`) on carve-rs main, with default features off so the WASM build carries no file-system code. `Cargo.lock` records the same commit. The CI conformance checkout uses that commit, and `spec-corpus-revision.txt` names the spec commit it embeds. A pin change updates those references and runs `cargo test --locked`, the WASM build, and the Node smoke tests.

The Rust engine's `README.md` is the migration guide and API reference. Its `api::json::call` function is the binding boundary. The pinned engine provides Markdown, plain-text and ANSI writers, layout sidecars and migration of saved 0.1 trees.
