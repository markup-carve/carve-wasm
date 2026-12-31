# Changelog

Notable changes to `@markup-carve/carve-wasm`.

The parser and renderer are carve-rs, compiled to WebAssembly and pinned to a
revision or version in `Cargo.toml`, so an engine bump can change rendering without a
line of Rust in this repository changing. Engine bumps therefore get an entry of
their own.

## [Unreleased]

## [0.2.4] - 2026-12-31

### Breaking

- `toHtmlWithRenderers` checks its options as `render` does. An option that the engine refuses throws a plain `Error` with the name `CarveOptionError`, no longer a `TypeError`. A value that the binding itself refuses, such as `transforms: ['x']`, still throws a `TypeError` with that name, so check `error.name`. A bad `social` placeholder is refused, and so is a host renderer named `carve.fencedRender.dot`, `carve.fencedRender.puml`, `carve.indexTerm`, `carve.tab` or `carve.term` (#240).
- `renderTree`, `encodeTree`, `migrateTree`, `includeDependencies`, `write` and `writeWithDiagnostics` refuse a tree object with more than 1,000 levels of nested objects and arrays, or one that contains itself, with a `CarveTreeError` whose reason is `too-deep`. The parsed tree of a single Carve file stays below the limit (#241).
- One expansion resolves at most 1,000 includes. Later includes stay as written and report `include-budget`; split a document that needs more (markup-carve/carve#8815).
- The `rules` option of `lint` takes lint codes only. Any other id is an option error, so remove parse, render-loss and obsolete ids (#245, markup-carve/carve-rs#6069).
- `write` and `writeWithDiagnostics` refuse an option that the target does not read, such as `alignTables` for HTML. Remove the option that the error names (#245, markup-carve/carve-rs#6091).
- Enabling `carve.spoiler` or `carve.spoilerBlock` now enables both, and one without a renderer shows its content without the spoiler wrapper. Give both a renderer, for example `renderers: { 'carve.spoiler': 'standard', 'carve.spoilerBlock': 'standard' }` (#245, markup-carve/carve-rs#6097).

### Fixes

- Built on carve-rs 0.2.5: the writer and the imports keep more content and report each loss at its place, and large documents with repeated markup take linear time (#245).
- A straight quote behind a colon or an equals sign closes when a space, the end of the text or closing punctuation follows, so `"Note:"` ends in a closing quote. Re-check pinned HTML and formatted sources (#245).
- `parse`, `decodeTree`, `parseSnapshot`, `fromProseMirrorWithReport` and host transforms accept every tree the engine produces. Lists nested 31 levels deep used to fail (#237).
- A `ParserSession` edit that throws leaves the session as it was (#237).
- `toMarkdown`, `toPlainText`, `toAnsi` and their `WithOptions` forms export every document that `render` accepts, also deeply nested ones in a web worker (#242).
- `toHtmlWithRenderers` reads the smart quote locale and glyphs, `idPrefix`, `xrefDisplay`, an empty `urlPolicy`, `includes: null` and the `carve.tab` extension (#239), and `codeBlockRenderer` in its JSON form (#240).
- `toHtmlWithRenderers` renders `carve.term`, `carve.indexTerm` and `carve.cite` when only the extension that brings them is enabled and `renderers` names them (#244).
- The reference says that `toHtml` takes no options (#236), that `importDocument` reads `bbcode`, and lists the render options that were missing (#244).

### Improvements

- The `carve.tableChart` extension draws a bar, line or pie chart from a pipe table and keeps the table below it (#245).
- `lint` reports the separator row of a pasted Markdown table as `markdown-table-separator-row` (#245).
- Thrown errors carry all fields of the engine's error, such as `option`, `path`, `reason`, `limit`, `profile` and `diagnostics` (#238).
- `extensions()` also lists `carve.fencedRender.dot`, `carve.fencedRender.puml`, `carve.indexTerm`, `carve.tab` and `carve.term` (#240).
- The `includes` option takes `count`, which lowers the number of includes one expansion resolves (#244).

## [0.2.3] - 2026-12-19

### Fixes

- Built on carve-rs 0.2.3, with exact diagnostic positions, fixes to the writer, lint and HTML import, and editor saves that keep whitespace in link addresses and multiline image descriptions (#234).
- Updates serde_json to 1.0.157 for RUSTSEC-2026-0649, RUSTSEC-2026-0650 and RUSTSEC-2026-0659, including a stack overflow on deeply nested JSON (#234).

### Improvements

- Style lint rules are opt-in: `lint` reports them only when the `rules` option turns them on, and six warnings use narrower criteria (#234).
- Code fence openers accept attributes, and frontmatter survives an HTML round trip with `roundtrip: true` (#234).

## [0.2.2] - 2026-12-15

### Fixes

- Markdown export escapes a literal `!` before a link so the link stays a link when read back. HTML import preserves the `lang` attribute on reference definitions (#232).

### Improvements

- Built on carve-rs 0.2.2, with less repeated work when looking up JSON node kinds and parser diagnostics (#232).

## [0.2.1] - 2026-12-14

Republishes the withdrawn 0.3.0 under the 0.2 line it belongs to; the package contents are the same as 0.3.0.

### Breaking

- Trees and envelopes now use AST 3.0. AST 2.x input must be passed through `migrateTree` before a tree reader accepts it (markup-carve/carve#7780).
- The 0.2.1 engine keeps `<=>` as literal text. The six long-arrow spellings now render as long-arrow symbols, so documents using those sequences can render differently from 0.2.0.

### Fixes

- `version()` returns the package version again instead of `0.2 development` (#223).
- Host includes, extension renderers and transforms, incremental parsing, and the ProseMirror bridge work with the engine's typed 0.2.1 API.

### Improvements

- Built on carve 0.2.1, with its parser, renderer, importer, writer, and lint fixes.

## [0.2.0] - 2026-12-04

### Breaking

- Building the binding now requires Rust 1.89 or newer, matching its engine (#204).
- Port the WASM binding to the Carve 0.2 Rust engine and its JSON call boundary. Parsing, rendering, lint and tree JSON now use the 0.2 option, diagnostic and AST contracts (#200).
- Keep the Markdown, plain text and ANSI writer entry points, now backed by the registered 0.2 writers (#200).

### Improvements

- Default to `rawHtml: false` and the 0.2 URL policy for safe rendering (#200).
- The engine is the carve-rs 0.2 `carve-lang` crate, built without its file-system feature (#201, #210).
- `toCarve`, `format`, `write(tree, 'carve')` and `importDocument(html, 'html')` work against the engine's canonical writer and HTML importer (#201).
- `extensions()` lists every standard extension that the `extensions` and `renderers` options select (#201, #207).
- `parseWithLayout` and `migrateTree` are available (#204).
- Source calls expand `{{ file.crv }}` includes through a synchronous host resolver passed as `includes`, alone or as `{ resolver, file, depth, bytes }`; the engine's include rules, limits and diagnostics apply (#211).
- `selectIncludeRegion`, `parseSnapshot`, `reparse` and `ParserSession` work again on 0.2, and `toHtmlWithRenderers` takes JS renderers and transforms (#212).
- `toProseMirror`, `fromProseMirror`, `fromProseMirrorWithReport` and `proseMirrorToCarve` bind the 0.2 ProseMirror bridge, behind the default `prosemirror` feature (#213).
- `importDocument(source, from, options)` passes import options to the engine, such as the HTML node budget `maxNodes` (#220).
- Document the supported HTML, Markdown, GFM and Djot import formats and the 0.1 importer migration map (#219).

## [0.1.12] - 2026-11-12

Rendering, import and lint follow the published carve-rs 0.1.14 engine and the carve 0.1.14 spec.

### Breaking

- HTML import no longer reads `data-djot-*` roundtrip carriers, `data-djot-src` included; only `data-carve-*` is read (markup-carve/carve#5735, markup-carve/carve-rs#4195).
- Lint configuration and suppression directives accept only `heading-level-skip`, and `lintAccessibility` reports a heading jump under that id; `a11y/heading-jump` is retired (markup-carve/carve#5735, #197).
- `toMarkdownWithOptions` and `astJsonToMarkdown` throw `CarveWriteError` when a roundtrip carrier cannot be spelled (#195).
- Letter and roman ordered-list markers with a dot need two spaces after the marker; HTML import writes that spelling (markup-carve/carve#4828, #192).

### Improvements

- Update to the published carve-rs 0.1.14 engine: one attach rule for `+`, braced table cell alignment (`|={>}`), `***` and native `|=` headers in the canonical writer, and first-line `---` frontmatter that runs to the end of the document without a closer (#192, #195, #197).
- `decisionTrace` and `decisionTraceJsonLines` return the block decision trace, behind a new default `trace` feature (#192).
- `lintCarveWithOptions` takes `captionLookingParagraph` for the opt-in `caption-looking-paragraph` hint (#192).
- Render loss reports name the included `file` and the `includedBy` chain for losses in included content (#192).

**Full Changelog**: https://github.com/markup-carve/carve-wasm/compare/v0.1.11...v0.1.12

## [0.1.11] - 2026-10-25

Task lists carry progress and blocked states through the WASM binding. Rendering and import follow the 0.1.13 engine fixes.

### Fixes

- List items stay open after line comments. Empty link destinations keep literal tabs, and Markdown destinations keep escaped parentheses (#188).
- HTML import preserves header rowspans and empty header alignment. Markdown export reports a dropped title on a fence without a language (#188).

### Improvements

- Progress `[/]` and blocked `[!]` tasks render and round trip; `[_]` is accepted as an open task alias (#188).

**Full Changelog**: https://github.com/markup-carve/carve-wasm/compare/v0.1.10...v0.1.11

## [0.1.10] - 2026-10-24

### Improvements

- Update to the published carve-rs 0.1.12 engine. Table spans, wrapped attributes, and continuation markers follow the latest spec rules. Markdown output reports four new loss codes: `markdown-container-flattened`, `markdown-caption-flattened`, `markdown-attributes-dropped`, and `raw-html-escaped` (#185).

## [0.1.9] - 2026-10-23

### Breaking

- The carve-lang 0.1.11 pin changes how continuation markers, quote-prefixed
  `+`, description separators and fences in nested containers parse, so HTML
  and AST output change for documents using those shapes. `>+ text` is now a
  paragraph. Lint reports new rule ids, among them `unclosed-code-fence`,
  `continuation-marker-refused`, `list-marker-below-content-column`,
  `description-separator-below-content-column`, `ordered-list-split-by-indent`,
  `consumed-key-near-miss` and `region-marker-renders-as-text` (#181).

### Improvements

- `toCarveWithOptions` honors `alignTables` and pads table columns
  (#181, markup-carve/carve#3333).
- `selectIncludeRegion(source, name, mode)` finds a named include region with
  the engine's marker rules, in `carve` or `code` mode (#181).
- An include resolver can refuse a file as `include-non-text` (#181).
- `lintCarveWithOptions` takes `includes` to lint included files through a
  resolver. Every finding carries `file` and `includedBy` (#181).
- Includes can embed a file or region as a code block (#181).
- The rendering-only build is back under 40% of the full package (#177).

## [0.1.8] - 2026-10-18

### Breaking

- The carve-lang 0.1.10 pin moves the AST to contract 1.2: its root carries
  `astVersion`, links carry `resolved`, and comments carry `form`. Older AST
  readers reject the newer contract. Empty link and image destinations now
  render as links and images rather than literal text. Render-loss reports can
  include `table-span-flattened`, `table-header-row-demoted`,
  `table-header-row-hoisted`, and `table-header-cell-demoted` (#178).

### Improvements

- The carve-lang 0.1.10 pin adds CSV and TSV table fences and keeps plain-text
  list continuation blocks at their item's indentation (#178).
- `htmlToCarve` preserves empty link and image destinations as `[x]()` and
  `![x]()`. An HTML figure with an empty image source remains a figure (#178).

## [0.1.7] - 2026-10-14

### Breaking

- The engine is the published `carve-lang` 0.1.9 crate, so the AST follows contract 1.1: a cell joined across lines holds a `cell_wrap` node between its text halves, tables carry `separatorWidths`, and `delim` and `bulletChar` appear only for `)` and `*` (#175, markup-carve/carve-rs#2482).
- New loss codes such as `carrier-attribute-dropped`, `list-style-dropped` and `frontmatter-synthesized`. A check that fails on unknown codes has to list them (#175, markup-carve/carve-rs#2523).
- Image alt text and quoted include paths decode punctuation escapes, so double a literal backslash. The include rename warning's rule id is now `include-id-rename` instead of `include-heading-id-rename` (#170, markup-carve/carve#2772).

### Fixes

- `fromMarkdown` and `markdownToAstJson` throw a JavaScript error on excessive nesting instead of panicking in the engine (#170).
- ProseMirror conversion reports document changes even when a node already reports a loss, and a writer refusal reports that source preservation could not be verified (#170).
- Adjacent alphabetic and Roman ordered lists stay separate through HTML import and formatting, and the article profile keeps denied raw blocks as code (#172).

### Improvements

- `smartTypography` takes carve-js's shape: `"glyph"` or `true` (default), `"source"` or `false`, or `{ quotes: false }` to keep the author's quotes while dashes, ellipses and symbols still resolve (#175).
- Markdown import reports assess construct fidelity, and ordered lists keep a `)` delimiter as `data-delim` (#172).

## [0.1.6] - 2026-10-07

### Breaking

- `lintCarve` and `lintCarveWithOptions` report `start` and `end` in UTF-16 code
  units instead of UTF-8 bytes, so `source.slice(start, end)` selects the span
  the warning is about. The two numbers agree on an ASCII document and differ on
  every other one, so a caller that feeds them to a byte-range API gets a wrong
  answer with no error: check any such call site rather than waiting for a
  report. The `startUtf16` and `endUtf16` fields #159 added to this family are
  gone, having never reached a release and said the same thing as the flipped
  pair; `lintAccessibility` keeps both its codepoint `startOffset` / `endOffset`
  and its `startUtf16` / `endUtf16`, and `parseJson` positions stay codepoints
  because PART 12 §4 pins that for the wire format (#164).

- Edit offsets, include budgets and checked-render limits reject values outside
  `0..4294967295`, fractions and nonfinite values. Checked renderers reject
  nonboolean `strict` values instead of coercing them.
- ProseMirror conversion reports canonical source changes under
  `degraded.document` when no node-level loss was reported.

- `toCarveWithOptions` throws `CarveWriteError` where the canonical writer
  itself refuses a tree, instead of folding that into `ProfileViolationError`.
  The exception carries `reason` (`depth-exceeded` or `source-unspellable`) and
  `nodeType`; a profile violation still arrives as `ProfileViolationError`, so a
  caller switching on `name` needs the second case
  (markup-carve/carve-rs#2333, markup-carve/carve-rs#2326).
- Name lookups compare case exactly: heading cross-references, numbered caption
  and equation references, collapsed references that fall back to heading text,
  and glossary terms. `[getting started][]` no longer resolves to a
  `Getting Started` heading, and two terms differing only in case take two ids
  (markup-carve/carve-rs#2320, markup-carve/carve-rs#2321,
  markup-carve/carve-rs#2325, markup-carve/carve-rs#2327).

- `toHtmlWithReport` reports one `destination-denied` loss for each link,
  autolink or image whose URL scheme the sink denylist blanks. The message names the sink: "Blanked a denied destination scheme" for
  a link or autolink, "Blanked a denied image source" for an image. The HTML is
  unchanged (`href=""` and `src=""` stay as they were), but a `strict` render of
  such a document now throws `RenderLossError`, and a consumer that switches on
  `code` needs a third case beside `raw-format-dropped` and `ruby-flattened`. A
  refused `strict` render's message now reads "render would lose N nodes"
  instead of "render would drop N raw nodes", so code that matches on the
  message needs updating (#151, #156, markup-carve/carve-rs#2243,
  markup-carve/carve-rs#2246, markup-carve/carve#2679, markup-carve/carve#2681).

### Fixes

- A checked render's result and its `RenderLossError` carry `totalsByCode`, how
  many losses each code accounts for across the whole render. `losses` is capped
  by `maximum`, so a consumer that counted codes off that array under-reported
  every code past the cap: 120 losses reported as 100 showed an 80/20 split
  where the truth was 80/40. The field is present even when empty, so it reads
  without a guard (#158).
- `lintAccessibility` carries `startUtf16` and `endUtf16` beside its existing
  offsets. Those index a JavaScript string, which its codepoint pair does not,
  so `source.slice(startOffset, endOffset)` selected the wrong span for any
  document outside ASCII and the right one inside it. The lint family got the
  same pair here and then had its own `start` / `end` flipped instead, which the
  Breaking entry above describes. The
  published declaration for `AccessibilityDiagnostic` claimed byte offsets and
  was wrong; it now says codepoints, and `docs/reference.md` states the unit of
  every offset-bearing API in one table (#159).
- A single pipe carrying row attributes no longer aborts the WASM module.
  `|{.r}`, five bytes, panicked the engine's table check, and a panic reaches a
  JavaScript caller as `unreachable`, which cannot be told apart from an
  invalid document. A differential over the shapes around it found 36 that
  aborted - the bare line, the same line inside a list item, a quote, a colon
  fence, and below a table's rows - on every entry point that parses
  (markup-carve/carve-rs#2341).
- `lintCarve` reports a reference image with no matching definition, under the
  `unresolved-reference-link` rule that already covered reference links and
  with no new rule id (markup-carve/carve-rs#2336).
- HTML round trips settle for all imported corpus examples. Empty definition
  terms are preserved as raw HTML in trusted roundtrip mode or dropped and
  reported in safe imports while keeping definition order.
- Edit offsets are checked before narrowing to WASM's 32-bit size, so an offset
  above `4294967295` cannot wrap around and edit another part of the document.
- Published declarations include `IncludeExpansion`, include options, rendering
  reports and typed renderer options. AST positions are documented as Unicode
  codepoints; edits and source patches use UTF-8 bytes.

- `toCarve` no longer crashes on emphasis inside a link label, keeps the
  parentheses and backslashes of a denied URL scheme so formatting no longer
  changes the destination, and doubles a backslash in a quoted attribute, class
  or title only where the re-parse needs it (markup-carve/carve-rs#2229,
  markup-carve/carve-rs#2248, markup-carve/carve-rs#2224).
- HTML import stops pairing a superscript or subscript opener with a
  reference-shaped tail's bracket, Djot import keeps emphasis, attributes, list
  markers and quotes it previously altered, and the Markdown, plain text and
  ANSI targets keep a list table's grouping label (markup-carve/carve-rs#2225,
  markup-carve/carve-rs#2235, markup-carve/carve-rs#2236).
- An overindented quote marker after a fence on a list item's marker line stays
  item text, a lazy line inside a quoted comment keeps its indentation, and
  link, image and heading references resolve inside line blocks
  (markup-carve/carve-rs#2228, markup-carve/carve-rs#2231,
  markup-carve/carve-rs#2249).
- `lintCarve` reports list over-indentation once per block, and no longer warns
  about an empty footnote or definition body or about list padding before a
  quote (markup-carve/carve-rs#2226, markup-carve/carve-rs#2234).
- `parseJson` reports reference and footnote definition positions in the
  original input, so a CRLF line ending or a leading BOM no longer shifts them
  (markup-carve/carve-rs#2239).
- Every render target enforces the depth ceiling in citation definitions,
  extension summaries and captions (markup-carve/carve-rs#2242).
- Tables keep multiple bodies, intermediate body headers, empty bodies and
  per-body row-header counts through `parseJson`, `toCarve` and `toHtml`, and
  decimal column widths keep their precision. HTML import keeps every empty
  `<tbody>` as a body boundary, writes an explicit `<thead>`/`<tbody>`/`<tfoot>`
  grouping as row counts instead of reporting it unspellable, keeps the table's
  ID and classes, and still reports dropped table attributes when every row is
  blank (markup-carve/carve-rs#2273, markup-carve/carve-rs#2274,
  markup-carve/carve-rs#2275, markup-carve/carve-rs#2278,
  markup-carve/carve-rs#2279).
- A named colon fence with invalid opener metadata stays a container with its
  children parsed, and `lintCarve` reports `fence-title-syntax`, where the
  fence used to reach the page as text (markup-carve/carve-rs#2260).
- References resolve in authored AST children such as ruby content, short
  captions and figure images, literal definitions inside verse are kept, and an
  indented comment closer ends the comment inside a colon fence
  (markup-carve/carve-rs#2253, markup-carve/carve-rs#2256).
- Citations skip an invalid `@` in prefix text, honor backslash escapes before
  `@` and the suppress-author `-`, and keep `[@a , p. 4]` literal as the other
  engines do (markup-carve/carve-rs#2267).

### Improvements

- The npm tarball includes Node, browser `/web` and rendering-only `/render`
  entries, plus `/offsets` conversion helpers and a module worker example.
  The full entries share one WASM payload.
- `ParserSession` retains parsing state, reports parsed bytes and reuses
  unchanged plain paragraphs. Invalid edits leave its document unchanged.
- Release checks install the tarball, compile a TypeScript consumer, test Node
  ESM and CommonJS, and exercise Vite bundles and workers in Chromium, Firefox
  and WebKit. Benchmarks measure startup, rendering, edits, size and memory.

- `lintCarve` reports `broken-fragment-link` for a `[text](#id)` link, inline or
  through a reference definition, whose fragment matches no id in the rendered
  document. A case-only near miss names the real id; `#`, `#top`, cross-file
  links and URLs with a fragment are not reported. A cross-reference whose id
  exists on an element it cannot reach names that element kind
  (markup-carve/carve-rs#2300, markup-carve/carve#2497).
- `expandIncludes` selects a block by its explicit id, not only a heading
  section: `{{ other.crv #para }}` resolves to the paragraph carrying
  `{#para}`, where it used to warn `include-section`. Includes also rename
  colliding explicit ids, and references written in the same inclusion follow
  the rename (markup-carve/carve-rs#2311, markup-carve/carve#2727,
  markup-carve/carve#2729).
- The embedded engine is the published `carve-lang` 0.1.8 crate, up from 0.1.7,
  and renders every one of the 2225 corpus documents the pinned spec declares
  byte-identically (markup-carve/carve-rs#2252, markup-carve/carve-rs#2295).
- Parsing and HTML rendering allocate and rescan far less: nested colon
  bodies, quoted fences, list markers, citations, reference definitions,
  heading IDs and nested quotes each stop re-reading what an enclosing level
  already scanned, and plain Unicode paragraphs take the fast source-to-HTML
  path (markup-carve/carve-rs#2240, markup-carve/carve-rs#2241,
  markup-carve/carve-rs#2257, markup-carve/carve-rs#2263,
  markup-carve/carve-rs#2266, markup-carve/carve-rs#2268,
  markup-carve/carve-rs#2272, markup-carve/carve-rs#2277,
  markup-carve/carve-rs#2280, markup-carve/carve-rs#2281,
  markup-carve/carve-rs#2282, markup-carve/carve-rs#2283,
  markup-carve/carve-rs#2285, markup-carve/carve-rs#2286,
  markup-carve/carve-rs#2291).

## [0.1.5] - 2026-09-29

### Changed

- **Breaking for a `parseJson` consumer:** a footnote reference node spells its
  target as `label`, where it spelled it `id`. PART 12 section 25 settles that
  name on the definition, and every node also carries `attrs.id` for an authored
  `{#x}`, so the old name stood for two unrelated values on one object.
  `attrs.id` is untouched (markup-carve/carve-rs#1853).
- **Breaking for a `parseJson` consumer:** a code block's `content` is the
  literal payload text, so `a`, `a\n` and `a\n\n` stay distinct on the wire
  where they collapsed to one shape, and an empty fence holds no newline.
  Rendered HTML is unchanged (markup-carve/carve-rs#2191,
  markup-carve/carve-rs#2195).
- **Breaking for a `toMarkdown` consumer:** the Markdown target follows PART 11
  section 11 for a GFM reader. A heading takes no `{#id}` suffix, and a resolved
  cross-reference is written with the heading's GFM slug, so
  `lowercaseHeadingIds` no longer changes that anchor - the slug is the one a GFM
  reader computes for itself. `toHtml` still answers to the option
  (markup-carve/carve-rs#2014).

### Fixes

- `htmlToCarve` and `htmlToAst` no longer hand back a denied-scheme destination
  from `safe` mode. The published 0.1.4 imports
  `<a href="javascript:alert(1)">x</a>` as a live link and reports no
  diagnostic; the destination is now dropped, the content kept, and one
  `attribute-dropped` row names what went. `carve-lang` 0.1.7 carries the rule,
  so the stand-in copy this wrapper held goes with the bump (#145, #148).
- A render error encodes the report's fields directly instead of building an
  engine result for the encoder to read four fields off. A field added upstream
  no longer stops this wrapper compiling at the pin bump rather than at the
  change that caused it (#147).

### Improvements

- The embedded engine is `carve-lang` 0.1.7, up from 0.1.6, and renders every one
  of the 2134 corpus documents the pinned spec declares byte-identically. A
  non-breaking space reaches the ProseMirror bridge as its own
  `degraded:non_breaking_space` row rather than folded into the smart-punctuation
  one (#149).
- The embedded engine is the published `carve-lang` crate at an exact version
  rather than the same commit fetched from git, so a build resolves through
  crates.io and the corpus gate resolves the spec through the matching carve-rs
  release tag, which it now refuses unless that tag's `Cargo.toml` declares the
  pinned version (#136, #143).

## [0.1.4] - 2026-09-19

### Added

- `astJsonToMarkdown`, `astJsonToPlainText` and `astJsonToAnsi` render an
  AST-JSON document to those targets directly. Each takes the same options
  object the source-taking entry points read, and runs the profile filter and
  the `before_render` hooks. Definition ordering follows the tree, so a tree
  without spans prints them in label order. Behind `ast-json` and
  `other-renderers`, the pair `astJsonToCarve` already sits behind.
  markup-carve/carve-wasm#130

- Version 2 importer-fidelity reports for HTML and Markdown, plus additive
  `migrateDjot` and `migrateBbcode` entry points that retain the legacy string
  converter APIs.
- `mentionUrl` and `tagUrl` on the render options object, the engine's URL
  templates for `@mention` and `#tag`. Without them both render as inert spans,
  where carve-js links them (#72, #97).
- `applyProfile`, which runs a profile over an AST-JSON document and returns the
  filtered tree alongside what the filter degraded or stripped. The HTML path
  discards that (#100).
- The ProseMirror bridge, `toProseMirror` and `fromProseMirror`, reporting per
  node type what the editor model could not hold (#101).
- `toHtmlWithRenderers`, taking `renderers.math` for `mode: 'static'` and
  returning `{ html, rendererErrors }`. Static output carries no client scripts,
  so a formula has to be typeset while the HTML is written (#106).
- `toMarkdownWithOptions`, `toPlainTextWithOptions`, `toAnsiWithOptions`,
  `toCarveWithOptions` and `parseJsonWithOptions`. The options object reached
  HTML only, so a host had no way to hold an untrusted document to a `profile`
  on any other target (#108).
- `lintCarveWithOptions`, `lintAccessibility`, `stampCarve`, `sanitizeSvg`,
  `parseLocator`, `parseSourceLayoutJson` and `markdownToAstJson` - engine
  capability that had no binding (#109).
- `renderers.diagrams` on that same call, keyed by the fence's css class, each
  value the `(source) => html` callback `renderers.math` takes. A failure joins
  `rendererErrors` with `renderer` naming the class. Reading the key threw
  before, while its shape was undecided (#105, #120).
- `expandIncludes`, resolving `{{ path }}` directives through a host resolver
  and handing back the expanded tree as AST JSON. The resolver is SYNCHRONOUS,
  so a browser resolving over the network cannot use it, and an async one lands
  in `resolverErrors` rather than being swallowed. `maxBytes`, `maxDepth`,
  `maxResolverCalls` and `maxWarnings` are exposed with their defaults
  (#115, #121).
- `parseSnapshot` and `reparse`, each returning `{ source, document,
  sourceLayout, changedSource, reusedPreviousTree }` as one JSON string. The
  change offsets are UTF-8 BYTES, which is what `parseJson` positions and
  `createSourcePatch` ranges already mean, so a host counting UTF-16 code units
  converts first and a range splitting a character is refused (#111, #122).
- `createAstPatch`, `applyAstPatch`, `createReversibleAstPatch` and
  `applyReversibleAstPatch`, with trees and patches both crossing as JSON
  strings. Replaying a reversible patch onto a tree whose fingerprint is not the
  one it was made against throws, so an undo cannot land on a document that has
  moved on (#112, #125).
- `mergeAst`, taking an optional synchronous `options.resolve`. A conflict is a
  value, `{ ok: false, ast: null, conflicts }`, rather than an exception, under
  the three reason names carve-js uses. An async resolver is reported in
  `resolverErrors` and its conflict left unresolved (#113, #126).
- `htmlToAst`, returning the tree in the `{ value, report }` shape `htmlToCarve`
  already hands back. The two reports differ: a loss only the writer takes is
  absent here, so a `<figure>` wrapping a table reports `structure-unspellable`
  from `htmlToCarve` and not from this (#114, #127).

### Changed

- Pinned the Rust engine to its importer-fidelity v2 implementation. Markdown
  and the new report-returning Djot/BBCode APIs fail closed when fidelity is
  not yet assessed at construct level.
- A substitution node carries `old` and `new`, each an array of inline nodes,
  where it carried the strings `oldText` and `newText`. A host reading an
  AST-JSON tree for substitutions walks the halves instead of reading them
  (markup-carve/carve-rs#1756). Breaking for that host; nothing else in the tree moved.
- Advances the embedded carve-rs revision to released 0.1.6 (`d7837249`, from
  `9a0c421d`). The Markdown and Carve writers escape more of what would reopen a
  construct on the way back in: a literal tilde, an underscore pair the line
  would pair, a leading hash, a heading's trailing hash run, a caret before a
  bracket node, and the colon of a trailing `:name` (markup-carve/carve-rs#1641,
  markup-carve/carve-rs#1653, markup-carve/carve-rs#1681, markup-carve/carve-rs#1687, markup-carve/carve-rs#1713, markup-carve/carve-rs#1728).
  Parsing tightens around braced inlines, forced closers, escaped markers,
  adjacent links, blank table rows and a code span's closer (markup-carve/carve-rs#1638,
  markup-carve/carve-rs#1673, markup-carve/carve-rs#1675, markup-carve/carve-rs#1677, markup-carve/carve-rs#1684, markup-carve/carve-rs#1727,
  markup-carve/carve-rs#1745, markup-carve/carve-rs#1749, markup-carve/carve-rs#1753). A frontmatter block now survives
  the ProseMirror bridge as written (markup-carve/carve-rs#1695), and the bridge reports what
  a mention loses rather than dropping it silently (markup-carve/carve-rs#1760,
  markup-carve/carve-rs#1764, markup-carve/carve-rs#1766, markup-carve/carve-rs#1770, markup-carve/carve-rs#1773). HTML output over
  the spec corpus is unchanged: 1740/1740 documents byte-identical.

## [0.1.3] - 2026-09-08

### Added

- Source-preserving patch creation, canonical-format preview, and safe
  application through `createSourcePatch`, `toCarvePatch`, and
  `applySourcePatch`, over the shared Rust engine wire contract.

### Fixed

- Advances the embedded carve-rs revision to released 0.1.5 (`56cb3536`, from
  `da45f9d2`). A lone `|` line no longer panics, closing an unauthenticated
  one-byte denial of service for an embedder rendering untrusted Carve
  (markup-carve/carve#1554). The same range also brings parse-parity fixes it carries:
  comment leaf spans, emptied definition descriptions, footnote nesting, a
  nested item's leading fence, and all-blank and lone-pipe table rows. Measured
  through the built artifact: 1685/1685 corpus documents byte-identical at the
  spec commit this engine pins.


## [0.1.2] - 2026-09-04

### Added

- `rawHtml` on the `toHtmlWithOptions` object: `false` renders an explicit
  passthrough - the `=html` block and the `` `…`{=html} `` span - as escaped
  text. The switch carve-js spells `allowRawHtml`, and the one a host needs to
  render a document it did not author (#70, #71).
- `profile` (`full` / `article` / `comment` / `minimal`) and `profileBaseHost`,
  for the rest of that story: input length, denied constructs, link policy. A
  rejected document THROWS an `Error` named `ProfileViolationError` carrying
  `violations`, where the engine's infallible entry point would have returned an
  empty string (#73, #77).
- `mode`, `sourceLine`, `positions`, `labels`, `smartTypography`,
  `lowercaseHeadingIds` and `asciiHeadingIds` on the same object, closing the
  gap to the options carve-rb already passed (#74, #75, #77).
- `astJsonToHtml` and `astJsonToCarve`, which take an AST-JSON document back in.
  `parseJson` could write a tree out and nothing could render or save an edited
  one (#76, #78).
- `lintCarve`, `readStamp`, `needsReview`, `fromDjot` and `fromBbcode` - engine
  capabilities that had no binding at all (#76, #78).
- Optional capability features and a rendering-only web build profile. The
  full API remains enabled by default; `--no-default-features` keeps the HTML
  renderers used by the Playground while cutting the measured gzip payload
  roughly in half (#67).

### Changed

- Advances the embedded carve-rs revision to `da45f9d2`, matching the current
  carve-rb floor. Djot migration now preserves table continuations
  (markup-carve/carve-rs#1478), empty external-link targets are omitted (markup-carve/carve-rs#1479),
  titled media emits one title attribute (markup-carve/carve-rs#1481), authored task states
  survive format cycles and extended states name themselves in HTML
  (markup-carve/carve-rs#1485, markup-carve/carve-rs#1486), and a colon followed by a space and a tab no
  longer opens a description (markup-carve/carve-rs#1488).

## [0.1.1] - 2026-08-27

### Added

- Checked `to*WithReport` exports for every render target (markup-carve/carve#1728), with bounded positioned losses and strict refusal.
- Shared `fromHtml` and `fromMarkdown` migration entry points with reports.
- `toMarkdown`, `toPlainText`, `toAnsi`, and `toCarve`, completing the core
  carve-rs render-target surface exposed by the WASM package.

### Changed

- Advances the embedded carve-rs revision from `9cf16d05` to released 0.1.4
  (`2e9c43f2`), matching the current sibling binding floor. Documents that used to come
  back rendering differently through the HTML importer now survive it: a task
  item comes back a task item rather than as the checkbox HTML that rendered it
  (markup-carve/carve-rs#1366, markup-carve/carve-rs#1364, markup-carve/carve-rs#1374), and a grouping label keeps its
  div fence (markup-carve/carve-rs#1322). Attached list-marker attributes are now
  layout-transparent, so item bodies use the bare marker's content column
  (markup-carve/carve#1701). Measured through the built artifact: 1394/1394
  corpus documents byte-identical at the spec commit this engine pins.
- Embeds carve-rs at `9cf16d05` instead of `9705274c`, 105 commits later and 32 past the revision carve-rb embeds, so the two bindings of this engine no longer render the same document differently (#51, #56). On top of what `85514c6b` already carried - rendered elements saying what they are called (PART 9 §16a), `<thead>` and `<tfoot>` writing one row per line, a table cell's marker run ending at a space - this run is mostly the HTML importer: a deletion, a math span and a div's content survive an import, an import rebuilds the container the renderer wrote and takes the labels map the HTML was rendered with, and a container's span ends where its markup does. Measured through the built artifact: 1371/1371 mandatory corpus documents byte-identical at the spec commit this engine pins.

### Added

- `toMarkdown`, `toPlainText`, `toAnsi` and `toCarve`, so every core render
  target the embedded engine already understood is reachable from JavaScript
  (#54). `toHtml` and the AST entry points are unchanged, and no rebuild and no
  engine bump is involved: the flags were inside the shipped artifact and had no
  binding.
- `scripts/check-engine-floor.py`, run by CI, fails when the engine pin falls behind the revision carve-rb embeds. The age check passes on a pin bumped inside its window however far behind a sibling it is, and the corpus gate is aimed at the spec commit the pinned engine pins, so an old pin and an old spec stay green together - which is how this pin got 28 commits behind (#51).

## [0.1.0] - 2026-08-18

First release. Nothing has been published to npm before this, so there is no
version a reader can be upgrading from.

- WebAssembly bindings for the Carve parser and HTML renderer: `toHtml`, the
  extension surface, the `sections` option, the static render mode, and the
  parsed AST.
- Embeds carve-rs at `9705274c` (crate version `0.1.3`, 33 commits past the
  `0.1.3` tag), which includes the PART 9 §25 fix where a list-valued URL
  attribute is probed at every candidate rather than at its head -
  `srcset="safe.png 1x, javascript:alert(1) 2x"` used to pass on its second
  entry.
- The publish is gated: `.github/workflows/release.yml` runs
  `scripts/verify-release-artifact.mjs` against the packed npm tarball and the
  publish job declares that gate in `needs:`, so a tarball that renders the spec
  corpus differently cannot reach the registry.

[Unreleased]: https://github.com/markup-carve/carve-wasm/compare/v0.1.10...HEAD
[0.1.10]: https://github.com/markup-carve/carve-wasm/compare/v0.1.9...v0.1.10
[0.1.9]: https://github.com/markup-carve/carve-wasm/compare/v0.1.8...v0.1.9
[0.1.8]: https://github.com/markup-carve/carve-wasm/compare/v0.1.7...v0.1.8
[0.1.7]: https://github.com/markup-carve/carve-wasm/compare/v0.1.6...v0.1.7
[0.1.6]: https://github.com/markup-carve/carve-wasm/compare/v0.1.5...v0.1.6
[0.1.5]: https://github.com/markup-carve/carve-wasm/compare/v0.1.4...v0.1.5
[0.1.4]: https://github.com/markup-carve/carve-wasm/compare/v0.1.3...v0.1.4
[0.1.3]: https://github.com/markup-carve/carve-wasm/compare/v0.1.2...v0.1.3
[0.1.2]: https://github.com/markup-carve/carve-wasm/compare/v0.1.1...v0.1.2
[0.1.1]: https://github.com/markup-carve/carve-wasm/compare/v0.1.0...v0.1.1
[0.1.0]: https://github.com/markup-carve/carve-wasm/releases/tag/v0.1.0
