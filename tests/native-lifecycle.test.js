import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { createServer as createHttpsServer, request as httpsRequest } from 'node:https'
import { uploadTransport } from '../src/upload-transport.js'
import { once } from 'node:events'
import { measureAdaptiveDownload } from '../src/adaptive-download.js'
import { measureAdaptiveUpload } from '../src/adaptive-upload.js'
import { createClock } from './fixtures/simulated-network.js'

async function withServer(handler, run, tls) {
	const sockets = new Set()
	const server = tls ? createHttpsServer(tls, handler) : createServer(handler)
	server.on('connection', socket => {
		sockets.add(socket)
		socket.once('close', () => sockets.delete(socket))
	})
	server.listen(0, '127.0.0.1')
	await once(server, 'listening')
	try {
		await run((tls ? 'https://' : 'http://') + '127.0.0.1:' + server.address().port)
	} finally {
		for (const socket of sockets) socket.destroy()
		await new Promise(resolve => server.close(resolve))
	}
}

test('native upload reserves shared warmup and measured payload budget', { timeout: 10000 }, async () => {
	let bytes = 0
	let requests = 0
	let active = 0
	let peak = 0
	await withServer((req, res) => {
		requests++
		peak = Math.max(peak, ++active)
		req.on('data', chunk => { bytes += chunk.length })
		req.on('end', () => {
			active--
			res.end('ok')
		})
	}, async url => {
		const result = await measureAdaptiveUpload(url, {
			durationMs: 1000, warmupDurationMs: 20, timeoutMs: 4000,
			maxUploadBytes: 1048576, maxUploadProbeBytes: 16384,
		}).catch(error => {
			// A very fast warmup may consume the entire shared budget.
			assert.equal(error.code, 'NETBLIP_NO_SAMPLE')
			return null
		})
		assert.ok(result === null || result > 0)
		assert.ok(bytes > 0 && bytes <= 1048576)
		assert.ok(requests <= 128)
		assert.equal(peak, 1)
	})
})

test('native upload stops stalled acknowledgement at measured deadline', { timeout: 5000 }, async () => {
	let received = 0
	let closed
	const closure = new Promise(resolve => { closed = resolve })
	await withServer((req, res) => {
		req.on('data', chunk => { received += chunk.length })
		res.once('close', closed)
	}, async url => {
		await assert.rejects(measureAdaptiveUpload(url, {
			durationMs: 250, timeoutMs: 2000, maxUploadBytes: 65536,
		}), { code: 'NETBLIP_NO_SAMPLE', stage: 'upload' })
		await waitForClose(closure)
		assert.ok(received <= 65536)
	})
})

test('native upload rejects non-success acknowledgement', { timeout: 5000 }, async () => {
	await withServer((req, res) => {
		req.resume()
		req.on('end', () => { res.writeHead(413); res.end() })
	}, async url => {
		await assert.rejects(measureAdaptiveUpload(url, {
			durationMs: 1000, timeoutMs: 3000, maxUploadBytes: 1024,
		}), /413/)
	})
})

test('streaming download cancels a throttled response at byte cap', { timeout: 5000 }, async () => {
	let closed
	const closure = new Promise(resolve => { closed = resolve })
	await withServer((req, res) => {
		res.writeHead(200)
		const timer = setInterval(() => res.write(Buffer.alloc(4096)), 5)
		res.once('close', () => { clearInterval(timer); closed() })
	}, async url => {
		assert.ok(await measureAdaptiveDownload(url, {
			durationMs: 1000, timeoutMs: 3000, maxDownloadBytes: 8192,
		}) > 0)
		await waitForClose(closure)
	})
})

test('external cancellation after native upload reaches server closes response', { timeout: 5000 }, async () => {
	const controller = new AbortController()
	let closed
	const closure = new Promise(resolve => { closed = resolve })
	await withServer((req, res) => {
		res.once('close', closed)
		req.once('data', () => controller.abort())
	}, async url => {
		await assert.rejects(measureAdaptiveUpload(url, {
			durationMs: 1000, timeoutMs: 3000, maxUploadBytes: 65536,
			signal: controller.signal,
		}), { code: 'NETBLIP_ABORTED', stage: 'upload' })
		await waitForClose(closure)
	})
})

async function waitForClose(closure) {
	let timer
	try {
		await Promise.race([closure, new Promise((_, reject) => {
			timer = setTimeout(() => reject(new Error('Socket close not observed')), 1500)
		})])
	} finally { clearTimeout(timer) }
}

