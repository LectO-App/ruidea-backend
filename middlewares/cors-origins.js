// The CORS allowlist from CORS_ORIGINS: comma-separated origins, each either exact
// (https://pasaporte.dea.ong) or with a leading "*." that stands for one subdomain label
// (https://*.ruidea.pages.dev, for the front end's preview and branch-alias hosts on staging).

const escape = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const LABEL = '[a-z0-9](?:[a-z0-9-]*[a-z0-9])?';

const originMatcher = value => {
	const patterns = String(value || '')
		.split(',')
		.map(o => o.trim())
		.filter(Boolean)
		.map(o => new RegExp(`^${escape(o).replace('://\\*\\.', `://${LABEL}\\.`)}$`));
	return origin => patterns.some(p => p.test(origin));
};

module.exports = { originMatcher };
