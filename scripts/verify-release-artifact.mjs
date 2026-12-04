// Verify the 0.2 package bytes that the release workflow will publish.
// A fresh checkout is required so no previous tarball can enter this gate.
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(fileURLToPath(new URL('..', import.meta.url)))
const pkgDir = join(root, 'pkg')
const workDir = resolve(process.env.CARVE_RELEASE_ARTIFACT_DIR || join(root, 'release-artifact'))
const unpacked = join(workDir, 'package')

const die = (message) => {
  console.error(`release gate: ${message}`)
  process.exit(1)
}
const run = (command, args, options = {}) =>
  execFileSync(command, args, { encoding: 'utf8', stdio: 'pipe', ...options })

if (!process.env.CARVE_V2_EXAMPLES || !existsSync(process.env.CARVE_V2_EXAMPLES)) {
  die('CARVE_V2_EXAMPLES must name the published engine conformance examples.json')
}
if (!existsSync(pkgDir) || !statSync(pkgDir).isDirectory()) {
  die(`no build at ${pkgDir}. Run the release build before this gate.`)
}
if (existsSync(workDir)) die(`${workDir} already exists; use a fresh checkout for this release gate`)
mkdirSync(workDir, { recursive: true })

let packed
try {
  packed = JSON.parse(run('npm', ['pack', '--json', '--pack-destination', workDir], { cwd: pkgDir }))
} catch (error) {
  die(`npm pack failed in ${pkgDir}: ${error.stderr || error.message}`)
}
const [meta] = Array.isArray(packed) ? packed : Object.values(packed)
const tarball = join(workDir, meta.filename)
const digest = createHash('sha256').update(readFileSync(tarball)).digest('hex')
console.log(`release gate: packed ${meta.name}@${meta.version} as ${meta.filename}`)
console.log(`release gate: sha256 ${digest}`)
console.log(`release gate: ${meta.entryCount} file(s), ${meta.unpackedSize} bytes unpacked`)
run('tar', ['-xzf', tarball, '-C', workDir])
if (!existsSync(unpacked)) die(`the tarball did not unpack to ${unpacked}`)

const shipped = new Set(readdirSync(unpacked))
const required = ['package.json', 'carve_wasm.js', 'carve_wasm_bg.js', 'carve_wasm_bg.wasm', 'carve_wasm.d.ts', 'node', 'web', 'render', 'examples']
const nested = ['examples/offsets.mjs', 'examples/offsets.d.ts', 'render/carve_wasm_bg.wasm']
const absent = [...required.filter((name) => !shipped.has(name)), ...nested.filter(name => !existsSync(join(unpacked, name)))]
if (absent.length) die(`the tarball is missing ${absent.join(', ')}`)

// The current 0.2 tests load pkg/ directly. Every shipped file must equal
// its tested source byte for byte before those tests can certify the tarball.
for (const file of meta.files) {
  const built = join(pkgDir, file.path)
  const shippedFile = join(unpacked, file.path)
  if (!existsSync(built) || !existsSync(shippedFile) ||
      !readFileSync(built).equals(readFileSync(shippedFile))) {
    die(`${file.path} differs between the built package and the npm tarball`)
  }
}
const require = createRequire(import.meta.url)
const wasm = require(join(unpacked, 'node', 'carve_wasm.js'))
if (wasm.render('# Release') !== '<h1>Release</h1>' || wasm.parse('# Release').type !== 'document') {
  die('the unpacked Node package did not render and parse the release smoke input')
}
// Install the exact tarball into an empty consumer directory. Exercise package
// name exports and declarations; direct file imports cannot catch those gaps.
const consumer = join(workDir, 'consumer')
mkdirSync(consumer)
run('npm', ['install', '--prefix', consumer, '--ignore-scripts', '--no-audit', '--no-fund', tarball])
const installedRequire = createRequire(join(consumer, 'check.cjs'))
const installed = installedRequire('@markup-carve/carve-wasm')
const installedNode = installedRequire('@markup-carve/carve-wasm/node')
if (installed.render('# Release') !== '<h1>Release</h1>' ||
    installedNode.render('# Release') !== installed.render('# Release')) {
  die('the installed package name or Node export does not render')
}
writeFileSync(join(consumer, 'check.ts'),
  "import { render, parse } from '@markup-carve/carve-wasm';\n" +
  "const html: string = render('# Release');\n" +
  "const tree = parse('# Release');\n" +
  "console.log(html, tree.type);\n")
try {
  run(join(root, 'node_modules', '.bin', 'tsc'),
    ['--noEmit', '--module', 'NodeNext', '--moduleResolution', 'NodeNext',
      '--target', 'ES2022', '--skipLibCheck', join(consumer, 'check.ts')])
} catch (error) {
  die(`the installed package declarations do not typecheck: ${error.stdout || error.message}`)
}
for (const args of [['test'], ['run', 'test:conformance']]) {
  console.log(`release gate: npm ${args.join(' ')}`)
  try {
    process.stdout.write(run('npm', args, { cwd: root, env: process.env, maxBuffer: 8 * 1024 * 1024 }))
  } catch (error) {
    if (error.stdout) process.stdout.write(error.stdout)
    die(`npm ${args.join(' ')} failed against the packed bytes`)
  }
}
console.log('release gate: the packed 0.2 artifact passes')
