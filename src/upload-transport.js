import { request as httpRequest } from 'node:http'
import { request as httpsRequest } from 'node:https'

// Require local request-body completion before accepting response headers.
// 'finish' means handed to the OS, not confirmed received by the server.
export function uploadTransport(url, options, dependencies = {}) {
	return new Promise((resolve, reject) => {
		const target = new URL(url)
		const request = target.protocol === 'https:' ? (dependencies.httpsRequest ?? httpsRequest) : target.protocol === 'http:' ? (dependencies.httpRequest ?? httpRequest) : null
		if (!request) throw new Error('Unsupported upload protocol')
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
		req.on('error', error => { settled = true; req.destroy(); fail(error) })
		req.once('close', () => {
			closed = true
			resolveClosed()
			if (!settled) { settled = true; reject(new Error('Upload request closed before response')) }
		})
		req.once('finish', () => { finished = true })
		req.end(options.body)
	})
}
