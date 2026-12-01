const { test } = require('node:test');
const assert = require('node:assert');

const { refuseEnvironment, refuseData, buildSeed, SEED_TABLES } = require('../scripts/lib/seed-staging');
const { isValidDocumento } = require('../validation/identity');

const empty = Object.fromEntries(SEED_TABLES.map(t => [t, 0]));

test('an empty database outside production may be seeded', () => {
	assert.equal(refuseEnvironment({ nodeEnv: undefined, databaseUrl: 'postgres://x' }), null);
	assert.equal(refuseEnvironment({ nodeEnv: 'development', databaseUrl: 'postgres://x' }), null);
	assert.equal(refuseData({ counts: empty, force: false }), null);
});

test('NODE_ENV=production refuses (there is no force for it)', () => {
	assert.match(refuseEnvironment({ nodeEnv: 'production', databaseUrl: 'postgres://x' }), /NODE_ENV=production/);
});

test('the production database server refuses, in any letter case (there is no force for it)', () => {
	for (const url of [
		'postgresql://u:p@pg-disfam-stg-e6bc0b.postgres.database.azure.com:5432/ruidea?sslmode=require',
		'postgresql://u:p@PG-DISFAM-STG-E6BC0B.postgres.database.azure.com/ruidea',
	]) {
		assert.match(refuseEnvironment({ nodeEnv: undefined, databaseUrl: url }), /production server/);
	}
	assert.equal(
		refuseEnvironment({ nodeEnv: undefined, databaseUrl: 'postgresql://u:p@pg-ruidea-staging.postgres.database.azure.com/ruidea' }),
		null,
	);
});

test('a DATABASE_URL that is not a URL refuses', () => {
	assert.match(refuseEnvironment({ nodeEnv: undefined, databaseUrl: 'not a url' }), /not a valid URL/);
});

test('a missing DATABASE_URL refuses', () => {
	assert.match(refuseEnvironment({ nodeEnv: undefined, databaseUrl: '' }), /DATABASE_URL/);
});

test('any non-empty table refuses unless forced, and names the tables', () => {
	for (const table of SEED_TABLES) {
		const counts = { ...empty, [table]: 3 };
		assert.match(refuseData({ counts, force: false }), new RegExp(`${table}: 3`));
		assert.equal(refuseData({ counts, force: true }), null);
	}
});

test('the seed is clearly synthetic and covers every review state', () => {
	const seed = buildSeed({ passwordHash: 'HASH' });
	const estados = new Set(seed.usuarios.map(u => u.estado));
	for (const estado of ['borrador', 'pendiente', 'revision', 'aceptado', 'rechazado']) assert.ok(estados.has(estado), estado);

	for (const u of seed.usuarios) {
		assert.match(u.id, /^[0-9a-f]{24}$/);
		assert.match(u.correoElectronico, /^[a-z0-9.+-]+@example\.com$/);
		assert.match(`${u.nombre} ${u.apellidos}`, /Prueba/);
		assert.equal(u.password, 'HASH');
		assert.equal(u.numeroTelefono, null);
		assert.equal(u.archivoBlob, '');
		assert.match(u.numeroDocumento, /^0{6}\d\d[A-Z]$/);
		assert.ok(isValidDocumento('dni', u.numeroDocumento, u.paisResidencia), u.numeroDocumento);
	}
	assert.equal(new Set(seed.usuarios.map(u => u.correoElectronico)).size, seed.usuarios.length);
});

test('only accepted applicants have a passport number, and the counter is past them', () => {
	const seed = buildSeed({ passwordHash: 'HASH' });
	const issued = seed.usuarios.filter(u => u.numeroPasaporte >= 1000);
	assert.ok(issued.length >= 1);
	assert.ok(issued.every(u => u.estado === 'aceptado'));
	assert.ok(seed.usuarios.filter(u => u.estado !== 'aceptado').every(u => u.numeroPasaporte === -1));
	assert.equal(seed.counter.id, 'passport');
	assert.equal(seed.counter.seq, Math.max(...issued.map(u => u.numeroPasaporte)));
});

test('drafts have no submission date; submitted applications do', () => {
	const seed = buildSeed({ passwordHash: 'HASH' });
	for (const u of seed.usuarios) {
		if (u.estado === 'borrador') assert.equal(u.fechaEnvio, null);
		else assert.ok(u.fechaEnvio instanceof Date);
	}
});

// Runs scripts/seed-staging.js with a fake Prisma preloaded: FAKE_COUNTS sets every table's
// row count, and each write is appended to FAKE_LOG.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const PRELOAD = `
const fs = require('fs');
const log = op => fs.appendFileSync(process.env.FAKE_LOG, op + '\\n');
const count = async () => Number(process.env.FAKE_COUNTS);
const write = op => args => { log(op + ' ' + JSON.stringify(args)); return { op }; };
const fake = {
	usuario: { count, createMany: write('usuario.createMany') },
	verifier: { count, create: write('verifier.create') },
	counter: { count, upsert: write('counter.upsert') },
	auditLog: { count },
	$transaction: async ops => { log('transaction ' + ops.length); return ops; },
	$disconnect: async () => {},
};
require(${JSON.stringify(path.join(__dirname, '..', 'db', 'prisma.js'))}).getPrisma = () => fake;
`;

const runSeed = (env, args = []) => {
	const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'seed-test-'));
	fs.writeFileSync(path.join(dir, 'preload.js'), PRELOAD);
	const logFile = path.join(dir, 'log');
	fs.writeFileSync(logFile, '');
	const base = { ...process.env };
	delete base.NODE_ENV;
	const result = spawnSync(process.execPath, ['-r', path.join(dir, 'preload.js'), path.join(__dirname, '..', 'scripts', 'seed-staging.js'), ...args], {
		encoding: 'utf8',
		cwd: dir,
		env: { ...base, DATABASE_URL: 'postgres://fake/staging', FAKE_COUNTS: '0', FAKE_LOG: logFile, ...env },
	});
	const writes = fs.readFileSync(logFile, 'utf8').trim().split('\n').filter(Boolean);
	fs.rmSync(dir, { recursive: true, force: true });
	return { ...result, writes };
};

test('seed script: writes every row in one transaction and prints the logins once', () => {
	const { status, stdout, writes } = runSeed({});
	assert.equal(status, 0);
	assert.equal(writes.at(-1), 'transaction 3');
	assert.ok(writes.some(w => w.startsWith('usuario.createMany ') && w.includes('@example.com')));
	assert.ok(writes.some(w => w.startsWith('verifier.create ')));
	assert.match(stdout, /X-Verifier-Key: \S{32}/);
	assert.match(stdout, /CLAVE_HASHEADA_ADMIN=\$2[ab]\$10\$/);
	assert.ok(!writes.join('\n').includes(stdout.match(/X-Verifier-Key: (\S+)/)[1]), 'only the key hash is stored');
});

test('seed script: refuses a non-empty database without writing, and --force overrides it', () => {
	const refused = runSeed({ FAKE_COUNTS: '5' });
	assert.equal(refused.status, 1);
	assert.match(refused.stderr, /already has data/);
	assert.deepEqual(refused.writes, []);

	const forced = runSeed({ FAKE_COUNTS: '5' }, ['--force']);
	assert.equal(forced.status, 0);
	assert.equal(forced.writes.at(-1), 'transaction 3');
});

test('seed script: NODE_ENV=production refuses without writing, even with --force', () => {
	const { status, stderr, writes } = runSeed({ NODE_ENV: 'production' }, ['--force']);
	assert.equal(status, 1);
	assert.match(stderr, /NODE_ENV=production/);
	assert.deepEqual(writes, []);
});
