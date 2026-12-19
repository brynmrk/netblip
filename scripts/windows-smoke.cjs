const assert = require('node:assert/strict')
const path = require('node:path')
const fs = require('node:fs')
const os = require('node:os')
const { spawnSync } = require('node:child_process')

assert.equal(process.platform, 'win32')
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'netblip smoke '))
try {
	const script = path.join(dir, 'echo args.cjs')
	fs.writeFileSync(script, 'console.log(JSON.stringify(process.argv.slice(2)))')
	const args = ['space separated', 'quote"inside', 'amp&ersand', 'trailing\\']
	const result = spawnSync(process.execPath, [script, ...args], { encoding: 'utf8', timeout: 10000 })
	assert.ifError(result.error)
	assert.equal(result.status, 0, result.stderr)
	assert.deepEqual(JSON.parse(result.stdout), args)

	const shim = path.join(dir, 'smoke.cmd')
	fs.writeFileSync(shim, '@echo off\r\necho netblip-smoke\r\n')
	const batch = spawnSync('cmd.exe', ['/d', '/c', 'smoke.cmd'], { cwd: dir, encoding: 'utf8', timeout: 10000 })
	assert.ifError(batch.error)
	assert.equal(batch.status, 0, batch.stderr)
	assert.equal(batch.stdout.trim(), 'netblip-smoke')

	const cli = spawnSync(process.execPath, [path.resolve(__dirname, '../bin/cli.js'), '--help'], {
		encoding: 'utf8', timeout: 10000, cwd: dir,
	})
	assert.ifError(cli.error)
	assert.equal(cli.status, 0, cli.stderr)
	assert.match(cli.stdout, /Usage:/)
} finally {
	fs.rmSync(dir, { recursive: true, force: true })
}
