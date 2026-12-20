import test from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const cli = fileURLToPath(new URL('../bin/cli.js', import.meta.url))
const secret = 'fixture-private-query'
const windows = process.platform === 'win32'

async function fixture(run, { stalled = false, history = [], builtin = false, quality = false, accelerated = false } = {}) {
	const dir = mkdtempSync(join(tmpdir(), 'netblip-watch-'))
	const historyFile = join(dir, 'history.json')
	const configFile = join(dir, 'config.json')
	const sockets = new Set()
	const counts = { latency: 0, download: 0, upload: 0, closed: 0 }
	const server = createServer((req, res) => {
		const stage = new URL(req.url, 'http://localhost').pathname.slice(1)
		counts[stage]++
		if (stage === 'latency') return res.end()
		if (stage === 'download') {
			if (stalled) { res.once('close', () => counts.closed++); res.writeHead(200); res.flushHeaders(); return }
			return res.end(Buffer.alloc(65536))
		}
		req.resume()
		req.on('end', () => res.end('ok'))
	})
	server.on('connection', socket => {
		sockets.add(socket)
		socket.once('close', () => sockets.delete(socket))
	})
	server.listen(0, '127.0.0.1')
	await once(server, 'listening')
	const base = 'http://127.0.0.1:' + server.address().port
	writeFileSync(historyFile, JSON.stringify(history))
	writeFileSync(configFile, JSON.stringify({
		measurementMode: 'fixed', provider: 'cloudflare', latencySamples: quality ? 3 : 1, uploadSizeMB: 0.03125,
		...(quality ? { connectionQuality: { enabled: true, maxProbesPerStage: 1 } } : {}),
		...(builtin ? {} : { latencyUrl: base + '/latency?' + secret, downloadUrl: base + '/download?' + secret,
		uploadUrl: base + '/upload?' + secret }), historyFile,
		adaptive: { durationMs: 500, maxDownloadBytes: 32768, maxUploadBytes: 32768, maxUploadProbeBytes: 32768 },
	}))
	const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^(NETBLIP_|NODE_OPTIONS$)/i.test(key)))
	Object.assign(env, { NETBLIP_CONFIG: configFile, NETBLIP_ADAPTIVE_DURATION_MS: '750', HOME: dir, USERPROFILE: dir })
	if (builtin) env.NETBLIP_TEST_LOOPBACK = base
	let child
	let output = ''
	let exited
	try {
		function start(args) {
			const preloads = [
				...(builtin ? ['--import', new URL('./fixtures/watch-loopback-provider.js', import.meta.url).href] : []),
				...(accelerated ? ['--import', new URL('./fixtures/watch-interval-clock.js', import.meta.url).href] : []),
			]
			child = spawn(process.execPath, [...preloads, cli, ...args], { cwd: dir, env, stdio: ['ignore', 'pipe', 'pipe'] })
			child.stdout.setEncoding('utf8').on('data', value => { output += value })
			child.stderr.setEncoding('utf8').on('data', value => { output += value })
			exited = once(child, 'close')
		}
		async function waitFor(predicate, timeout = 8000) {
			const end = Date.now() + timeout
			while (!predicate()) {
				assert.ok(child?.exitCode === null && child?.signalCode === null, output)
				assert.ok(Date.now() < end, 'Timed out: ' + output)
				await new Promise(resolve => setTimeout(resolve, 20))
			}
		}
		await run({ start, waitFor, counts, read: () => JSON.parse(readFileSync(historyFile, 'utf8')), output: () => output,
			stop: async signal => {
				if (accelerated) {
					await waitFor(() => output.includes('watch fixture: retain native interval #5'))
					assert.deepEqual(output.match(/watch fixture: release interval #\d/g), [1, 2, 3, 4].map(n => 'watch fixture: release interval #' + n))
					assert.equal((output.match(/Next run in/g) ?? []).length, 5)
					assert.match(output, /Interval : 10s/)
				}
				child.kill(signal)
				let timer
				try {
					return await Promise.race([exited, new Promise((_, reject) => {
						timer = setTimeout(() => reject(new Error('Shutdown exceeded five seconds')), 5000)
					})])
				} finally { clearTimeout(timer) }
			} })
	} finally {
		if (child && child.exitCode === null && child.signalCode === null) child.kill('SIGKILL')
		if (exited) await exited
		for (const socket of sockets) socket.destroy()
		await new Promise(resolve => server.close(resolve))
		rmSync(dir, { recursive: true, force: true })
	}
}

const args = ['--watch', '10', '--adaptive', '--duration-ms', '250']

test('CLI watch persists five real runs and isolates custom methodology', { timeout: 15000 }, async () => {
	const old = { timestamp: '2020-01-01T00:00:00.000Z', download: 99999, upload: 99999, latency: { avg: 99999 }, provider: 'cloudflare', unit: 'Mbps' }
	await fixture(async ({ start, waitFor, read, output, stop, counts }) => {
		start(args)
		await waitFor(() => output().includes('Last 1 runs avg:'), 8000)
		const entries = read()
		assert.equal(entries.length, 6)
		assert.equal(counts.latency, 5)
		assert.equal(counts.download, 5)
		assert.equal(counts.upload, 5)
		for (const entry of entries.slice(1)) {
			assert.equal(entry.methodology.mode, 'adaptive')
			assert.equal(entry.methodology.durationMs, 250)
			assert.deepEqual(entry.methodology.endpoints, { latency: 'custom', download: 'custom', upload: 'custom' })
		}
		const last = entries.at(-1)
		assert.ok(output().includes('Cohort: adaptive | Excluded: 5'))
		assert.ok(output().includes('Last 1 runs avg: ↓ ' + last.download.toFixed(1) + ' Mbps  ↑ ' + last.upload.toFixed(1) + ' Mbps  ◉ ' + Math.round(last.latency.avg) + 'ms'))
		assert.ok(!JSON.stringify(entries).includes(secret))
		assert.ok(!output().includes(secret))
		const [code] = await stop('SIGINT')
		if (!windows) { assert.equal(code, 0); assert.match(output(), /Watch mode stopped after 5 runs/) }
	}, { history: [old], accelerated: true })
})

for (const signal of ['SIGINT', 'SIGTERM']) {
	test('CLI watch cancels stalled download on ' + signal, { timeout: 15000 }, async () => {
		await fixture(async ({ start, waitFor, counts, read, output, stop }) => {
			start(['--watch', '10', '--adaptive', '--duration-ms', '10000'])
			await waitFor(() => counts.download === 1)
			const [code] = await stop(signal)
			if (!windows) { assert.equal(code, 0); assert.match(output(), /Watch mode stopped after 1 run/) }
			assert.deepEqual(read(), [])
			assert.equal(counts.download, 1)
			assert.equal(counts.latency, 1)
			assert.ok(!output().includes('netblip — internet speed test'))
			assert.equal(counts.upload, 0)
			// Socket closure can be delivered after the child exit event.
			const end = Date.now() + 2000
			while (!counts.closed && Date.now() < end) await new Promise(resolve => setTimeout(resolve, 20))
			assert.equal(counts.closed, 1)
		}, { stalled: true })
	})
}

test('fixed CLI watch aggregates last five comparable persisted runs and cancels idle timer', { timeout: 15000 }, async () => {
	const old = { timestamp: '2020-01-01T00:00:00.000Z', download: 99999, upload: 99999, latency: { avg: 99999 }, provider: 'cloudflare', unit: 'Mbps' }
	const mixed = [{ ...old }, { ...old, methodology: { mode: 'adaptive', version: 1 } }, { ...old }]
	await fixture(async ({ start, waitFor, read, output, stop, counts }) => {
		// Exercise the real CLI minimum, even though the fixture skips waits.
		start(['--watch', '1'])
		await waitFor(() => output().includes('Last 5 runs avg:'), 8000)
		await waitFor(() => (output().match(/Next run in/g) ?? []).length === 5)
		const entries = read()
		assert.equal(entries.length, 8)
		const recent = entries.slice(-5)
		assert.ok(recent.every(entry => !entry.methodology))
		const avg = key => (recent.reduce((sum, entry) => sum + entry[key], 0) / 5).toFixed(1)
		const latency = Math.round(recent.reduce((sum, entry) => sum + entry.latency.avg, 0) / 5)
		assert.ok(output().includes('Cohort: fixed | Excluded: 1'))
		assert.ok(output().includes('Last 5 runs avg: ↓ ' + avg('download') + ' Mbps  ↑ ' + avg('upload') + ' Mbps  ◉ ' + latency + 'ms'))
		const [code] = await stop('SIGTERM')
		if (!windows) { assert.equal(code, 0); assert.match(output(), /Watch mode stopped after 5 runs/) }
		assert.deepEqual(read(), entries)
		assert.equal(counts.latency, 5)
		assert.equal(counts.download, 5)
		assert.equal(counts.upload, 5)
		assert.ok(!output().includes('netblip — internet speed test'))
	}, { history: mixed, accelerated: true })
})

test('adaptive built-in watch filters mixed persisted cohorts before last five', { timeout: 15000 }, async () => {
	const methodology = { mode: 'adaptive', version: 1, provider: 'cloudflare', durationMs: 250,
		warmupDurationMs: 0, maxDownloadBytes: 32768, maxUploadBytes: 32768, maxUploadProbeBytes: 32768,
		latencySamples: 1, endpoints: { latency: 'cloudflare', download: 'cloudflare', upload: 'cloudflare' } }
	const old = { timestamp: '2020-01-01T00:00:00.000Z', download: 99999, upload: 99999, latency: { avg: 99999 }, provider: 'cloudflare', unit: 'Mbps' }
	const mixed = [{ ...old, methodology }, old, { ...old, methodology: { ...methodology, durationMs: 500 } },
		{ ...old, methodology: { ...methodology, endpoints: { ...methodology.endpoints, download: 'custom' } } }]
	await fixture(async ({ start, waitFor, read, output, stop, counts }) => {
		start(args)
		await waitFor(() => output().includes('Last 5 runs avg:'), 8000)
		const entries = read()
		assert.equal(entries.length, 9)
		const recent = entries.slice(-5)
		for (const entry of recent) assert.deepEqual(entry.methodology, methodology)
		const avg = key => (recent.reduce((sum, entry) => sum + entry[key], 0) / 5).toFixed(1)
		const latency = Math.round(recent.reduce((sum, entry) => sum + entry.latency.avg, 0) / 5)
		assert.ok(output().includes('Cohort: adaptive | Excluded: 3'))
		assert.ok(output().includes('Last 5 runs avg: ↓ ' + avg('download') + ' Mbps  ↑ ' + avg('upload') + ' Mbps  ◉ ' + latency + 'ms'))
		const [code] = await stop('SIGINT')
		if (!windows) assert.equal(code, 0)
		assert.deepEqual(read(), entries)
		assert.equal(counts.latency, 5)
		assert.equal(counts.download, 5)
		assert.equal(counts.upload, 5)
	}, { history: mixed, builtin: true, accelerated: true })
})

test('quality CLI watch persists five real runs, valid counts and download alerts', { timeout: 15000 }, async () => {
	const old = { timestamp: '2020-01-01T00:00:00.000Z', download: 99999, upload: 99999, latency: { avg: 99999 }, provider: 'cloudflare', unit: 'Mbps' }
	await fixture(async ({ start, waitFor, read, output, stop, counts }) => {
		start([...args, '--alert-below', '1000000000'])
		await waitFor(() => output().includes('Latency increase: unavailable (0/1 valid runs)'), 8000)
		const entries = read()
		assert.equal(entries.length, 6)
		assert.equal(counts.download, 5)
		assert.equal(counts.upload, 5)
		// Three idle probes plus at most one loaded probe per load stage.
		assert.ok(counts.latency >= 15 && counts.latency <= 25)
		for (const entry of entries.slice(1)) {
			assert.equal(entry.methodology.version, 2)
			assert.equal(entry.quality.idle.status, 'ok')
		}
		assert.match(output(), /Cohort: adaptive \+ quality \| Excluded: 5/)
		assert.match(output(), /Last 1 runs avg:/)
		assert.match(output(), /Idle: 1\/1 valid runs/)
		assert.match(output(), /Download-loaded: 0\/1 valid runs/)
		assert.equal((output().match(/ALERT: Download/g) ?? []).length, 5)
		assert.ok(!JSON.stringify(entries).includes(secret))
		assert.ok(!output().includes(secret))
		const [code] = await stop('SIGINT')
		if (!windows) { assert.equal(code, 0); assert.match(output(), /Watch mode stopped after 5 runs/) }
		assert.deepEqual(read(), entries)
	}, { history: [old], quality: true, accelerated: true })
})

test('quality CLI watch cancels an active stalled load without partial history', { timeout: 15000 }, async () => {
	await fixture(async ({ start, waitFor, counts, read, output, stop }) => {
		start(['--watch', '10', '--adaptive', '--duration-ms', '10000'])
		await waitFor(() => counts.download === 1)
		const [code] = await stop('SIGTERM')
		if (!windows) { assert.equal(code, 0); assert.match(output(), /Watch mode stopped after 1 run/) }
		assert.deepEqual(read(), [])
		assert.equal(counts.latency, 3)
		assert.equal(counts.upload, 0)
		const end = Date.now() + 2000
		while (!counts.closed && Date.now() < end) await new Promise(resolve => setTimeout(resolve, 20))
		assert.equal(counts.closed, 1)
	}, { stalled: true, quality: true })
})
