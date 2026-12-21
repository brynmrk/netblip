import assert from 'node:assert/strict'
import { execFile, spawn } from 'node:child_process'
import { promisify } from 'node:util'
import { mkdtemp, readFile, writeFile, rm, readdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, delimiter } from 'node:path'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { fileURLToPath } from 'node:url'
import { publishedVersion, publishedIntegrity } from './published-baseline.mjs'

const exec = promisify(execFile)
const root = fileURLToPath(new URL('../', import.meta.url))
const dir = await mkdtemp(join(tmpdir(), 'netblip-packed-'))
const baseline = process.argv.includes('--published')
// Exact public tarball surface of the accepted v0.5.0 release.
// Intentional future candidate package changes must explicitly update its inventory.
const publishedFiles = [
	'LICENSE',
	'README.md',
	'bin/cli.js',
	'netblip.config.example.json',
	'package.json',
	'src/adaptive-download.js',
	'src/adaptive-upload.js',
	'src/config.js',
	'src/connection-quality.js',
	'src/download.js',
	'src/history.js',
	'src/index.js',
	'src/latency-probe.js',
	'src/latency.js',
	'src/loaded-latency.js',
	'src/network.js',
	'src/providers.js',
	'src/quality-history.js',
	'src/quality-output.js',
	'src/range.js',
	'src/upload-transport.js',
	'src/upload.js',
	'src/watch-scheduler.js',
]
const declarationFiles = ['src/index.d.ts', 'src/measurement-types.d.ts']
const expectedFiles = [...publishedFiles, ...declarationFiles, ...(baseline ? [] : ['src/persistence.js'])].sort()

async function installedFiles(directory, prefix = '') {
	const files = []
	for (const entry of await readdir(directory, { withFileTypes: true })) {
		const path = prefix + entry.name
		if (entry.isDirectory()) files.push(...await installedFiles(join(directory, entry.name), path + '/'))
		else {
			assert.ok(entry.isFile(), 'Unexpected package entry: ' + path)
			files.push(path)
		}
	}
	return files
}

