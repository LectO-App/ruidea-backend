// Pure helpers for scripts/seed-staging.js (no I/O; unit-tested in test/seed-staging.test.js).
// Every value is synthetic: names say "Prueba", emails are @example.com (reserved, RFC 2606),
// DNIs are 0000000N with the right check letter, and there are no phone numbers or files.

const { newObjectId } = require('../../db/objectId');

// Tables the seed refuses to touch when any of them already holds rows.
const SEED_TABLES = ['usuarios', 'verifiers', 'counters', 'auditlogs'];

const VERIFIER_NOMBRE = 'Verificador de prueba (staging)';

const DNI_LETTERS = 'TRWAGMYFPDXBNJZSQVHLCKE';
const syntheticDni = n => String(n).padStart(8, '0') + DNI_LETTERS[n % 23];

// The production Postgres server (database ruidea). --force only skips the empty-tables check,
// so this host check is what stops a laptop run from writing fake applicants into production.
const PRODUCTION_DB_SERVERS = ['pg-disfam-stg-e6bc0b'];

const databaseHost = databaseUrl => {
	try {
		return new URL(databaseUrl).hostname.toLowerCase();
	} catch {
		return '';
	}
};

const refuseEnvironment = ({ nodeEnv, databaseUrl }) => {
	if (nodeEnv === 'production') return 'NODE_ENV=production: the staging seed never runs in production.';
	if (!databaseUrl) return 'DATABASE_URL is not set.';
	const host = databaseHost(databaseUrl);
	if (!host) return 'DATABASE_URL is not a valid URL.';
	const server = host.split('.')[0];
	if (PRODUCTION_DB_SERVERS.includes(server)) {
		return `DATABASE_URL names the production server ${server}: the staging seed never runs there.`;
	}
	return null;
};

const refuseData = ({ counts, force }) => {
	const used = SEED_TABLES.filter(t => counts[t] > 0);
	if (used.length && !force) {
		return `The database already has data (${used.map(t => `${t}: ${counts[t]}`).join(', ')}). Run with --force to add the seed anyway.`;
	}
	return null;
};

// [estado, nombre, diagnóstico, numeroPasaporte, tutor]
const APPLICANTS = [
	['borrador', 'Uno', { dislexia: true }, -1, false],
	['pendiente', 'Dos', { discalculia: true }, -1, false],
	['pendiente', 'Tres', { tdah: true, dislexia: true }, -1, true],
	['revision', 'Cuatro', { disortografia: true }, -1, false],
	['aceptado', 'Cinco', { dislexia: true }, 1001, false],
	['aceptado', 'Seis', { dispraxia: true, tdah: true }, 1002, true],
	['rechazado', 'Siete', { discalculia: true }, -1, false],
];

const DAY = 24 * 60 * 60 * 1000;

const buildSeed = ({ passwordHash, now = new Date() }) => {
	const usuarios = APPLICANTS.map(([estado, nombre, diagnostico, numeroPasaporte, tutor], i) => {
		const n = i + 1;
		const created = new Date(now.getTime() - (30 - n) * DAY);
		return {
			id: newObjectId(),
			nombre: `Prueba ${nombre}`,
			apellidos: 'Sintética Staging',
			paisResidencia: 'España',
			localidadResidencia: 'Localidad de Prueba',
			lugarNacimiento: 'Lugar de Prueba',
			tipoDocumento: 'dni',
			numeroDocumento: syntheticDni(n),
			fechaNacimiento: new Date(Date.UTC(tutor ? 2015 : 1995, i % 12, 1 + n)),
			correoElectronico: `prueba.${n}+${estado}@example.com`,
			numeroTelefono: null,
			dislexia: Boolean(diagnostico.dislexia),
			discalculia: Boolean(diagnostico.discalculia),
			disortografia: Boolean(diagnostico.disortografia),
			dispraxia: Boolean(diagnostico.dispraxia),
			tdah: Boolean(diagnostico.tdah),
			esTutor: tutor,
			tutorNombre: tutor ? 'Tutora de Prueba' : '',
			tutorApellidos: tutor ? 'Sintética Staging' : '',
			tutorParentesco: tutor ? 'madre' : '',
			password: passwordHash,
			emailVerificado: true,
			fechaCreacion: created,
			estado,
			mensajeMedico: estado === 'rechazado' || estado === 'revision' ? 'Mensaje de prueba: falta un informe (dato sintético).' : '',
			numeroPasaporte,
			aceptoRecibirInfo: false,
			aceptoSolicitud: estado !== 'borrador',
			fechaConsentimiento: estado !== 'borrador' ? created : null,
			fechaEnvio: estado !== 'borrador' ? new Date(created.getTime() + DAY) : null,
			archivoBlob: '',
		};
	});
	const issued = usuarios.map(u => u.numeroPasaporte).filter(p => p >= 1000);
	return { usuarios, counter: { id: 'passport', seq: Math.max(1000, ...issued) } };
};

module.exports = { SEED_TABLES, VERIFIER_NOMBRE, refuseEnvironment, refuseData, buildSeed };
