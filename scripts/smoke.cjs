// Loads dist/ the way n8n does: from the paths in the "n8n" field of
// package.json. Run it after `npm run build`. It finds a wrong path or a
// wrong export name, which the tests (compiled on their own) do not see.
const assert = require('node:assert/strict');
const path = require('node:path');
const { test } = require('node:test');
const { n8n } = require('../package.json');

const root = path.resolve(__dirname, '..');

/** The class that a dist file exports. Its name is the file name before the first dot. */
function load(entry) {
	const exportName = path.basename(entry).split('.')[0];
	const Class = require(path.join(root, entry))[exportName];
	assert.equal(typeof Class, 'function', `${entry} must export ${exportName}`);
	return new Class();
}

test('the manifest lists the two nodes and the credential', () => {
	assert.deepEqual(n8n.nodes.map((entry) => path.basename(entry)), [
		'BuildPdfs.node.js',
		'BuildPdfsTrigger.node.js',
	]);
	assert.deepEqual(n8n.credentials.map((entry) => path.basename(entry)), ['BuildPdfsApi.credentials.js']);
});

for (const entry of n8n.nodes) {
	test(`${entry} loads and has a description`, () => {
		const node = load(entry);
		assert.match(node.description.name, /^buildPdfs/);
		assert.ok(Array.isArray(node.description.properties));
		assert.equal(typeof (node.execute ?? node.webhook), 'function');
	});
}

for (const entry of n8n.credentials) {
	test(`${entry} loads and has properties`, () => {
		const credential = load(entry);
		assert.equal(credential.name, 'buildPdfsApi');
		assert.ok(Array.isArray(credential.properties));
	});
}
