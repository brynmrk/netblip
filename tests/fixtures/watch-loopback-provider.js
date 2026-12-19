import http from 'node:http'
import https from 'node:https'
import { syncBuiltinESMExports } from 'node:module'

const base = process.env.NETBLIP_TEST_LOOPBACK
if (!base) throw new Error('Missing loopback fixture address')
function route(target, stage) {
	const url = new URL(target)
	if (url.origin !== 'https://speed.cloudflare.com') throw new Error('Unexpected provider origin')
	return new URL('/' + stage, base)
}
const originalFetch = globalThis.fetch
globalThis.fetch = (target, options) => {
	const url = new URL(target)
	if (url.pathname !== '/__down') throw new Error('Unexpected fetch path')
	return originalFetch(route(url, url.searchParams.get('bytes') === '0' ? 'latency' : 'download'), options)
}
https.request = (target, options, callback) => {
	if (new URL(target).pathname !== '/__up') throw new Error('Unexpected upload path')
	return http.request(route(target, 'upload'), options, callback)
}
syncBuiltinESMExports()