// Public test-only key; never used outside loopback fixtures.
const key = `-----BEGIN PRIVATE KEY-----
MIGHAgEAMBMGByqGSM49AgEGCCqGSM49AwEHBG0wawIBAQQghJbSmPfPh5BjlRF1
q7SRGvTd9QQ35mlUcNZvnNkAffuhRANCAATjeiVzX464mfhNdT1frOPeFxY7kf1t
N/eHoKZwEXgvKBuS9KE5fU3Kv7rlKfZGw08kWc+q5/Owe7QwyUs16A4/
-----END PRIVATE KEY-----`
const cert = `-----BEGIN CERTIFICATE-----
MIIBmTCCAT+gAwIBAgIURC3gJDOlBjFQGCaJhA4S1T5xIJMwCgYIKoZIzj0EAwIw
FDESMBAGA1UEAwwJbG9jYWxob3N0MB4XDTI2MTIxOTA3NTA1MFoXDTM2MTIxNjA3
NTA1MFowFDESMBAGA1UEAwwJbG9jYWxob3N0MFkwEwYHKoZIzj0CAQYIKoZIzj0D
AQcDQgAE43olc1+OuJn4TXU9X6zj3hcWO5H9bTf3h6CmcBF4LygbkvShOX1Nyr+6
5Sn2RsNPJFnPqufzsHu0MMlLNegOP6NvMG0wHQYDVR0OBBYEFHPE09AV6YdHWY9c
ftFc34NW0jxyMB8GA1UdIwQYMBaAFHPE09AV6YdHWY9cftFc34NW0jxyMA8GA1Ud
EwEB/wQFMAMBAf8wGgYDVR0RBBMwEYIJbG9jYWxob3N0hwR/AAABMAoGCCqGSM49
BAMCA0gAMEUCIQCxPUsKv8cFFNVnKuzF+WZcmR4i8yWOd+VYNbfSj1u4RAIgQFzM
FiCJ8ohOaKUAza6nN383Z+t1bicL5V192eeYMFI=
-----END CERTIFICATE-----`

test('native HTTPS upload uses scoped trust and acknowledges bounded payload', { timeout: 15000 }, async () => {
	let bytes = 0
	await withServer((req, res) => {
		req.on('data', chunk => { bytes += chunk.length })
		req.on('end', () => res.end('ok'))
	}, async url => {
		const result = await measureAdaptiveUpload(url, {
			durationMs: 8000, timeoutMs: 12000, maxUploadBytes: 65536,
		}, { fetch: (target, options) => uploadTransport(target, options, {
			httpsRequest: (url, opts, callback) => httpsRequest(url, { ...opts, ca: cert }, callback),
		}) })
		assert.ok(result > 0)
		assert.equal(bytes, 65536)
	}, { key, cert })
})

test('native upload enforces 128 request cap independently of byte budget', { timeout: 15000 }, async () => {
	let requests = 0
	let bytes = 0
	await withServer((req, res) => {
		requests++
		req.on('data', chunk => { bytes += chunk.length })
		req.on('end', () => res.end())
	}, async url => {
		assert.ok(await measureAdaptiveUpload(url, {
			durationMs: 10000, timeoutMs: 12000, maxUploadBytes: 1048576, maxUploadProbeBytes: 4096,
		}) > 0)
		assert.equal(requests, 128)
		assert.equal(bytes, 128 * 4096)
	})
})

test('early native response cannot acknowledge a deliberately unfinished body', { timeout: 5000 }, async () => {
	const { request } = await import('node:http')
	const controller = new AbortController()
	const timer = setTimeout(() => controller.abort(), 3000)
	try {
		await withServer((req, res) => {
			res.writeHead(200)
			res.end()
		}, async url => {
			await assert.rejects(uploadTransport(url, {
				body: new Uint8Array(1024), headers: {}, awaitClose: true, signal: controller.signal,
			}, { httpRequest(url, opts, callback) {
				const req = request(url, opts, callback)
				req.end = () => req.flushHeaders()
				return req
			} }), /before request body completion/)
		})
	} finally { clearTimeout(timer) }
})

