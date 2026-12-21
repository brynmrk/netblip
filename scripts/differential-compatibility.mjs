// Compare separately installed artifacts, never the checkout's runtime.
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { createHash } from 'node:crypto'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { mkdtemp, mkdir, readFile, writeFile, copyFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { publishedVersion, publishedIntegrity } from './published-baseline.mjs'

const exec = promisify(execFile)
const root = fileURLToPath(new URL('../', import.meta.url))
const workspace = await mkdtemp(join(tmpdir(), 'netblip-differential-'))
const npmCli = process.env.npm_execpath
const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^(NETBLIP_|NODE_OPTIONS$|NODE_PATH$|NPM_CONFIG_|COMPAT_)/i.test(key)))
Object.assign(env, { HOME: workspace, USERPROFILE: workspace, npm_config_cache: join(workspace, 'npm-cache'), npm_config_userconfig: join(workspace, 'empty.npmrc'), npm_config_globalconfig: join(workspace, 'global.npmrc') })
const sockets = new Set()
const server = createServer((req, res) => {
	if (!['/upload', '/stall-upload'].includes(req.url) || req.method !== 'POST') return res.writeHead(404).end()
	req.resume()
	if (req.url === '/upload') req.on('end', () => res.end('ok'))
})
server.on('connection', socket => {
	sockets.add(socket)
	socket.once('close', () => sockets.delete(socket))
})
function npm(args, cwd) {
	return exec(process.execPath, [npmCli, ...args], { cwd, env, timeout: 90000, maxBuffer: 8 * 1024 * 1024 })
}
async function install(label, published) {
	const dir = join(workspace, label)
	await mkdir(dir)
	const { stdout } = await npm(['pack', '--json', '--ignore-scripts', '--pack-destination', dir, ...(published ? ['netblip@' + publishedVersion, '--registry=https://registry.npmjs.org'] : [])], root)
	const [archive] = JSON.parse(stdout)
	const tarball = join(dir, archive.filename)
	const integrity = 'sha512-' + createHash('sha512').update(await readFile(tarball)).digest('base64')
	if (published) assert.equal(integrity, publishedIntegrity, 'Pinned registry tarball integrity')
	await writeFile(join(dir, 'package.json'), JSON.stringify({ name: 'compatibility-' + label, private: true, type: 'module' }))
	await npm(['install', '--offline', '--ignore-scripts', '--no-audit', '--no-fund', '--save-exact', tarball], dir)
	const installed = join(dir, 'node_modules', 'netblip')
	const pkg = JSON.parse(await readFile(join(installed, 'package.json'), 'utf8'))
	const lock = JSON.parse(await readFile(join(dir, 'package-lock.json'), 'utf8'))
	assert.equal(pkg.name, 'netblip')
	assert.equal(pkg.version, published ? publishedVersion : JSON.parse(await readFile(join(root, 'package.json'), 'utf8')).version)
	assert.equal(lock.packages['node_modules/netblip'].integrity, integrity)
	assert.deepEqual(pkg.exports, { '.': { types: './src/index.d.ts', default: './src/index.js' } })
	assert.deepEqual(pkg.dependencies ?? {}, {})
	for (const file of ['compatibility-transport.cjs', 'compatibility-observations.mjs']) await copyFile(join(root, 'scripts', file), join(dir, file))
	return { dir, installed }
}
function childEnv(dir, base, extra = {}) {
	return { ...env, HOME: dir, USERPROFILE: dir, COMPAT_BASE: base, ...extra }
}
async function observe(consumer, base, args = []) {
	const { stdout } = await exec(process.execPath, ['--require', join(consumer.dir, 'compatibility-transport.cjs'), join(consumer.dir, 'compatibility-observations.mjs'), ...args], { cwd: consumer.dir, env: childEnv(consumer.dir, base), timeout: 30000, maxBuffer: 4 * 1024 * 1024 })
	return JSON.parse(stdout.trim())
}
function compare(label, actual, expected) {
	assert.deepEqual(actual, expected, 'Differential compatibility: ' + label)
}
function historyShape(rows) {
	return rows.map(row => {
		for (const key of ['download', 'upload']) assert.ok(Number.isFinite(row[key]) && row[key] >= 0)
		assert.ok(Number.isFinite(row.latency.avg) && row.latency.avg >= 0)
		assert.equal(new Date(row.timestamp).toISOString(), row.timestamp)
		return { keys: Object.keys(row).sort(), unit: row.unit, provider: row.provider, ...(row.methodology ? { methodology: row.methodology } : {}), ...(row.quality ? { quality: { keys: Object.keys(row.quality).sort(), version: row.quality.version, unit: row.quality.unit, probeEndpoint: row.quality.probeEndpoint, probeMethod: row.quality.probeMethod } } : {}) }
	})
}
async function cliObservations(consumer, base) {
	const { dir, installed } = consumer
	const output = {}
	const configPath = join(dir, 'cli-config.json')
	const historyPath = join(dir, 'cli-history.json')
	const tracePath = join(dir, 'cli-trace.json')
	const config = { provider: 'cloudflare', latencyUrl: base + '/latency', downloadUrl: base + '/download', uploadUrl: base + '/upload', latencySamples: 3, uploadSizeMB: 1 / 1024, historyFile: historyPath }
	await rm(join(dir, '.netblip', 'fast-token-cache.json'), { force: true })
	await rm(historyPath, { force: true })
	async function cli(name, args, expectedCode = 0, extra = {}, overrides = {}) {
		await writeFile(configPath, JSON.stringify({ ...config, ...overrides }))
		await rm(tracePath, { force: true })
		let code = 0, stdout, stderr
		try {
			({ stdout, stderr } = await exec(process.execPath, ['--require', join(dir, 'compatibility-transport.cjs'), join(installed, 'bin', 'cli.js'), ...args], { cwd: dir, env: childEnv(dir, base, { NETBLIP_CONFIG: configPath, COMPAT_TRACE: tracePath, ...extra }), timeout: 15000, maxBuffer: 1024 * 1024 }))
		} catch (error) {
			assert.equal(typeof error.code, 'number', name + ': abnormal child termination')
			code = error.code
			;({ stdout, stderr } = error)
		}
		assert.equal(code, expectedCode, name + ': ' + stderr)
		const trace = JSON.parse(await readFile(tracePath, 'utf8'))
		assert.deepEqual(trace.unexpected, [], name)
		// Human prose is not a byte-for-byte machine interface. Check only
		// supported semantic outcomes, existing tested markers and exit codes.
		const markers = {
			help: /Usage:/.test(stdout), history: /history & trends/.test(stdout), empty: /No history yet/.test(stdout),
			download: /Download\s*:/.test(stdout), upload: /Upload\s*:/.test(stdout), latency: /Latency\s*:/.test(stdout),
			quality: /Connection quality/.test(stdout), alert: /ALERT: Download/.test(stdout), stopped: /Watch mode stopped after 1 run\b/.test(stdout),
		}
		output[name] = { code, markers, requestMethods: [...new Set(trace.observations.map(r => r.method))].sort() }
		if (expectedCode === 1 && name !== 'measurement-failure') assert.ok(/Invalid configuration|Saving history requires|--only cannot be combined/.test(stderr), name + ': ' + stderr)
		return { stdout, trace, markers }
	}
	const help = await cli('help', ['--help'])
	for (const flag of ['--adaptive', '--measurement-mode', '--duration-ms', '--warmup-duration-ms', '--max-download-bytes', '--max-upload-bytes', '--max-upload-probe-bytes', '--connection-quality', '--no-connection-quality', '--quality-interval-ms', '--quality-probe-timeout-ms', '--quality-max-probes', '--provider', '--only', '--save', '--history', '--clear', '--watch', '--alert-below', '--help']) assert.ok(help.stdout.includes(flag), flag)
	await cli('help-alias', ['-h'])
	await cli('clear-missing', ['--clear'])
	await assert.rejects(readFile(historyPath), { code: 'ENOENT' })
	await cli('history-empty', ['--history'])
	const one = await cli('default', [])
	assert.ok(one.markers.download && one.markers.upload && one.markers.latency && !one.markers.quality)
	await assert.rejects(readFile(historyPath), { code: 'ENOENT' })
	const partial = await cli('partial', ['--provider', 'cloudflare', '--only', 'upload, latency'])
	assert.ok(partial.markers.upload && partial.markers.latency && !partial.markers.download)
	const fast = await cli('provider-fast', ['--provider', 'fast', '--only', 'latency'], 0, { NETBLIP_PROVIDER: 'cloudflare' })
	assert.ok(fast.trace.observations.some(x => x.url === 'https://fast.com/'))
	const cliLayer = await cli('cli-overrides-env-file', ['--provider', 'cloudflare', '--only', 'latency'], 0, { NETBLIP_PROVIDER: 'fast', NETBLIP_LATENCY_SAMPLES: '4' }, { provider: 'fast', latencySamples: 2 })
	assert.equal(cliLayer.trace.observations.length, 4)
	assert.ok(cliLayer.trace.observations.every(x => x.url === base + '/latency' && x.method === 'HEAD'))
	await cli('fixed-save', ['--measurement-mode', 'fixed', '--save'])
	const budgetFlags = ['--duration-ms', '3000', '--warmup-duration-ms', '0', '--max-download-bytes', '1024', '--max-upload-bytes', '1024', '--max-upload-probe-bytes', '1024']
	await cli('adaptive-save', ['--adaptive', ...budgetFlags, '--save'])
	const quality = await cli('quality-save', ['--measurement-mode', 'adaptive', ...budgetFlags, '--connection-quality', '--quality-interval-ms', '200', '--quality-probe-timeout-ms', '400', '--quality-max-probes', '2', '--save'])
	assert.ok(quality.markers.quality)
	const disabled = await cli('quality-disable', ['--adaptive', ...budgetFlags, '--no-connection-quality', '--only', 'latency'], 0, { NETBLIP_QUALITY_ENABLED: '1' })
	assert.equal(disabled.markers.quality, false)
	await cli('env-save', ['--only', 'latency,download,upload'], 0, { NETBLIP_SAVE_HISTORY: '1' })
	const saved = JSON.parse(await readFile(historyPath, 'utf8'))
	assert.equal(saved.length, 4)
	assert.deepEqual(saved.map(x => x.methodology?.version ?? 0), [0, 1, 2, 0])
	output.saved = historyShape(saved)
	await cli('history', ['--history'])
	await cli('trends-alias', ['--trends'])
	for (const [name, args] of [
		['bad-provider', ['--provider', 'invalid']], ['empty-only', ['--only', '']], ['bad-only', ['--only', 'unknown']],
		['duplicate-only', ['--only', 'latency,latency']], ['partial-save', ['--only', 'latency', '--save']],
		['partial-watch', ['--watch', '--only', 'latency']], ['mode-conflict', ['--adaptive', '--measurement-mode', 'fixed']],
		['bad-mode', ['--measurement-mode', 'unknown']], ['quality-fixed', ['--connection-quality']],
		['quality-conflict', ['--adaptive', '--connection-quality', '--no-connection-quality']],
		['quality-equals', ['--adaptive', '--quality-max-probes=2']],
		...['--duration-ms', '--warmup-duration-ms', '--max-download-bytes', '--max-upload-bytes', '--max-upload-probe-bytes', '--quality-interval-ms', '--quality-probe-timeout-ms', '--quality-max-probes'].flatMap(flag => [
			['bad-' + flag, ['--adaptive', flag, 'bad']], ['duplicate-' + flag, ['--adaptive', flag, '1', flag, '2']], ['missing-' + flag, ['--adaptive', flag]],
		]),
	]) await cli(name, args, 1)
	await cli('invalid-effective-help', ['--help'], 1, { NETBLIP_LATENCY_SAMPLES: 'invalid' })
	// Nonzero warmup must participate in the selected-stage deadline check.
	await cli('warmup-deadline', ['--adaptive', '--duration-ms', '250', '--warmup-duration-ms', '50', '--only', 'download', '--help'], 1, { NETBLIP_DOWNLOAD_TIMEOUT_MS: '300' })
	await cli('duplicate-mode', ['--measurement-mode', 'fixed', '--measurement-mode', 'adaptive'], 1)
	await cli('duplicate-quality-enable', ['--adaptive', '--connection-quality', '--connection-quality'], 1)
	await cli('measurement-failure', ['--only', 'download'], 1, {}, { downloadUrl: base + '/fail' })
	await cli('clear', ['--clear'])
	assert.deepEqual(JSON.parse(await readFile(historyPath, 'utf8')), [])
	const watch = await cli('watch-alert-stop', ['--watch', '10', '--alert-below', '1000000000'], 0, { COMPAT_STOP_WATCH: '1' })
	assert.ok(watch.markers.alert && watch.markers.stopped)
	const watched = JSON.parse(await readFile(historyPath, 'utf8'))
	assert.equal(watched.length, 1)
	output.watch = historyShape(watched)
	return output
}
async function fault(consumer, base, file, originalText, replacement, mode, key, reference) {
	const path = join(consumer.installed, 'src', file)
	const original = await readFile(path, 'utf8')
	assert.ok(original.includes(originalText), 'Fault target absent: ' + file)
	const changed = original.replace(originalText, replacement)
	assert.notEqual(changed, original)
	try {
		await writeFile(path, changed)
		const actual = await observe(consumer, base, [mode])
		assert.ok(Object.hasOwn(actual, key) && Object.hasOwn(reference, key), 'Missing fault observation: ' + key)
		assert.throws(() => compare(key, actual[key], reference[key]), { code: 'ERR_ASSERTION' }, 'Fault was not detected: ' + key)
		console.log('Differential runtime fault rejected: ' + key)
	} finally { await writeFile(path, original) }
}
try {
	assert.ok(npmCli, 'Invoke via npm exec environment')
	await writeFile(env.npm_config_userconfig, '')
	await writeFile(env.npm_config_globalconfig, '')
	server.listen(0, '127.0.0.1')
	await once(server, 'listening')
	const base = 'http://127.0.0.1:' + server.address().port
	const candidate = await install('candidate', false)
	const published = await install('published', true)
	const reference = await observe(published, base)
	const actual = await observe(candidate, base)
	compare('API/config/history', actual, reference)
	console.log('Differential API/config/history observations passed: ' + Object.keys(reference).length)
	const publishedCli = await cliObservations(published, base)
	const candidateCli = await cliObservations(candidate, base)
	compare('CLI', candidateCli, publishedCli)
	console.log('Differential CLI observations passed: ' + Object.keys(publishedCli).length)
	await fault(candidate, base, 'index.js', 'export { loadHistory, computeTrends };', 'export { computeTrends };', '--exports-only', 'exports', reference)
	await fault(candidate, base, 'config.js', 'latencySamples: 5,', 'latencySamples: 6,', '--defaults-only', 'defaults', reference)
	await fault(candidate, base, 'index.js', "unit: 'Mbps', provider: actualProvider", "unit: 'changed-unit', provider: actualProvider", '--shape-only', 'fixed-default', reference)
	console.log('Differential compatibility passed (verified registry SRI, 3 runtime faults)')
} finally {
	for (const socket of sockets) socket.destroy()
	if (server.listening) await new Promise(resolve => server.close(resolve))
	await rm(workspace, { recursive: true, force: true })
}
