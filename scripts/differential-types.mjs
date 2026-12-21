// Called only in published typed jobs, reusing their independently verified
// registry installation and exact pinned compiler. Candidate is packed and
// installed separately, not resolved from checkout declarations.
import assert from 'node:assert/strict'
import { mkdir, readFile, writeFile, realpath } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { join } from 'node:path'

export async function verifyTypeCompatibility({ root, bare, installed, npm, tsc, baseConfig, pairs, version }) {
	const reference = join(bare, 'candidate')
	await mkdir(reference)
	const { stdout } = await npm(['pack', '--json', '--ignore-scripts', '--pack-destination', reference], root)
	const [archive] = JSON.parse(stdout)
	const tarball = join(reference, archive.filename)
	const integrity = 'sha512-' + createHash('sha512').update(await readFile(tarball)).digest('base64')
	await writeFile(join(reference, 'package.json'), JSON.stringify({ name: 'compatibility-candidate-types', private: true, type: 'module' }))
	await npm(['install', '--offline', '--ignore-scripts', '--no-audit', '--no-fund', '--save-exact', tarball], reference)
	const candidate = join(reference, 'node_modules', 'netblip')
	const lock = JSON.parse(await readFile(join(reference, 'package-lock.json'), 'utf8'))
	assert.equal(lock.packages['node_modules/netblip'].integrity, integrity)
	const manifest = JSON.parse(await readFile(join(candidate, 'package.json'), 'utf8'))
	assert.equal(manifest.version, JSON.parse(await readFile(join(root, 'package.json'), 'utf8')).version)
	assert.deepEqual(manifest.exports, { '.': { types: './src/index.d.ts', default: './src/index.js' } })
	assert.equal(manifest.name, 'netblip')
	// TypeScript redirects equal package IDs (name/version) to one physical
	// declaration set, even with separate installs. After verifying identity,
	// give ONLY the disposable candidate manifest a distinct test package ID.
	// The package directory, root specifier, exports and declaration bytes stay
	// unchanged. Existing candidate typed jobs check the unmodified identity.
	await writeFile(join(candidate, 'package.json'), JSON.stringify({ ...manifest, name: 'netblip-differential-candidate' }))
	await writeFile(join(reference, 'bridge.ts'), "export * from 'netblip'\nexport { default } from 'netblip'\n")
	const declarations = ['index.d.ts', 'measurement-types.d.ts']
	const types = []
	for (const file of declarations) {
		const original = await readFile(join(installed, 'src', file), 'utf8')
		types.push(...[...original.matchAll(/^export (?:type|interface) (\w+)/gm)].map(match => match[1]))
	}
	assert.equal(types.length, 44)
	assert.equal(new Set(types).size, 44)
	const expressions = [...types, 'QualityMetrics<number>', 'QualityMetrics<null>', 'QualityMetrics<number | null>']
	const source = [
		"import type * as Published from 'netblip'",
		"import type * as Candidate from './candidate/bridge.js'",
		"type IsAny<Value> = 0 extends (1 & Value) ? true : false",
		"type Equal<Left, Right> = IsAny<Left> extends true ? false : IsAny<Right> extends true ? false :",
		"  (<Value>() => Value extends Left ? 1 : 2) extends (<Value>() => Value extends Right ? 1 : 2) ?",
		"  (<Value>() => Value extends Right ? 1 : 2) extends (<Value>() => Value extends Left ? 1 : 2) ? true : false : false",
		"type RequireTrue<Value extends true> = Value",
		...expressions.map((type, index) => 'type Check' + index + ' = RequireTrue<Equal<Published.' + type + ', Candidate.' + type + '>>'),
		...['speedtest', 'loadHistory', 'computeTrends', 'default'].map((name, index) => 'type RuntimeCheck' + index + ' = RequireTrue<Equal<typeof Published.' + name + ', typeof Candidate.' + name + '>>'),
	].join('\n') + '\n'
	await writeFile(join(bare, 'differential.ts'), source)
	async function config(module, moduleResolution) {
		await writeFile(join(bare, 'tsconfig.json'), JSON.stringify({ compilerOptions: { ...baseConfig, module, moduleResolution, types: [] }, files: ['differential.ts'] }))
	}
	for (const [module, resolution] of pairs) {
		await config(module, resolution)
		const result = await tsc(['-p', 'tsconfig.json', '--listFiles', '--pretty', 'false'], bare)
		const paths = (result.stdout + result.stderr).split(/\r?\n/).map(line => line.trim().replaceAll('\\', '/'))
		for (const packageDir of [installed, candidate]) for (const file of declarations) {
			const expected = (await realpath(join(packageDir, 'src', file))).replaceAll('\\', '/')
			assert.ok(paths.some(path => process.platform === 'win32' ? path.toLowerCase() === expected.toLowerCase() : path === expected), 'Missing installed declaration: ' + expected)
		}
		console.log('Differential types passed: 44 names, 3 generic instantiations, 4 value types (' + version + ', ' + resolution + ')')
	}
	await config('NodeNext', 'NodeNext')
	const path = join(candidate, 'src', 'measurement-types.d.ts')
	const original = await readFile(path, 'utf8')
	assert.ok(original.includes('provider?: Provider'))
	try {
		await writeFile(path, original.replace('provider?: Provider', "provider?: 'cloudflare'"))
		await assert.rejects(tsc(['-p', 'tsconfig.json', '--pretty', 'false'], bare, true), error => (error.code === 1 || error.code === 2) && /differential\.ts.*TS2344/.test(error.stdout + error.stderr), 'Narrowed candidate inputs must fail differential type checks')
		console.log('Differential type fault rejected: narrowed provider input (' + version + ')')
	} finally { await writeFile(path, original) }
	await tsc(['-p', 'tsconfig.json', '--pretty', 'false'], bare)
}
