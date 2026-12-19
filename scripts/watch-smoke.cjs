const assert = require('node:assert/strict')
const { spawn } = require('node:child_process')
const { mkdtempSync, writeFileSync, rmSync } = require('node:fs')
const { tmpdir } = require('node:os')
const { join } = require('node:path')

const dir = mkdtempSync(join(tmpdir(), 'netblip-watch-'))
const fixture = join(dir, 'watch.test.cjs')
const source = name => "require('node:test').test('" + name + "', () => {})\n"
writeFileSync(fixture, source('watch-initial'))
const child = spawn(process.execPath, ['--test', '--watch', '--test-reporter=tap', fixture], {
  cwd: dir, stdio: ['ignore', 'pipe', 'pipe'],
})
let output = ''
let changed = false
let passed = false
const timer = setTimeout(() => {
  console.error('Watch smoke timed out:', output)
  process.exitCode = 1
  child.kill()
}, 30000)
child.stdout.on('data', chunk => {
  output += chunk
  if (!changed && /ok \d+ - watch-initial/.test(output)) {
    changed = true
    setTimeout(() => writeFileSync(fixture, source('watch-rerun')), 500)
  }
  if (/ok \d+ - watch-rerun/.test(output)) {
    passed = true
    child.kill()
  }
})
child.stderr.on('data', chunk => process.stderr.write(chunk))
child.on('error', error => { console.error(error); process.exitCode = 1 })
child.on('close', () => {
  clearTimeout(timer)
  rmSync(dir, { recursive: true, force: true })
  assert.ok(passed, 'Watch mode must pass initial test and rerun after file change')
  console.log('Watch smoke passed: initial execution and file-change rerun')
})
