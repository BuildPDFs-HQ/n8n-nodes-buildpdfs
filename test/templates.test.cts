// Checks the workflow templates in templates/ against the nodes of this
// package: names, operations and parameters that exist, links between
// nodes, notes, and no secrets or personal ids.
import { strict as assert } from 'node:assert';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import type { INodeProperties } from 'n8n-workflow';
import { BuildPdfs } from '../nodes/BuildPdfs/BuildPdfs.node';
import { BuildPdfsTrigger } from '../nodes/BuildPdfsTrigger/BuildPdfsTrigger.node';

// Compiled to .test-dist/test/, so the package root is two folders up.
const DIR = join(__dirname, '..', '..', 'templates');

interface WorkflowNode {
	name: string;
	type: string;
	typeVersion: number;
	parameters: Record<string, unknown>;
	credentials?: unknown;
	webhookId?: string;
}

const files = readdirSync(DIR).filter((f) => f.endsWith('.json'));
const { version } = JSON.parse(readFileSync(join(DIR, '..', 'package.json'), 'utf8')) as { version: string };

const NODE_TYPE = '@buildpdfs/n8n-nodes-buildpdfs.buildPdfs';
// n8n makes this type from the node (usableAsTool) for the AI Agent.
const TOOL_TYPE = '@buildpdfs/n8n-nodes-buildpdfs.buildPdfsTool';
const TRIGGER_TYPE = '@buildpdfs/n8n-nodes-buildpdfs.buildPdfsTrigger';

function propertyNames(properties: INodeProperties[]): Map<string, Set<string>> {
	const names = new Map<string, Set<string>>();
	for (const p of properties) {
		const sub = new Set<string>();
		for (const option of (p.options ?? []) as Array<{ name: string; value?: unknown; values?: unknown }>) {
			if ('displayName' in option) sub.add(option.name);
		}
		names.set(p.name, new Set([...(names.get(p.name) ?? []), ...sub]));
	}
	return names;
}

function optionValues(properties: INodeProperties[], name: string): Set<unknown> {
	return new Set(
		properties
			.filter((p) => p.name === name)
			.flatMap((p) => ((p.options ?? []) as Array<{ value?: unknown }>).map((o) => o.value)),
	);
}

const node = new BuildPdfs().description.properties;
const trigger = new BuildPdfsTrigger().description.properties;

describe('workflow templates', () => {
	it('there are 6 to 8 templates', () => {
		assert.ok(files.length >= 6 && files.length <= 8, `found ${files.length}`);
	});

	for (const file of files) {
		describe(file, () => {
			const text = readFileSync(join(DIR, file), 'utf8');
			const wf = JSON.parse(text) as {
				name: string;
				nodes: WorkflowNode[];
				connections: Record<string, Record<string, Array<Array<{ node: string }>>>>;
				pinData?: Record<string, unknown>;
			};
			// Every link: main, and the AI links (ai_tool, ai_languageModel).
			const targets = (out: Record<string, Array<Array<{ node: string }>>>) =>
				Object.values(out).flatMap((lists) => lists.flat().map((t) => t.node));

			it('has a name, unique node names and links between nodes that exist', () => {
				assert.ok(wf.name.length > 10);
				const names = wf.nodes.map((n) => n.name);
				assert.equal(new Set(names).size, names.length);
				for (const [from, out] of Object.entries(wf.connections)) {
					assert.ok(names.includes(from), `${from} is not a node`);
					for (const target of targets(out)) assert.ok(names.includes(target), `${target} is not a node`);
				}
				const linked = new Set([...Object.keys(wf.connections), ...Object.values(wf.connections).flatMap(targets)]);
				for (const n of wf.nodes) {
					if (n.type !== 'n8n-nodes-base.stickyNote') assert.ok(linked.has(n.name), `${n.name} is not linked`);
				}
			});

			it('has an overview note and more than a trigger and one action', () => {
				assert.ok(wf.nodes.some((n) => n.type === 'n8n-nodes-base.stickyNote' && n.name === 'Overview'));
				assert.ok(wf.nodes.filter((n) => n.type !== 'n8n-nodes-base.stickyNote').length >= 3);
			});

			it('the overview names the package version and has the install and key links (n8n template rules)', () => {
				const overview = String(wf.nodes.find((n) => n.name === 'Overview')?.parameters.content);
				assert.ok(overview.includes(`\`@buildpdfs/n8n-nodes-buildpdfs\` ${version}`), 'change the version line with the package version');
				assert.ok(overview.includes('https://docs.n8n.io/integrations/community-nodes/installation/'));
				assert.ok(overview.includes('https://buildpdfs.com/dashboard/settings?tab=api-keys'));
			});

			it('has no pinned data and no product wording about the API', () => {
				assert.deepEqual(wf.pinData ?? {}, {});
				assert.doesNotMatch(text, /REST API|OpenAPI|by the API|from the API|the web app/);
			});

			it('has no credentials, keys or instance webhook URLs', () => {
				assert.ok(wf.nodes.every((n) => n.credentials === undefined));
				assert.doesNotMatch(text, /bp_live_|whsec_[A-Za-z0-9+/]{20}|\/webhook(-test)?\/[0-9a-f-]{36}/);
			});

			it('uses only BuildPDFs operations and parameters that exist', () => {
				for (const n of wf.nodes.filter((x) => x.type.startsWith('@buildpdfs/n8n-nodes-buildpdfs.'))) {
					assert.equal(n.typeVersion, 1);
					assert.ok([NODE_TYPE, TOOL_TYPE, TRIGGER_TYPE].includes(n.type), n.type);
					const props = n.type === TRIGGER_TYPE ? trigger : node;
					const names = propertyNames(props);
					for (const [key, value] of Object.entries(n.parameters)) {
						assert.ok(names.has(key), `${n.name}: no parameter ${key}`);
						if (value && typeof value === 'object' && !Array.isArray(value) && !('__rl' in value)) {
							for (const sub of Object.keys(value)) {
								assert.ok(names.get(key)!.has(sub), `${n.name}: no option ${key}.${sub}`);
							}
						}
					}
					if (n.type !== TRIGGER_TYPE) {
						const resource = (n.parameters.resource as string) ?? 'document';
						const operation = (n.parameters.operation as string) ?? (resource === 'document' ? 'create' : 'get');
						assert.ok(optionValues(props, 'resource').has(resource));
						assert.ok(optionValues(props, 'operation').has(operation), `${n.name}: ${operation}`);
						if (n.parameters.waitFor) assert.ok(optionValues(props, 'waitFor').has(n.parameters.waitFor));
					} else {
						const events = optionValues(props, 'events');
						for (const e of n.parameters.events as string[]) assert.ok(events.has(e), e);
						assert.ok(n.webhookId, 'a trigger needs a webhookId');
					}
				}
			});
		});
	}
});