test('warmup cancellation waits for native request close before measured dispatch', { timeout: 10000 }, async () => {
	let dispatched = 0
	let closed = false
	await withServer((req, res) => {
		req.resume()
		if (dispatched > 1) req.on('end', () => res.end())
	}, async url => {
		const { request } = await import('node:http')
		const result = await measureAdaptiveUpload(url, {
			durationMs: 1000, warmupDurationMs: 100, timeoutMs: 4000,
			maxUploadBytes: 131072, maxUploadProbeBytes: 65536,
		}, { fetch: (target, options) => {
			dispatched++
			if (dispatched > 1) assert.ok(closed)
			return uploadTransport(target, options, {
				httpRequest: (url, opts, callback) => {
					const req = request(url, opts, callback)
					if (dispatched === 1) req.once('close', () => { closed = true })
					return req
				},
			})
		} })
		assert.ok(result > 0)
		assert.equal(dispatched, 2)
	})
})

test('unsettled warmup cleanup respects absolute stage timeout and never dispatches measured probe', { timeout: 5000 }, async () => {
	const clock = createClock()
	const dispatches = []
	let release
	let enteredCleanup
	let settled = false
	let cleanupFinished = false
	const pending = new Promise(resolve => { release = resolve })
	const cleanupEntered = new Promise(resolve => { enteredCleanup = resolve })
	await withServer((req, res) => {
		req.resume()
		req.on('end', () => res.end())
	}, async url => {
		// Do not advance the warmup deadline until the native acknowledgement
		// and request close are observed. Otherwise a slow runner can abort
		// before the wrapper returns a response, never exercising this barrier.
		const result = measureAdaptiveUpload(url, {
			durationMs: 250, warmupDurationMs: 50, timeoutMs: 500,
			maxUploadBytes: 131072, maxUploadProbeBytes: 65536,
		}, { ...clock, fetch: async (target, options) => {
			dispatches.push(clock.now())
			const response = await uploadTransport(target, options)
			return { status: response.status, body: { async cancel() {
				await response.body.cancel()
				enteredCleanup()
				await pending
				cleanupFinished = true
			} } }
		} })
		result.then(() => { settled = true }, () => { settled = true })
		const rejected = assert.rejects(result, { code: 'NETBLIP_TIMEOUT', stage: 'upload', timeoutMs: 500 })
		rejected.catch(() => {})
		try {
			await Promise.race([cleanupEntered, result.then(() => { throw new Error('Upload settled before warmup cleanup entered') })])
			assert.equal(clock.now(), 0)
			assert.deepEqual(dispatches, [0])
			await clock.advanceTo(50)
			assert.equal(settled, false)
			assert.equal(cleanupFinished, false)
			assert.deepEqual(dispatches, [0])
			await clock.advanceTo(499)
			assert.equal(settled, false)
			assert.equal(cleanupFinished, false)
			assert.deepEqual(dispatches, [0])
			await clock.advanceTo(500)
			assert.equal(settled, true, 'absolute stage timeout did not settle the upload')
			await rejected
			assert.equal(cleanupFinished, false)
			assert.deepEqual(dispatches, [0])
			assert.equal(clock.pending(), 0)
		} finally { release() }
		await clock.flush()
		assert.equal(cleanupFinished, true)
		assert.deepEqual(dispatches, [0])
		assert.equal(clock.pending(), 0)
	})
})

test('warmup cancellation before native acknowledgement does not fabricate unsettled cleanup', { timeout: 5000 }, async () => {
	const clock = createClock()
	const dispatches = []
	let warmupReceived
	let measuredReceived
	let allowMeasured
	let warmupClosed = false
	let warmupCleanupEntered = false
	let warmupAcknowledged = false
	let calls = 0
	const firstRequest = new Promise(resolve => { warmupReceived = resolve })
	const secondRequest = new Promise(resolve => { measuredReceived = resolve })
	const measuredResponse = new Promise(resolve => { allowMeasured = resolve })
	const { request } = await import('node:http')
	await withServer((req, res) => {
		const index = ++calls
		req.resume()
		req.on('end', () => {
			if (index === 1) warmupReceived()
			else {
				measuredReceived()
				measuredResponse.then(() => res.end())
			}
		})
	}, async url => {
		const result = measureAdaptiveUpload(url, {
			durationMs: 250, warmupDurationMs: 50, timeoutMs: 500,
			maxUploadBytes: 131072, maxUploadProbeBytes: 65536,
		}, { ...clock, async fetch(target, options) {
			const warmup = options.awaitClose
			dispatches.push(clock.now())
			if (!warmup) assert.ok(warmupClosed, 'measured dispatch preceded native warmup close')
			const response = await uploadTransport(target, options, {
				httpRequest(url, opts, callback) {
					const req = request(url, opts, callback)
					if (warmup) req.once('close', () => { warmupClosed = true })
					return req
				},
			})
			if (warmup) warmupAcknowledged = true
			return { status: response.status, body: { cancel() {
				if (warmup) warmupCleanupEntered = true
				return response.body.cancel()
			} } }
		} })
		result.catch(() => {})
		function prematureSettlement() {
			return result.then(() => { throw new Error('Upload settled before expected native dispatch') })
		}
		try {
			// Hold the first acknowledgement until cancellation, reproducing
			// the alternate branch the original wall-clock fixture could take.
			await Promise.race([firstRequest, prematureSettlement()])
			assert.deepEqual(dispatches, [0])
			await clock.advanceTo(50)
			await Promise.race([secondRequest, prematureSettlement()])
			assert.equal(warmupClosed, true)
			assert.equal(warmupAcknowledged, false)
			assert.equal(warmupCleanupEntered, false)
			assert.deepEqual(dispatches, [0, 50])
			await clock.advanceTo(100)
			allowMeasured()
			assert.equal(await result, 10.49)
			assert.equal(calls, 2)
			assert.equal(clock.pending(), 0)
		} finally { allowMeasured() }
	})
})

