// Fills an empty staging database with synthetic applicants, a verifier key and the passport
// counter, and prints the admin login to set on the staging container app (the admin is not
// a database row: USER_ADMIN and CLAVE_HASHEADA_ADMIN). See docs/STAGING.md.
// Usage: DATABASE_URL=<staging database> npm run db:seed:staging [-- --force]
// Refuses with NODE_ENV=production and on the production database server (no --force for either),
// and when any table already has rows unless --force.
require('dotenv/config');
const crypto = require('crypto');
const bcrypt = require('bcrypt');
const { getPrisma } = require('../db/prisma');
const { newObjectId } = require('../db/objectId');
const { hashKey } = require('../functions/verifier');
const { refuseEnvironment, refuseData, buildSeed, VERIFIER_NOMBRE } = require('./lib/seed-staging');

const ADMIN_USER = 'admin-staging';

(async () => {
	const envReason = refuseEnvironment({ nodeEnv: process.env.NODE_ENV, databaseUrl: process.env.DATABASE_URL });
	if (envReason) {
		console.error(envReason);
		process.exit(1);
	}

	const prisma = getPrisma();
	const [usuarios, verifiers, counters, auditlogs] = await Promise.all([
		prisma.usuario.count(),
		prisma.verifier.count(),
		prisma.counter.count(),
		prisma.auditLog.count(),
	]);
	const dataReason = refuseData({ counts: { usuarios, verifiers, counters, auditlogs }, force: process.argv.includes('--force') });
	if (dataReason) {
		console.error(dataReason);
		await prisma.$disconnect();
		process.exit(1);
	}

	const applicantPassword = crypto.randomBytes(12).toString('base64url');
	const adminPassword = crypto.randomBytes(18).toString('base64url');
	const verifierKey = crypto.randomBytes(24).toString('base64url');
	const seed = buildSeed({ passwordHash: await bcrypt.hash(applicantPassword, 10) });

	await prisma.$transaction([
		prisma.usuario.createMany({ data: seed.usuarios, skipDuplicates: true }),
		prisma.counter.upsert({ where: { id: seed.counter.id }, create: seed.counter, update: {} }),
		prisma.verifier.create({ data: { id: newObjectId(), nombre: VERIFIER_NOMBRE, keyHash: hashKey(verifierKey) } }),
	]);
	await prisma.$disconnect();

	console.log(`Seeded ${seed.usuarios.length} synthetic applicants and the verifier "${VERIFIER_NOMBRE}".`);
	console.log('Shown once; store them now:');
	console.log(`  Applicant logins: ${seed.usuarios.map(u => u.correoElectronico).join(', ')}`);
	console.log(`  Applicant password (all of them): ${applicantPassword}`);
	console.log(`  X-Verifier-Key: ${verifierKey}`);
	console.log(`  Admin login: ${ADMIN_USER} / ${adminPassword}`);
	console.log('Set these on the staging container app:');
	console.log(`  USER_ADMIN=${ADMIN_USER}`);
	console.log(`  CLAVE_HASHEADA_ADMIN=${await bcrypt.hash(adminPassword, 10)}`);
})().catch(err => {
	console.error(err);
	process.exit(1);
});
