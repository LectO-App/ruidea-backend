const { test } = require('node:test');
const assert = require('node:assert');

const { originMatcher } = require('../middlewares/cors-origins');

test('exact origins match only themselves', () => {
	const allowed = originMatcher('https://front.example.test, http://localhost:3000');
	assert.ok(allowed('https://front.example.test'));
	assert.ok(allowed('http://localhost:3000'));
	assert.ok(!allowed('https://front.example.test.evil.test'));
	assert.ok(!allowed('http://front.example.test'));
	assert.ok(!allowed('http://localhost:3001'));
});

test('a *. entry matches one subdomain label of that host', () => {
	const allowed = originMatcher('https://*.ruidea.pages.dev');
	assert.ok(allowed('https://abc123.ruidea.pages.dev'));
	assert.ok(allowed('https://claude-gon-96-staging.ruidea.pages.dev'));
	assert.ok(!allowed('https://ruidea.pages.dev'));
	assert.ok(!allowed('https://a.b.ruidea.pages.dev'));
	assert.ok(!allowed('https://evilruidea.pages.dev'));
	assert.ok(!allowed('https://abc.ruidea.pages.dev.evil.test'));
	assert.ok(!allowed('http://abc.ruidea.pages.dev'));
	assert.ok(!allowed('https://abc.ruidea.pages.dev:8443'));
	assert.ok(!allowed('https://-abc.ruidea.pages.dev'));
});

test('dots in an entry are literal', () => {
	const allowed = originMatcher('https://*.ruidea.pages.dev,https://front.example.test');
	assert.ok(!allowed('https://abc.ruideaxpages.dev'));
	assert.ok(!allowed('https://frontxexample.test'));
});

test('an empty or unset list allows nothing', () => {
	for (const value of ['', undefined, ' , ']) {
		const allowed = originMatcher(value);
		assert.ok(!allowed('https://front.example.test'));
		assert.ok(!allowed(''));
	}
});
