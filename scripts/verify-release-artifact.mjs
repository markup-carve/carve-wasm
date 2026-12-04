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

// A package `files` omission must fail even if npm quietly leaves it out of
// meta.files. Require the complete built payload, including browser entries.
const payload = (directory, prefix = '') => readdirSync(directory, { withFileTypes: true })
  .flatMap((entry) => {
    const path = join(prefix, entry.name)
    return entry.isDirectory() ? payload(join(directory, entry.name), path) : [path]
  })
const builtFiles = payload(pkgDir)
if (builtFiles.length < 20) die(`the built package has only ${builtFiles.length} files`)
for (const file of builtFiles) {
  const shippedFile = join(unpacked, file)
  if (!existsSync(shippedFile) || !readFileSync(join(pkgDir, file)).equals(readFileSync(shippedFile))) {
    die(`${file} is missing or differs between the built package and the npm tarball`)
  }
}
const require = createRequire(import.meta.url)
const wasm = require(join(unpacked, 'node', 'carve_wasm.js'))
if (!wasm.render('# Release').includes('<h1>Release</h1>') || wasm.parse('# Release').type !== 'document') {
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
if (!installed.render('# Release').includes('<h1>Release</h1>') ||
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
