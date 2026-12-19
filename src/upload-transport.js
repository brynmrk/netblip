import { request as httpRequest } from 'node:http'
import { request as httpsRequest } from 'node:https'

// Require local request-body completion before accepting response headers.
// 'finish' means handed to the OS, not confirmed received by the server.
export function uploadTransport(url, options, dependencies = {}) {
	return new Promise((resolve, reject) => {
		const target = new URL(url)
		const request = target.protocol === 'https:' ? (dependencies.httpsRequest ?? httpsRequest) : target.protocol === 'http:' ? (dependencies.httpRequest ?? httpRequest) : null
		if (!request) throw new Error('Unsupported upload protocol')
		const lifecycle = typeof options.onLifecycle === 'function' ? createUploadLifecycle(options, target.protocol === 'https:') : null
		let finished = false
		let settled = false
		let closed = false
		let resolveClosed
		const closure = new Promise(resolve => { resolveClosed = resolve })
		function fail(error) {
			if (options.awaitClose && !closed) closure.then(() => reject(error))
			else reject(error)
		}
		const req = request(target, {
			method: 'POST',
			agent: false,
			signal: options.signal,
			headers: { ...options.headers, 'Content-Length': options.body.byteLength, 'Cache-Control': 'no-store' },
		}, response => {
			lifecycle?.terminal('response')
			response.on('error', () => {})
			if (settled || !finished) {
				response.destroy()
				req.destroy()
				settled = true
				fail(new Error('Upload response arrived before request body completion'))
				return
			}
			settled = true
			resolve({ status: response.statusCode, body: { cancel() { response.destroy(); req.destroy(); return options.awaitClose ? closure : undefined } } })
		})
		req.on('error', error => { lifecycle?.terminal('error'); settled = true; req.destroy(); fail(error) })
		req.once('close', () => {
			lifecycle?.terminal('close')
			closed = true
			resolveClosed()
			if (!settled) { settled = true; reject(new Error('Upload request closed before response')) }
		})
		req.once('finish', () => { finished = true; lifecycle?.finish() })
		lifecycle?.attach(req)
		try {
			req.end(options.body)
			lifecycle?.submitted()
		} catch (error) {
			if (lifecycle) {
				lifecycle.terminal('error')
				// Reject with the original synchronous write error; dispose the
				// request owned by the opt-in transport.
				settled = true
				try { req.destroy() } catch {}
			}
			throw error
		}
	})
}

// Only the opt-in internal caller installs lifecycle observers. Native
// acknowledgement semantics and write scheduling remain unchanged.
uploadTransport.supportsLifecycle = true

function createUploadLifecycle(options, tls) {
	let req
	let socket
	let readinessEvent
	let ready = false
	let finished = false
	let terminal = false

	function emit(type) {
		// Instrumentation must not introduce a throughput error.
		try { options.onLifecycle({ type }) } catch {
			try { options.onLifecycle({ type: 'capability-lost' }) } catch {}
		}
	}
	function detachSocket() {
		req?.removeListener('socket', onSocket)
		if (socket) {
			if (readinessEvent) socket.removeListener(readinessEvent, onReady)
			socket.removeListener('close', onSocketClose)
			socket.removeListener('error', onSocketError)
			socket = undefined
		}
	}
	function onReady() {
		if (ready || finished || terminal || req?.writableFinished || socket?.destroyed) return
		ready = true
		emit('ready')
	}
	function onSocketClose() { end('close') }
	function onSocketError() { end('error') }
	function onSocket(value) {
		if (finished || terminal) return
		if (!value || typeof value.once !== 'function' || typeof value.removeListener !== 'function' ||
			(tls && value.encrypted !== true) || (!tls && typeof value.connecting !== 'boolean')) {
			end('capability-lost')
			return
		}
		if (value.destroyed) { end('close'); return }
		socket = value
		readinessEvent = tls ? 'secureConnect' : 'connect'
		socket.once('close', onSocketClose)
		socket.once('error', onSocketError)
		// For TLS, TCP connection alone is not readiness. A newly created
		// socket emits secureConnect; authorized=true also proves TLS ready.
		if (tls ? socket.authorized === true : socket.connecting === false) onReady()
		else socket.once(readinessEvent, onReady)
	}
	function abort() { end('abort') }
	function end(type) {
		if (terminal) return
		terminal = true
		detachSocket()
		options.signal?.removeEventListener('abort', abort)
		emit(type)
	}
	return {
		attach(request) {
			req = request
			req.once('socket', onSocket)
			options.signal?.addEventListener('abort', abort, { once: true })
			if (options.signal?.aborted) abort()
		},
		submitted() { if (!terminal) emit('submitted') },
		finish() {
			if (finished || terminal) return
			finished = true
			detachSocket()
			emit('finish')
		},
		terminal: end,
	}
}