test('streaming resource profile samples memory during bounded real transfer', { timeout: 15000 }, async () => {
	const chunk = Buffer.alloc(65536)
	const budget = 32 * 1024 * 1024
	let sent = 0
	let peakBuffered = 0
	let closed
	const closure = new Promise(resolve => { closed = resolve })
	const baseline = process.memoryUsage()
	let peak = { ...baseline }
	function sample() {
		const current = process.memoryUsage()
		for (const key of ['rss', 'heapUsed', 'external', 'arrayBuffers']) peak[key] = Math.max(peak[key], current[key])
	}
	const timer = setInterval(sample, 5)
	try {
		await withServer((req, res) => {
			res.once('close', closed)
			function pump() {
				while (!res.destroyed && sent < budget * 2) {
					sent += chunk.length
					const ready = res.write(chunk)
					peakBuffered = Math.max(peakBuffered, res.writableLength)
					if (!ready) { res.once('drain', pump); return }
				}
				if (!res.destroyed) res.end()
			}
			pump()
		}, async url => {
			assert.ok(await measureAdaptiveDownload(url, {
				durationMs: 5000, timeoutMs: 8000, maxDownloadBytes: budget,
			}) > 0)
			await waitForClose(closure)
			sample()
			assert.ok(sent >= budget)
			assert.ok(peakBuffered <= 2 * chunk.length)
		})
	} finally { clearInterval(timer) }
	const delta = Object.fromEntries(['rss', 'heapUsed', 'external', 'arrayBuffers'].map(key => [key, peak[key] - baseline[key]]))
	console.log(JSON.stringify({ resourceProfile: 'loopback-download', budget, sent, peakBuffered, peakDeltaBytes: delta }))
	// Broad regression guard, not a precise process memory guarantee.
	assert.ok(delta.arrayBuffers < 128 * 1024 * 1024)
})

test('download shares byte budget across real warmup and measured responses', { timeout: 10000 }, async () => {
	let requests = 0
	const size = 65536
	await withServer((req, res) => {
		requests++
		res.end(Buffer.alloc(size))
	}, async url => {
		// A single response exhausts the budget in warmup; no measured request allowed.
		await assert.rejects(measureAdaptiveDownload(url, {
			durationMs: 250, warmupDurationMs: 2000, timeoutMs: 4000, maxDownloadBytes: size,
		}), { code: 'NETBLIP_NO_SAMPLE', stage: 'download' })
		assert.equal(requests, 1)
	})
})

