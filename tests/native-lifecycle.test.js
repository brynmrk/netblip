import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { measureAdaptiveDownload } from '../src/adaptive-download.js'
import { measureAdaptiveUpload } from '../src/adaptive-upload.js'

async function withServer(handler, run) {
	const sockets = new Set()
	const server = createServer(handler)
	server.on('connection', socket => {
		sockets.add(socket)
		socket.once('close', () => sockets.delete(socket))
	})
	server.listen(0, '127.0.0.1')
	await once(server, 'listening')
	try {
		await run('http://127.0.0.1:' + server.address().port)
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
		await closure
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
		await closure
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
		await closure
	})
})