const modes = ['fixed', 'adaptive']
const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^(NETBLIP_|NODE_OPTIONS$|NPM_CONFIG_)/i.test(key)))
Object.assign(env, { HOME: dir, USERPROFILE: dir, NETBLIP_CONFIG: join(dir, 'config.json'), npm_config_cache: join(dir, 'npm-cache'), npm_config_userconfig: join(dir, 'empty.npmrc'), npm_config_globalconfig: join(dir, 'global.npmrc') })
const npmCli = process.env.npm_execpath
function npm(args, cwd = dir) {
	return exec(process.execPath, [npmCli, ...args], { cwd, env, timeout: 90000 })
}
const sockets = new Set()
let stalledSocket
let stalledClosed
let stalledStarted
const server = createServer((req, res) => {
	if (req.url === '/stall') {
		stalledSocket = req.socket
		// Forced process termination can reset TCP on Windows. Observe close,
		// not events.once's implicit rejection on the expected socket error.
		stalledClosed = new Promise((resolve, reject) => {
			req.socket.once('close', resolve)
			req.socket.on('error', error => {
				if (error.code !== 'ECONNRESET') reject(error)
			})
		})
		// Attach immediately; the assertion awaits this after the CLI deadline.
		stalledClosed.catch(() => {})
		stalledStarted?.()
		return
	}
	if (req.url === '/latency') return res.end()
	if (req.url === '/download') return res.end(Buffer.alloc(65536))
	if (req.url === '/upload') {
		req.resume()
		return req.on('end', () => res.end('ok'))
	}
	res.writeHead(404).end()
})
server.on('connection', socket => {
	sockets.add(socket)
	socket.once('close', () => sockets.delete(socket))
})
try {
	assert.ok(npmCli, 'Invoke through npm run test:packed')
	await writeFile(env.NETBLIP_CONFIG, '{}')
	await writeFile(env.npm_config_userconfig, '')
	await writeFile(env.npm_config_globalconfig, '')
	const manifest = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'))
	let target = `netblip@${publishedVersion}`
	if (baseline) {
		const { stdout } = await npm(['view', target, 'version', '--json', '--registry=https://registry.npmjs.org'])
		assert.equal(JSON.parse(stdout), publishedVersion)
	} else {
		const { stdout } = await npm(['pack', '--json', '--ignore-scripts', '--pack-destination', dir], root)
		const [pack] = JSON.parse(stdout)
		assert.equal(pack.version, manifest.version)
		const paths = pack.files.map(file => file.path).sort()
		assert.deepEqual(paths, expectedFiles, 'Unexpected candidate tarball contents')
		target = join(dir, pack.filename)
	}
	await writeFile(join(dir, 'package.json'), JSON.stringify({ name: 'isolated-consumer', private: true, type: 'module' }))
	await npm(['install', '--ignore-scripts', '--no-audit', '--no-fund', '--save-exact', ...(baseline ? ['--registry=https://registry.npmjs.org'] : ['--offline']), target])
	const installed = join(dir, 'node_modules', 'netblip')
	const pkg = JSON.parse(await readFile(join(installed, 'package.json'), 'utf8'))
	assert.equal(pkg.version, baseline ? publishedVersion : manifest.version)
	assert.equal(pkg.name, 'netblip')
	assert.equal(pkg.type, 'module')
	assert.equal(pkg.main, './src/index.js')
	assert.equal(pkg.types, './src/index.d.ts')
	assert.deepEqual(pkg.exports, { '.': { types: './src/index.d.ts', default: './src/index.js' } })
	// Condition order is significant: TypeScript must see types first.
	assert.deepEqual(Object.keys(pkg.exports['.']), ['types', 'default'])
	if (baseline) {
		const lock = JSON.parse(await readFile(join(dir, 'package-lock.json'), 'utf8'))
		assert.equal(lock.packages['node_modules/netblip'].integrity, publishedIntegrity)
		assert.equal(lock.packages['node_modules/netblip'].resolved, `https://registry.npmjs.org/netblip/-/netblip-${publishedVersion}.tgz`)
	} else {
		for (const path of declarationFiles) {
			assert.equal(await readFile(join(installed, path), 'utf8'), await readFile(join(root, path), 'utf8'), path)
		}
	}
	assert.deepEqual(pkg.bin, { netblip: 'bin/cli.js' })
	assert.equal(pkg.license, 'MIT')
	assert.deepEqual(pkg.dependencies ?? {}, {})
	assert.deepEqual(pkg.optionalDependencies ?? {}, {})
	assert.deepEqual(pkg.peerDependencies ?? {}, {})
	assert.deepEqual(pkg.devDependencies ?? {}, {})
	assert.deepEqual(pkg.bundleDependencies ?? [], [])
	assert.deepEqual(pkg.bundledDependencies ?? [], [])
	for (const name of ['preinstall', 'install', 'postinstall', 'prepublish', 'prepublishOnly', 'preprepare', 'prepare', 'postprepare', 'prepack', 'postpack', 'prebuild', 'build', 'postbuild']) {
		assert.equal(Object.hasOwn(pkg.scripts ?? {}, name), false, 'Unexpected package lifecycle/build script: ' + name)
	}
	assert.deepEqual((await installedFiles(installed)).sort(), expectedFiles, 'Unexpected installed package contents')
	console.log((baseline ? 'Published baseline' : 'Packed candidate') + ' metadata and contents passed')
	assert.deepEqual((await readdir(join(dir, 'node_modules'))).filter(name => !name.startsWith('.')), ['netblip'])
	if (!baseline) assert.equal(await readFile(join(installed, 'LICENSE'), 'utf8'), await readFile(join(root, 'LICENSE'), 'utf8'))
	const shim = join(dir, 'node_modules', '.bin', process.platform === 'win32' ? 'netblip.cmd' : 'netblip')
	await readFile(shim)
	const pathKey = Object.keys(env).find(key => key.toLowerCase() === 'path') ?? 'PATH'
	const cliEnv = { ...env, [pathKey]: join(dir, 'node_modules', '.bin') + delimiter + (env[pathKey] ?? '') }
	async function cli(args, timeout = 20000, expectedCode = 0) {
		if (process.platform !== 'win32') {
			try {
				const result = await exec(shim, args, { cwd: dir, env: cliEnv, timeout })
				assert.equal(expectedCode, 0, 'Expected installed CLI failure')
				return result
			} catch (error) {
				if (expectedCode === 0 || error.code !== expectedCode) throw error
				return { stdout: error.stdout, stderr: error.stderr }
			}
		}
		// Explicit relative path avoids PATH/PATHEXT fallback to another installation.
		// All arguments are fixed literals, not user input.
		const child = spawn(process.env.ComSpec ?? 'cmd.exe', ['/d', '/c', 'node_modules\\.bin\\netblip.cmd', ...args], { cwd: dir, env: cliEnv, windowsHide: true })
		let stdout = '', stderr = '', timer
		child.stdout.setEncoding('utf8').on('data', chunk => { stdout += chunk })
		child.stderr.setEncoding('utf8').on('data', chunk => { stderr += chunk })
		const closed = once(child, 'close')
		try {
			const [code] = await Promise.race([closed, new Promise((_, reject) => {
				timer = setTimeout(() => reject(new Error('Installed CLI timed out')), timeout)
			})])
			assert.equal(code, expectedCode, stderr)
			return { stdout, stderr }
		} catch (error) {
			if (child.pid && child.exitCode === null && child.signalCode === null) {
				// Kill the command interpreter and its Node descendant before removing files.
				try { await exec('taskkill.exe', ['/pid', String(child.pid), '/t', '/f'], { timeout: 5000 }) }
				catch (cleanupError) { child.kill(); throw new AggregateError([error, cleanupError], 'CLI tree cleanup failed') }
				await closed
			}
			throw error
		} finally { clearTimeout(timer) }
	}
	const help = await cli(['--help'])
	assert.match(help.stdout, /netblip/i)
	assert.match(help.stdout, /--adaptive/)
	console.log('Installed executable shim help passed')
	{
		assert.match(help.stdout, /--connection-quality/)
		assert.match(help.stdout, /--no-connection-quality/)
		assert.match(help.stdout, /NETBLIP_QUALITY_MAX_PROBES/)
		console.log('Quality installed help coverage passed')
	}
	server.listen(0, '127.0.0.1')
	await once(server, 'listening')
	const base = 'http://127.0.0.1:' + server.address().port
	await writeFile(env.NETBLIP_CONFIG, JSON.stringify({ provider: 'cloudflare', latencyUrl: base + '/latency', downloadUrl: base + '/download', uploadUrl: base + '/upload', latencySamples: 1, uploadSizeMB: 0.03125, historyFile: join(dir, 'history.json') }))
	for (const mode of modes) {
		const args = mode === 'adaptive' ? ['--adaptive', '--duration-ms', '3000', '--max-download-bytes', '32768', '--max-upload-bytes', '32768', '--max-upload-probe-bytes', '32768'] : []
		const { stdout } = await cli([...args, '--save'])
		assert.match(stdout, /Download\s*:/i)
		assert.match(stdout, /Upload\s*:/i)
		assert.match(stdout, /Latency\s*:/i)
		const history = JSON.parse(await readFile(join(dir, 'history.json'), 'utf8'))
		assert.equal(history.length, mode === 'adaptive' ? 2 : 1)
		assert.equal(history.at(-1).methodology?.mode, mode === 'adaptive' ? 'adaptive' : undefined)
		console.log(mode + ' installed CLI passed')
	}
	{
		const config = await readFile(env.NETBLIP_CONFIG, 'utf8')
		try {
			await writeFile(env.NETBLIP_CONFIG, JSON.stringify({ ...JSON.parse(config), latencySamples: 3 }))
			const { stdout } = await cli(['--adaptive', '--connection-quality', '--duration-ms', '3000',
				'--max-download-bytes', '32768', '--max-upload-bytes', '32768', '--max-upload-probe-bytes', '32768',
				'--quality-max-probes', '2'])
			assert.match(stdout, /Connection quality/)
			assert.match(stdout, /Idle: ok \(3\/3 successful/)
			assert.match(stdout, /Download-loaded:/)
			assert.match(stdout, /Upload-loaded:/)
			assert.match(stdout, /custom-or-unknown/)
			console.log('Quality enabled packed CLI passed')
			const invalid = await cli(['--connection-quality', '--only', 'latency'], 20000, 1)
			assert.match(invalid.stderr, /Invalid configuration: connectionQuality requires adaptive/)
			console.log('Quality invalid packed CLI passed')
		} finally { await writeFile(env.NETBLIP_CONFIG, config) }
	}
	if (process.platform === 'win32' && !baseline) {
		const config = await readFile(env.NETBLIP_CONFIG, 'utf8')
		await writeFile(env.NETBLIP_CONFIG, JSON.stringify({ ...JSON.parse(config), downloadUrl: base + '/stall' }))
		let timer
		const started = new Promise(resolve => { stalledStarted = resolve })
		const failure = assert.rejects(cli(['--only', 'download'], 5000), /Installed CLI timed out/)
		try {
			await Promise.race([started, new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('Stalled request never started')), 4000) })])
			await failure
			clearTimeout(timer)
			await Promise.race([stalledClosed, new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('CLI descendant socket remained open')), 3000) })])
			assert.ok(stalledSocket.destroyed)
			console.log('Windows CLI timeout tree cleanup passed')
		} finally {
			clearTimeout(timer)
			await failure
			await writeFile(env.NETBLIP_CONFIG, config)
		}
	}
	await writeFile(join(dir, 'consumer.mjs'), `
		import assert from 'node:assert/strict'
		import netblip, { speedtest, loadHistory, computeTrends } from 'netblip'
		import * as namespace from 'netblip'
		assert.deepEqual(Object.keys(namespace).sort(), ['computeTrends', 'default', 'loadHistory', 'speedtest'])
		assert.deepEqual(Object.keys(netblip).sort(), ['computeTrends', 'loadHistory', 'speedtest'])
		assert.equal(namespace.default, netblip)
		assert.equal(namespace.speedtest, speedtest)
		assert.equal(namespace.loadHistory, loadHistory)
		assert.equal(namespace.computeTrends, computeTrends)
		assert.equal(typeof speedtest, 'function')
		assert.equal(netblip.speedtest, speedtest)
		assert.equal(netblip.loadHistory, loadHistory)
		assert.equal(netblip.computeTrends, computeTrends)
		assert.equal(typeof loadHistory, 'function')
		assert.equal(typeof computeTrends, 'function')
		for (const specifier of [
			'netblip/src/index.js',
			'netblip/src/history.js',
			'netblip/src/index.d.ts',
			'netblip/src/measurement-types.d.ts',
			'netblip/measurement-types.js',
			'netblip/package.json',
			'netblip/bin/cli.js',
			'netblip/netblip.config.example.json',
		]) {
			await assert.rejects(() => import(specifier), { code: 'ERR_PACKAGE_PATH_NOT_EXPORTED' }, specifier)
		}
		console.log('Installed runtime exports and blocked deep imports passed')
		const history = loadHistory(process.argv[3])
		assert.ok(history.length >= 1)
		assert.ok(computeTrends(history).count >= 1)
		const base = process.argv[2]
		const options = { provider: 'cloudflare', latencyUrl: base + '/latency', downloadUrl: base + '/download', uploadUrl: base + '/upload', latencySamples: 1, uploadSizeMB: 0.03125 }
		for (const mode of ${JSON.stringify(modes)}) {
			const progress = []
			const result = await speedtest({ ...options, onProgress: event => progress.push(event.stage), ...(mode === 'adaptive' ? { measurementMode: mode, adaptive: { durationMs: 3000, maxDownloadBytes: 32768, maxUploadBytes: 32768, maxUploadProbeBytes: 32768 } } : {}) })
			assert.deepEqual(Object.keys(result).sort(), ['download', 'latency', 'provider', 'unit', 'upload'])
			assert.equal(result.unit, 'Mbps')
			assert.equal(result.provider, 'cloudflare')
			assert.deepEqual(progress, ['latency', 'download', 'upload'])
			assert.deepEqual(Object.keys(result.latency).sort(), ['avg', 'jitter', 'max', 'min'])
			for (const value of [result.download, result.upload, ...Object.values(result.latency)]) assert.ok(Number.isFinite(value) && value >= 0)
			console.log(mode + ' installed API passed')
		}
		{
			const progress = []
			const qualityOptions = { ...options, latencySamples: 3, measurementMode: 'adaptive',
				adaptive: { durationMs: 3000, maxDownloadBytes: 32768, maxUploadBytes: 32768, maxUploadProbeBytes: 32768 },
				connectionQuality: { enabled: true, maxProbesPerStage: 2 } }
			const result = await speedtest({ ...qualityOptions, onProgress: event => progress.push(event.stage) })
			assert.deepEqual(Object.keys(result).sort(), ['download', 'latency', 'provider', 'quality', 'unit', 'upload'])
			assert.deepEqual(progress, ['latency', 'download', 'upload'])
			assert.equal(result.quality.version, 1)
			assert.equal(result.quality.unit, 'ms')
			assert.equal(result.quality.idle.status, 'ok')
			assert.equal(result.quality.idle.attempted, 3)
			for (const stage of ['download', 'upload']) {
				const phase = result.quality[stage]
				assert.ok(phase.attempted <= 2)
				assert.equal(phase.attempted, phase.successful + phase.failed + phase.discarded)
				assert.equal(phase.pathRelation, 'custom-or-unknown')
			}
			assert.ok(!JSON.stringify(result.quality).includes(base))
			console.log('Quality enabled packed API passed')
			await assert.rejects(speedtest({ ...options, connectionQuality: { enabled: true }, stages: ['latency'] }), /requires adaptive/)
			console.log('Quality invalid packed API passed')
		}
	`)
	const result = await exec(process.execPath, [join(dir, 'consumer.mjs'), base, join(dir, 'history.json')], { cwd: dir, env, timeout: 20000 })
	console.log(result.stdout.trim())
	console.log((baseline ? 'Published baseline' : 'Packed candidate') + ' passed on ' + process.platform + ' ' + process.version)
} finally {
	for (const socket of sockets) socket.destroy()
	if (server.listening) await new Promise(resolve => server.close(resolve))
	await rm(dir, { recursive: true, force: true })
}