test('isolated upload process profiles memory with exact native payload budget', { timeout: 20000 }, async () => {
	const { execFile } = await import('node:child_process')
	const { promisify } = await import('node:util')
	const budget = 32 * 1024 * 1024
	let bytes = 0
	await withServer((req, res) => {
		req.on('data', chunk => { bytes += chunk.length })
		req.on('end', () => res.end())
	}, async url => {
		const moduleUrl = new URL('../src/adaptive-upload.js', import.meta.url).href
		const script = `
			import { measureAdaptiveUpload } from ${JSON.stringify(moduleUrl)}
			const baseline = process.memoryUsage()
			const peak = { ...baseline }
			function sample() {
				const current = process.memoryUsage()
				for (const key of Object.keys(peak)) peak[key] = Math.max(peak[key], current[key])
			}
			const timer = setInterval(sample, 5)
			try {
				const mbps = await measureAdaptiveUpload(process.argv[1], {
					durationMs: 10000, timeoutMs: 12000, maxUploadBytes: ${budget}, maxUploadProbeBytes: 1048576,
				})
				sample()
				console.log(JSON.stringify({ mbps, peakDeltaBytes: Object.fromEntries(Object.keys(peak).map(key => [key, peak[key] - baseline[key]])) }))
			} finally { clearInterval(timer) }
		`
		const { stdout } = await promisify(execFile)(process.execPath, ['--input-type=module', '-e', script, url], { timeout: 15000 })
		const profile = JSON.parse(stdout)
		assert.ok(profile.mbps > 0)
		assert.equal(bytes, budget)
		assert.ok(profile.peakDeltaBytes.arrayBuffers < 128 * 1024 * 1024)
		console.log(JSON.stringify({ resourceProfile: 'isolated-upload', budget, bytes, ...profile }))
	})
})

test('real download shares partial warmup bytes with measured phase and excludes warmup from rate', { timeout: 10000 }, async () => {
	const chunk = Buffer.alloc(65536)
	let requests = 0
	let measuredStart
	let measuredEnd
	let clock = 0
	let warmupClosed
	const closure = new Promise(resolve => { warmupClosed = resolve })
	let warmupObserved = false
	let measuredBytes = 0
	let warmupBytes = 0
	let phase = 0
	await withServer((req, res) => {
		requests++
		if (requests === 1) {
			res.once('close', warmupClosed)
			res.write(chunk)
			// Keep the response open until the warmup deadline cancels it.
		} else {
			res.end(Buffer.alloc(2 * chunk.length))
		}
	}, async url => {
		const result = await measureAdaptiveDownload(url, {
			durationMs: 3000, warmupDurationMs: 1500, timeoutMs: 8000,
			maxDownloadBytes: 2 * chunk.length,
		}, { now: () => clock, fetch: async (target, options) => {
			const current = ++phase
			if (current === 2) measuredStart = clock
			const response = await fetch(target, options)
			const reader = response.body.getReader()
			return { status: response.status, headers: response.headers, body: {
				getReader() {
					return {
						async read() {
							const value = await reader.read()
							if (!value.done) {
								if (current === 1) { warmupBytes += value.value.byteLength; warmupObserved = true }
								else { measuredBytes += value.value.byteLength; clock += 100; measuredEnd = clock }
							}
							return value
						},
						cancel: () => reader.cancel(),
						releaseLock: () => reader.releaseLock(),
					}
				},
				cancel: () => reader.cancel(),
			} }
		} })
		await waitForClose(closure)
		assert.ok(warmupObserved)
		assert.equal(warmupBytes, chunk.length)
		assert.equal(requests, 2)
		assert.ok(measuredBytes >= chunk.length)
		assert.ok(result > 0)
		// The measured phase receives at least the remaining budget, possibly
		// with an oversized final chunk. Its rate must not include warmup bytes.
		const elapsed = measuredEnd - measuredStart
		assert.ok(elapsed > 0)
		assert.equal(result, Math.round(chunk.length * 8 / (elapsed * 1000) * 100) / 100)
	})
})

test('opt-in native HTTP and TLS lifecycle preserves real acknowledgement and socket cleanup', { timeout: 15000 }, async () => {
	for (const tls of [false, true]) {
		let bytes = 0
		const events = []
		await withServer((req, res) => {
			req.on('data', chunk => { bytes += chunk.length })
			req.on('end', () => { res.writeHead(204); res.end() })
		}, async url => {
			const response = await uploadTransport(url, {
				body: new Uint8Array(65536), headers: {}, awaitClose: true,
				onLifecycle: event => events.push(event.type),
			}, tls ? { httpsRequest: (target, opts, callback) => httpsRequest(target, { ...opts, ca: cert }, callback) } : {})
			assert.equal(response.status, 204)
			await response.body.cancel()
			assert.equal(bytes, 65536)
			assert.equal(events.filter(event => event === 'submitted').length, 1)
			assert.equal(events.filter(event => event === 'finish').length, 1)
			assert.equal(events.at(-1), 'response')
			assert.ok(events.indexOf('finish') < events.indexOf('response'))
			assert.ok(events.filter(event => event === 'ready').length <= 1)
			if (events.includes('ready')) assert.ok(events.indexOf('ready') < events.indexOf('finish'))
			assert.ok(!events.includes('capability-lost'))
		}, tls ? { key, cert } : undefined)
	}
})
