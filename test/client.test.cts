import { strict as assert } from 'node:assert';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, it } from 'node:test';
import type { IExecuteFunctions } from 'n8n-workflow';
import { BuildPdfs } from '../nodes/BuildPdfs/BuildPdfs.node';
import { CLIENT_HEADER, CLIENT_VALUE } from '../nodes/shared/client';
import { fakeContext } from './fake.cjs';

// `npm test` runs in the package folder.
const { version } = JSON.parse(readFileSync(join(process.cwd(), 'package.json'), 'utf8')) as { version: string };
const CONTRACT = resolve(process.cwd(), '../../packages/contract/src/v1/client.ts');

function hasBun(): boolean {
	try {
		execFileSync('bun', ['--version'], { stdio: 'ignore' });
		return true;
	} catch {
		return false;
	}
}

describe('client header', () => {
	it('is n8n/<package version>', () => {
		assert.equal(CLIENT_VALUE, `n8n/${version}`);
	});

	// Only in the BuildPDFs repo (the public mirror has no contract).
	it('is a copy of CLIENT_HEADER and clientHeaderValue() of the v1 contract', { skip: !existsSync(CONTRACT) || !hasBun() }, () => {
		const out = execFileSync(
			'bun',
			[
				'-e',
				`import { CLIENT_HEADER, KNOWN_CLIENTS, clientHeaderValue } from ${JSON.stringify(CONTRACT)}; ` +
					`console.log(JSON.stringify([CLIENT_HEADER, KNOWN_CLIENTS.includes('n8n'), clientHeaderValue('n8n', ${JSON.stringify(version)})]));`,
			],
			{ encoding: 'utf8' },
		);
		assert.deepEqual([CLIENT_HEADER, true, CLIENT_VALUE], JSON.parse(out));
	});

	it('goes with every API request', async () => {
		const { context, calls } = fakeContext({
			params: { resource: 'run', operation: 'get', runId: 'run-1' },
			routes: [['GET https://api.test/api/v1/runs/run-1', () => ({ id: 'run-1', status: 'succeeded' })]],
		});
		await new BuildPdfs().execute.call(context as unknown as IExecuteFunctions);
		assert.equal(calls.length, 1);
		assert.equal(calls[0].headers?.[CLIENT_HEADER], CLIENT_VALUE);
	});
});
