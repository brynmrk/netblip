// Test-only child-process transport. No public-provider traffic is permitted.
const assert = require('node:assert/strict')
const { writeFileSync } = require('node:fs')
const http = require('node:http')
const https = require('node:https')
const { syncBuiltinESMExports } = require('node:module')
const base = process.env.COMPAT_BASE
assert.ok(base && new URL(base).hostname === '127.0.0.1')
const observations = []
const unexpected = []
globalThis.compatibilityRequests = observations
globalThis.compatibilityUnexpected = unexpected
globalThis.compatibilityFastMode = 'success'

function deny(url) {
	unexpected.push(String(url))
	throw new Error('Unexpected compatibility transport: ' + url)
}

function stall(signal) {
	return new Promise((resolve, reject) => {
		if (signal.aborted) return reject(signal.reason)
		signal.addEventListener('abort', () => reject(signal.reason), { once: true })
	})
}

globalThis.fetch = async function fixtureFetch(input, options = {}) {
	const url = new URL(input)
	const method = options.method ?? 'GET'
	observations.push({ url: url.href, method, bytes: options.body?.byteLength ?? 0 })
	options.signal?.throwIfAborted()
	if (url.href === 'https://fast.com/') {
		if (globalThis.compatibilityFastMode === 'stall') return stall(options.signal)
		if (globalThis.compatibilityFastMode === 'fallback') return new Response('', { status: 503 })
		return new Response('<script src="/app-abc123.js"></script>')
	}
	if (url.href === 'https://fast.com/app-abc123.js') return new Response('token: "fixtureToken"')
	if (url.hostname === 'api.fast.com' && url.pathname === '/netflix/speedtest/v2') {
		return Response.json({ targets: [{ url: 'https://example.nflxvideo.net/range/0-0' }] })
	}
	if (url.href === 'https://example.nflxvideo.net/range/0-0') {
		return new Response(Uint8Array.of(1), { status: 206, headers: { 'Content-Range': 'bytes 0-0/1', 'Content-Length': '1' } })
	}
	if (url.origin !== base && url.hostname !== 'speed.cloudflare.com') return deny(url.href)
	if (url.pathname === '/stall') return stall(options.signal)
	if (url.pathname === '/fail') return new Response('', { status: 503 })
	if (method === 'HEAD') return new Response(null, { status: 200 })
	if (method === 'POST') return new Response('ok')
	return new Response(new Uint8Array(65536))
}

// Adaptive uploads use native http.request rather than fetch. Only the
// parent-owned loopback server is permitted; no DNS or TLS fallback.
const originalRequest = http.request
http.request = function guardedRequest(target, ...args) {
	if (!(target instanceof URL) || target.origin !== base) return deny(target)
	observations.push({ url: target.href, method: 'POST', bytes: Number(args[0]?.headers?.['Content-Length']) })
	return originalRequest.call(this, target, ...args)
}
https.request = function guardedHttps(target) { return deny(target) }
syncBuiltinESMExports()

// Watch is exercised in a disposable child; emit a signal event after the
// first alert rather than relying on nonportable Windows process signals.
if (process.env.COMPAT_STOP_WATCH === '1') {
	const write = process.stdout.write
	let stopped = false
	process.stdout.write = function (chunk, ...args) {
		const result = write.call(this, chunk, ...args)
		if (!stopped && String(chunk).includes('ALERT: Download')) {
			stopped = true
			queueMicrotask(() => process.emit('SIGINT'))
		}
		return result
	}
}
process.on('exit', () => {
	if (process.env.COMPAT_TRACE) writeFileSync(process.env.COMPAT_TRACE, JSON.stringify({ observations, unexpected }))
	assert.deepEqual(unexpected, [], 'No unplanned network requests')
})
