import { request as httpRequest } from 'node:http'
import { request as httpsRequest } from 'node:https'

// Require local request-body completion before accepting response headers.
// 'finish' means handed to the OS, not confirmed received by the server.
export function uploadTransport(url, options) {
	return new Promise((resolve, reject) => {
		const target = new URL(url)
		const request = target.protocol === 'https:' ? httpsRequest : target.protocol === 'http:' ? httpRequest : null
		if (!request) throw new Error('Unsupported upload protocol')
		let finished = false
		const req = request(target, {
			method: 'POST',
			agent: false,
			signal: options.signal,
			headers: { ...options.headers, 'Content-Length': options.body.byteLength, 'Cache-Control': 'no-store' },
		}, response => {
			response.on('error', () => {})
			if (!finished) {
				response.destroy()
				req.destroy()
				reject(new Error('Upload response arrived before request body completion'))
				return
			}
			resolve({ status: response.statusCode, body: { cancel() { response.destroy(); req.destroy() } } })
		})
		req.on('error', reject)
		req.once('finish', () => { finished = true })
		req.end(options.body)
	})
}
