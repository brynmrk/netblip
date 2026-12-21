import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { publishedVersion, publishedIntegrity } from './published-baseline.mjs'
import { verifyTypeCompatibility } from './differential-types.mjs'
import { promisify } from 'node:util'
import { cp, mkdir, readFile, realpath, rename, rm, writeFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { join, resolve, basename } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const exec = promisify(execFile)
const root = fileURLToPath(new URL('../', import.meta.url))
const fixtures = join(root, 'tests', 'types')
const tooling = join(fixtures, 'tooling')
const action = process.argv[2]
const version = process.argv[3]
const published = process.argv.includes('--published')
const workspace = resolve(process.argv[4] ?? '')
const pairs = [['Node16', 'Node16'], ['NodeNext', 'NodeNext'], ['ESNext', 'Bundler']]
const nodeMajors = ['18', '24'] // Locked Node typing fixtures; preserve existing compiler matrix
const emittedRuntimeMajors = ['18', '22', '24', '26']
const declarations = ['index.d.ts', 'measurement-types.d.ts']
const fixturePins = { 18: '18.19.130', 24: '24.10.1' }
assert.ok(['5.9.3', '7.1.2'].includes(version), 'Expected pinned compiler version')
assert.ok(process.argv[4] && basename(workspace) === 'netblip-typed-' + version + (published ? '-published' : ''), 'Expected dedicated temporary workspace')
assert.notEqual(workspace, root)
const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^(NETBLIP_|NODE_OPTIONS$|NODE_PATH$|NPM_CONFIG_)/i.test(key)))
Object.assign(env, { HOME: workspace, USERPROFILE: workspace, NETBLIP_CONFIG: join(workspace, 'config.json'), npm_config_cache: join(workspace, 'npm-cache'), npm_config_userconfig: join(workspace, 'empty.npmrc'), npm_config_globalconfig: join(workspace, 'global.npmrc') })
const npmCli = process.env.npm_execpath
function reportFailure(error, label) {
	console.error(label + ' failed (exit ' + error.code + ', signal ' + error.signal + ')')
	// Print subprocess output directly: Node's error inspection truncates
	// long traceResolution strings before the actual compiler diagnostics.
	const output = [error.stdout, error.stderr].filter(Boolean).join('\n')
	const diagnostics = output.split(/\r?\n/).filter(line => /\b(?:error|warning) TS\d+\b/i.test(line))
	for (const diagnostic of diagnostics) console.error(diagnostic)
	if (output) console.error(output)
}
async function run(executable, args, cwd, timeout = 60000, expectedFailure = false) {
	try {
		return await exec(executable, args, { cwd, env, timeout, maxBuffer: 16 * 1024 * 1024 })
	} catch (error) {
		if (!expectedFailure) reportFailure(error, executable + ' ' + args.join(' '))
		throw error
	}
}
function npm(args, cwd) {
	assert.ok(npmCli, 'Invoke via npm --prefix tests/types run packed')
	return run(process.execPath, [npmCli, ...args], cwd, 120000)
}
async function json(path, value) {
	await writeFile(path, JSON.stringify(value, null, '\t') + '\n')
}
function consumerDir(major) { return join(workspace, 'consumer-' + major) }
function compilerDir() { return version === '5.9.3' ? fixtures : join(tooling, 'ts7') }
async function installTool(directory, destination) {
	await mkdir(destination, { recursive: true })
	for (const file of ['package.json', 'package-lock.json']) await cp(join(directory, file), join(destination, file))
	const lock = JSON.parse(await readFile(join(destination, 'package-lock.json'), 'utf8'))
	for (const [path, entry] of Object.entries(lock.packages)) {
		if (!path) continue
		assert.ok(entry.version && entry.integrity && entry.resolved?.startsWith('https://registry.npmjs.org/'), 'Unpinned registry entry: ' + path)
	}
	await npm(['ci', '--ignore-scripts', '--no-audit', '--no-fund', '--registry=https://registry.npmjs.org'], destination)
	const audit = await npm(['audit', '--audit-level=high', '--registry=https://registry.npmjs.org'], destination)
	console.log(audit.stdout.trim())
}
// The Markdown fences are the source of truth: no duplicate hand-maintained
// TypeScript copies that could drift from the published examples.
const docExamples = [
	['README.md', 'fixed'],
	['docs/TYPESCRIPT_USAGE.md', 'adaptive'],
	['docs/TYPESCRIPT_USAGE.md', 'cancellation'],
	['docs/TYPESCRIPT_USAGE.md', 'history'],
	['docs/CONNECTION_QUALITY.md', 'quality'],
]
async function documentationSources(directory) {
	const sources = []
	for (const [path, name] of docExamples) {
		const markdown = (await readFile(join(root, path), 'utf8')).replaceAll('\r\n', '\n')
		const marker = '<!-- typed-example: ' + name + ' -->\n```ts\n'
		const parts = markdown.split(marker)
		assert.equal(parts.length, 2, 'Missing or duplicate documented example: ' + name)
		const end = parts[1].indexOf('\n```\n')
		assert.ok(end > 0, 'Unclosed documented example: ' + name)
		const body = parts[1].slice(0, end)
		assert.match(body, /from 'netblip'/)
		const file = 'docs-' + name + '.ts'
		await writeFile(join(directory, file), body + '\n')
		sources.push(file)
	}
	const config = JSON.parse(await readFile(join(directory, 'node_modules', 'netblip', 'netblip.config.example.json'), 'utf8'))
	const file = 'docs-config.ts'
	await writeFile(join(directory, file), "import type { NetblipConfig } from 'netblip'\nexport const config = " + JSON.stringify(config, null, '\t') + " satisfies NetblipConfig\n")
	return [...sources, file]
}
async function validateExampleConfig(installed) {
	const configPath = join(installed, 'netblip.config.example.json')
	// Candidate parity is byte-exact against its own checkout. The published
	// artifact is already SRI-pinned and must match its own installed defaults,
	// not a mutable checkout (which can also have CRLF on Windows).
	if (!published) assert.deepEqual(await readFile(configPath), await readFile(join(root, 'netblip.config.example.json')))
	// Test-only absolute file URL of the actual installed internal validator,
	// never a public deep import. No measurement or provider requests.
	const validator = pathToFileURL(join(installed, 'src', 'config.js')).href
	const code = "import assert from 'node:assert/strict'; import { readFileSync } from 'node:fs'; import { BUILTIN_DEFAULTS, resolveConfig } from " + JSON.stringify(validator) + "; process.env.NETBLIP_CONFIG = process.argv[1]; const config = JSON.parse(readFileSync(process.argv[1], 'utf8')); assert.deepEqual(config, BUILTIN_DEFAULTS); assert.deepEqual(resolveConfig(), config);"
	await run(process.execPath, ['--input-type=module', '-e', code, configPath], workspace)
	console.log('Installed example JSON matches runtime defaults and validator (' + version + ')')
}
async function prepare() {
	assert.equal(process.versions.node.split('.')[0], '24', 'Compiler host must be Node 24')
	// Create only a new directory; never recursively delete an existing input.
	await mkdir(workspace)
	await writeFile(env.NETBLIP_CONFIG, '{}')
	await writeFile(env.npm_config_userconfig, '')
	await writeFile(env.npm_config_globalconfig, '')
	const compiler = join(workspace, 'compiler')
	await installTool(compilerDir(), compiler)
	const compilerManifest = JSON.parse(await readFile(join(compiler, 'node_modules', 'typescript', 'package.json'), 'utf8'))
	assert.equal(compilerManifest.version, version)
	const bin = typeof compilerManifest.bin === 'string' ? compilerManifest.bin : compilerManifest.bin.tsc
	assert.ok(bin)
	const tscPath = join(compiler, 'node_modules', 'typescript', bin)
	function tsc(args, cwd, expectedFailure = false) { return run(process.execPath, [tscPath, ...args], cwd, 60000, expectedFailure) }
	const v = await tsc(['--version'], workspace)
	assert.equal(v.stdout.trim(), 'Version ' + version)
	console.log(v.stdout.trim())
	// Candidate identity follows the reviewed checkout, not the fixed
	// published baseline in packed-consumer.mjs. A future authorized version
	// bump must pass the same checks without changing the baseline.
	const manifest = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'))
	const lock = JSON.parse(await readFile(join(root, 'package-lock.json'), 'utf8'))
	assert.equal(manifest.name, 'netblip')
	assert.match(manifest.version, /^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)$/)
	assert.equal(lock.name, manifest.name)
	assert.equal(lock.packages[''].name, manifest.name)
	assert.equal(lock.version, manifest.version)
	assert.equal(lock.packages[''].version, manifest.version)
	// Registry mode fetches the exact verified artifact, not a pack of this checkout.
	const targetVersion = published ? publishedVersion : manifest.version
	const pack = await npm(['pack', '--json', '--ignore-scripts', '--pack-destination', workspace, ...(published ? [`netblip@${publishedVersion}`, '--registry=https://registry.npmjs.org'] : [])], root)
	const [archive] = JSON.parse(pack.stdout)
	assert.equal(archive.name, manifest.name)
	assert.equal(archive.version, targetVersion)
	assert.ok(archive.files.some(file => file.path === 'src/index.d.ts'))
	assert.ok(archive.files.some(file => file.path === 'src/measurement-types.d.ts'))
	assert.ok(!archive.files.some(file => /^(tests|scripts|node_modules|\.github)\//.test(file.path)))
	const tarball = join(workspace, archive.filename)
	if (published) {
		const actualIntegrity = 'sha512-' + createHash('sha512').update(await readFile(tarball)).digest('base64')
		assert.equal(actualIntegrity, publishedIntegrity, 'Registry tarball does not match independently verified integrity')
		console.log('Published registry tarball integrity verified (netblip@' + publishedVersion + ')')
	}
	const baseConfig = JSON.parse(await readFile(join(fixtures, 'tsconfig.json'), 'utf8')).compilerOptions
	async function setupConsumer(directory) {
		await mkdir(directory)
		await json(join(directory, 'package.json'), { name: 'netblip-typed-consumer', private: true, type: 'module' })
		await npm(['install', '--offline', '--ignore-scripts', '--no-audit', '--no-fund', '--save-exact', tarball], directory)
		const installed = join(directory, 'node_modules', 'netblip')
		const pkg = JSON.parse(await readFile(join(installed, 'package.json'), 'utf8'))
		assert.equal(pkg.name, manifest.name)
		assert.equal(pkg.version, targetVersion)
		assert.equal(pkg.types, './src/index.d.ts')
		assert.deepEqual(Object.keys(pkg.exports['.']), ['types', 'default'])
		assert.deepEqual(pkg.exports, { '.': { types: './src/index.d.ts', default: './src/index.js' } })
		for (const file of declarations) {
			const installedDeclaration = await readFile(join(installed, 'src', file))
			if (!published) assert.deepEqual(installedDeclaration, await readFile(join(root, 'src', file)))
		}
		return installed
	}
	async function check(directory, label, module, moduleResolution, sources, types, extra = {}) {
		const options = { ...baseConfig, module, moduleResolution, types, ...extra }
		await json(join(directory, 'tsconfig.json'), { compilerOptions: options, files: sources })
		console.log('Checking packed TypeScript ' + label + ' ' + moduleResolution + ' (' + version + ')')
		const result = await tsc(['-p', 'tsconfig.json', '--listFiles', '--traceResolution', '--pretty', 'false'], directory)
		const output = result.stdout + result.stderr
		// listFiles proves that both actual installed declaration files are in
		// the program, not just mentioned in a failed lookup trace.
		const lines = output.split(/\r?\n/).map(line => line.trim().replaceAll('\\', '/'))
		for (const file of declarations) {
			const expected = (await realpath(join(directory, 'node_modules', 'netblip', 'src', file))).replaceAll('\\', '/')
			assert.ok(lines.some(line => process.platform === 'win32' ? line.toLowerCase() === expected.toLowerCase() : line === expected), 'Declaration not in compiler program: ' + expected)
		}
		console.log('Packed TypeScript ' + label + ' ' + moduleResolution + ' passed (' + version + ')')
	}
	const bare = join(workspace, 'consumer-bare')
	const installed = await setupConsumer(bare)
	await validateExampleConfig(installed)
	// Preserve every accepted #105/#106 assertion and negative case, replacing
	// only the relative module specifier (including typeof import expressions).
	for (const file of ['measurement-cases.ts', 'history-cases.ts']) {
		const source = await readFile(join(fixtures, file), 'utf8')
		const rewritten = source.replaceAll("'../../src/index.js'", "'netblip'")
		assert.notEqual(source, rewritten)
		assert.ok(!rewritten.includes('../../src/index.js'))
		await writeFile(join(bare, file), rewritten)
	}
	await cp(join(fixtures, 'packed', 'boundary-cases.ts'), join(bare, 'boundary-cases.ts'))
	for (const [module, resolution] of pairs) {
		await check(bare, 'bare', module, resolution, ['measurement-cases.ts', 'history-cases.ts', 'boundary-cases.ts'], [])
	}
	// Explicit fault injection: a simple unsuppressed import must fail if the
	// installed declaration is absent or degraded to any. Restore before exit.
	const probe = join(bare, 'probe.ts')
	await writeFile(probe, "import { speedtest } from 'netblip'\ntype IsAny<Value> = 0 extends (1 & Value) ? true : false\ntype RequireFalse<Value extends false> = Value\ntype Check = RequireFalse<IsAny<typeof speedtest>>\n")
	const entry = join(installed, 'src', 'index.d.ts')
	const backup = entry + '.backup'
	await json(join(bare, 'tsconfig.json'), { compilerOptions: { ...baseConfig, module: 'NodeNext', moduleResolution: 'NodeNext', types: [] }, files: ['probe.ts'] })
	await tsc(['-p', 'tsconfig.json', '--pretty', 'false'], bare)
	await rename(entry, backup)
	try {
		await assert.rejects(tsc(['-p', 'tsconfig.json', '--pretty', 'false'], bare, true), error => {
			const matches = (error.code === 2 || error.code === 1) && /\bTS(?:7016|2307)\b/.test(error.stdout + error.stderr)
			if (!matches) reportFailure(error, 'Unexpected missing-declaration diagnostic')
			return matches
		})
		console.log('Missing declaration rejected (' + version + ')')
		await writeFile(entry, 'export const speedtest: any\n')
		await assert.rejects(tsc(['-p', 'tsconfig.json', '--pretty', 'false'], bare, true), error => {
			const matches = (error.code === 2 || error.code === 1) && /\bTS2344\b/.test(error.stdout + error.stderr)
			if (!matches) reportFailure(error, 'Unexpected any-declaration diagnostic')
			return matches
		})
		console.log('Any declaration rejected (' + version + ')')
	} finally {
		await rm(entry, { force: true })
		await rename(backup, entry)
	}
	if (published) await verifyTypeCompatibility({ root, workspace, bare, installed, npm, tsc, baseConfig, pairs, version })
	for (const major of nodeMajors) {
		const typesTool = join(workspace, 'node-types-' + major)
		await installTool(join(tooling, 'node' + major), typesTool)
		const nodeTypes = JSON.parse(await readFile(join(typesTool, 'node_modules', '@types', 'node', 'package.json'), 'utf8'))
		assert.equal(nodeTypes.version, fixturePins[major])
		const directory = consumerDir(major)
		await setupConsumer(directory)
		// The independently locked typings are consumer tooling only, not
		// dependencies of the package or the no-ambient fixture.
		for (const name of ['@types', 'undici-types']) await cp(join(typesTool, 'node_modules', name), join(directory, 'node_modules', name), { recursive: true })
		for (const file of ['native-signal.ts', 'runtime.ts']) await cp(join(fixtures, 'packed', file), join(directory, file))
		const docs = await documentationSources(directory)
		for (const [module, resolution] of pairs) {
			await check(directory, 'Node ' + major + ' signal', module, resolution, ['native-signal.ts', 'runtime.ts'], ['node'])
			await check(directory, 'docs Node ' + major, module, resolution, docs, ['node'])
			if (resolution !== 'Bundler') {
				await check(directory, 'Node ' + major + ' emit', module, resolution, ['runtime.ts'], ['node'], { noEmit: false, noEmitOnError: true, outDir: 'emit-' + resolution })
			}
		}
	}
	if (published) console.log('Published registry identity matches verified tarball and installed consumers (netblip@' + publishedVersion + ')')
	else console.log('Packed candidate identity matches checkout manifest, lock and installed consumers (' + manifest.name + '@' + manifest.version + ')')
	console.log('Packed TypeScript preparation passed (' + version + ')')
}
async function smoke(major) {
	assert.ok(emittedRuntimeMajors.includes(major))
	assert.equal(process.versions.node.split('.')[0], major)
	const sockets = new Set()
	const server = createServer((req, res) => {
		if (req.url === '/latency') return res.end()
		if (req.url === '/download') return res.end(Buffer.alloc(65536))
		if (req.url === '/upload') { req.resume(); return req.on('end', () => res.end('ok')) }
		res.writeHead(404).end()
	})
	server.on('connection', socket => { sockets.add(socket); socket.once('close', () => sockets.delete(socket)) })
	try {
		server.listen(0, '127.0.0.1')
		await once(server, 'listening')
		const base = 'http://127.0.0.1:' + server.address().port
		for (const resolution of ['Node16', 'NodeNext']) {
			// Node 22/26 execute the Node 24-typed emit, not an unpinned typings fixture.
			const typesMajor = nodeMajors.includes(major) ? major : '24'
			const directory = consumerDir(typesMajor)
			const output = join(directory, 'emit-' + resolution, 'runtime.js')
			const result = await run(process.execPath, [output, base, join(workspace, 'absent-history.json')], directory, 20000)
			assert.match(result.stdout, /Emitted ESM loopback passed/)
			console.log('Packed emitted ESM ' + version + ' ' + resolution + ' Node ' + major + ' (Node ' + typesMajor + ' types) passed')
		}
	} finally {
		for (const socket of sockets) socket.destroy()
		if (server.listening) await new Promise(resolve => server.close(resolve))
	}
}
if (action === 'prepare') await prepare()
else if (action === 'smoke') await smoke(process.argv[5])
else throw new Error('Expected prepare or smoke')
