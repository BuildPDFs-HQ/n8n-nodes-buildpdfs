import { strict as assert } from 'node:assert';
import { describe, it } from 'node:test';
import type { IExecuteFunctions, IHookFunctions, IWebhookFunctions } from 'n8n-workflow';
import { BuildPdfs } from '../nodes/BuildPdfs/BuildPdfs.node';
import { BuildPdfsTrigger } from '../nodes/BuildPdfsTrigger/BuildPdfsTrigger.node';
import { signStandardWebhook } from '../nodes/shared/signature';
import { fakeContext, httpError } from './fake.cjs';

const API = 'https://api.test/api/v1';
const RUN = { id: 'run-1', documentId: 'doc-1', status: 'running', error: null };
// The document as GET /documents/{id} gives it after the run: the run named it.
const FRESH_DOC = {
	id: 'doc-1',
	title: 'Welcome workbook for Sam',
	editorUrl: 'https://buildpdfs.com/dashboard/documents/doc-1',
	shareUrl: null,
	latestRun: { ...RUN, status: 'succeeded' },
};
const PDF = { url: 'https://files.test/doc-1.pdf?sig=x', filename: 'Guide.pdf', pages: 4, bytes: 9, expiresAt: 'z' };

const run = (node: BuildPdfs, context: unknown) => node.execute.call(context as IExecuteFunctions);

describe('BuildPDFs node: requests', () => {
	it('Create with Wait For PDF: create, poll until it ends (2 s, 3 s), get the document again, export, download', async () => {
		let polls = 0;
		const { context, calls } = fakeContext({
			params: {
				resource: 'document',
				operation: 'create',
				prompt: 'A 4-page guide',
				templateId: 'tpl-9',
				waitFor: 'pdf',
				maxWaitSeconds: 60,
				binaryPropertyName: 'pdf',
				options: { title: 'Guide' },
			},
			routes: [
				[`POST ${API}/documents`, () => ({ document: { id: 'doc-1', title: 'Guide' }, run: RUN })],
				[`GET ${API}/runs/run-1`, () => ({ ...RUN, status: ++polls < 2 ? 'running' : 'succeeded' })],
				[`GET ${API}/documents/doc-1`, () => FRESH_DOC],
				[`POST ${API}/documents/doc-1/export`, () => PDF],
				[`GET ${PDF.url}`, () => new Uint8Array([37, 80, 68, 70]).buffer],
			],
		});
		const [out] = await run(new BuildPdfs(), context);

		assert.deepEqual(
			calls.map((c) => `${c.method} ${c.url} ${c.auth ? 'auth' : 'no-auth'}`),
			[
				`POST ${API}/documents auth`,
				`GET ${API}/runs/run-1 auth`,
				`GET ${API}/runs/run-1 auth`,
				`GET ${API}/documents/doc-1 auth`,
				`POST ${API}/documents/doc-1/export auth`,
				`GET ${PDF.url} no-auth`,
			],
		);
		assert.deepEqual(calls[0].body, { prompt: 'A 4-page guide', templateId: 'tpl-9', title: 'Guide' });
		assert.equal(calls[0].headers?.['Idempotency-Key'], 'n8n-exec-7-node-1-create-0');
		assert.equal(calls[5].encoding, 'arraybuffer');
		assert.equal(out.length, 1);
		assert.equal((out[0].json.run as { status: string }).status, 'succeeded');
		assert.deepEqual(out[0].json.export, PDF);
		// The fields to map in the next node, from the document after the run.
		assert.deepEqual(
			{ ...out[0].json, document: undefined, run: undefined, export: undefined },
			{
				documentId: 'doc-1',
				title: 'Welcome workbook for Sam',
				editorUrl: FRESH_DOC.editorUrl,
				runId: 'run-1',
				status: 'succeeded',
				pdfUrl: PDF.url,
				pdfExpiresAt: 'z',
				pages: 4,
				document: undefined,
				run: undefined,
				export: undefined,
			},
		);
		assert.deepEqual(out[0].json.document, FRESH_DOC);
		assert.equal(out[0].binary?.pdf.fileName, 'Guide.pdf');
		assert.equal(out[0].binary?.pdf.mimeType, 'application/pdf');
		assert.equal(out[0].binary?.pdf.data, Buffer.from('%PDF').toString('base64'));
		assert.deepEqual(out[0].pairedItem, { item: 0 });
	});

	it('Create with Wait For Nothing returns at once', async () => {
		const { context, calls } = fakeContext({
			params: { resource: 'document', operation: 'create', prompt: 'x', templateId: '', waitFor: 'nothing', options: {} },
			routes: [[`POST ${API}/documents`, () => ({ document: { id: 'doc-1' }, run: RUN })]],
		});
		const [out] = await run(new BuildPdfs(), context);
		assert.equal(calls.length, 1);
		assert.deepEqual(out[0].json, {
			documentId: 'doc-1',
			runId: 'run-1',
			status: 'running',
			document: { id: 'doc-1' },
			run: RUN,
		});
	});

	it('Create without a prompt makes no run and does not poll', async () => {
		const { context, calls } = fakeContext({
			params: { resource: 'document', operation: 'create', prompt: '', templateId: 'tpl-1', waitFor: 'run', options: {} },
			routes: [[`POST ${API}/documents`, () => ({ document: { id: 'doc-2' }, run: null })]],
		});
		const [out] = await run(new BuildPdfs(), context);
		assert.equal(calls.length, 1);
		assert.deepEqual(calls[0].body, { templateId: 'tpl-1' });
		assert.equal(out[0].json.run, null);
	});

	it('Edit posts a message to the document from an editor URL', async () => {
		const { context, calls } = fakeContext({
			params: {
				resource: 'document',
				operation: 'edit',
				documentId: { mode: 'url', value: 'doc-1' },
				prompt: 'Darker cover',
				waitFor: 'run',
				maxWaitSeconds: 60,
				options: { callbackUrl: 'https://n8n.example.com/webhook-waiting/5' },
			},
			routes: [
				[`POST ${API}/documents/doc-1/messages`, () => ({ ...RUN, status: 'succeeded' })],
				[`GET ${API}/documents/doc-1`, () => FRESH_DOC],
			],
		});
		const [out] = await run(new BuildPdfs(), context);
		assert.deepEqual(calls[0].body, { prompt: 'Darker cover', callbackUrl: 'https://n8n.example.com/webhook-waiting/5' });
		assert.equal(calls[0].headers?.['Idempotency-Key'], 'n8n-exec-7-node-1-edit-0');
		assert.deepEqual(out[0].json, {
			documentId: 'doc-1',
			title: 'Welcome workbook for Sam',
			editorUrl: FRESH_DOC.editorUrl,
			runId: 'run-1',
			status: 'succeeded',
			document: FRESH_DOC,
			run: { ...RUN, status: 'succeeded' },
		});
	});

	it('a failed run fails the item with the reason, or gives an error item with Continue On Fail', async () => {
		const params = { resource: 'document', operation: 'create', prompt: 'x', templateId: '', waitFor: 'run', maxWaitSeconds: 60, options: {} };
		const routes: Array<[string, () => unknown]> = [
			[`POST ${API}/documents`, () => ({ document: { id: 'doc-1' }, run: { ...RUN, status: 'failed', error: 'Out of credits' } })],
		];
		await assert.rejects(run(new BuildPdfs(), fakeContext({ params, routes }).context), /The run failed: Out of credits/);
		const [out] = await run(new BuildPdfs(), fakeContext({ params, routes, continueOnFail: true }).context);
		assert.match(String(out[0].json.error), /Out of credits/);
	});

	it('an API error shows our message', async () => {
		const { context } = fakeContext({
			params: { resource: 'run', operation: 'get', runId: 'run-x' },
			routes: [[`GET ${API}/runs/run-x`, () => { throw httpError(404, 'not_found', 'Not found.'); }]],
		});
		await assert.rejects(run(new BuildPdfs(), context), (error: Error) => {
			assert.match(error.message, /Not found\. \(not_found\)/);
			return true;
		});
	});

	it('Get Many documents follows the cursor up to the limit', async () => {
		const page = (n: number, from: number) => Array.from({ length: n }, (_, k) => ({ id: `d${from + k}` }));
		const { context, calls } = fakeContext({
			params: { resource: 'document', operation: 'getAll', returnAll: false, limit: 150 },
			routes: [
				[`GET ${API}/documents`, (c) => (c.qs?.cursor ? { documents: page(50, 100), nextCursor: 'c2' } : { documents: page(100, 0), nextCursor: 'c1' })],
			],
		});
		const [out] = await run(new BuildPdfs(), context);
		assert.deepEqual(calls.map((c) => c.qs), [{ limit: 100 }, { limit: 50, cursor: 'c1' }]);
		assert.equal(out.length, 150);
		assert.equal(out[149].json.id, 'd149');
	});

	it('Share and Template Get Many map to their requests', async () => {
		const share = fakeContext({
			params: { resource: 'document', operation: 'share', documentId: { mode: 'id', value: 'doc-1' } },
			routes: [[`POST ${API}/documents/doc-1/share`, () => ({ id: 's1', url: 'https://buildpdfs.com/d/x', views: 0, allowCopy: false, copies: 0 })]],
		});
		const [shareOut] = await run(new BuildPdfs(), share.context);
		assert.deepEqual(share.calls[0].body, {});
		assert.deepEqual(shareOut[0].json, { documentId: 'doc-1', id: 's1', url: 'https://buildpdfs.com/d/x', views: 0, allowCopy: false, copies: 0 });

		const read = fakeContext({
			params: { resource: 'document', operation: 'getShare', documentId: { mode: 'id', value: 'doc-1' } },
			routes: [[`GET ${API}/documents/doc-1/share`, () => ({ share: null })]],
		});
		const [readOut] = await run(new BuildPdfs(), read.context);
		assert.equal(read.calls[0].method, 'GET');
		assert.deepEqual(readOut[0].json, { documentId: 'doc-1', share: null });

		const copyOn = fakeContext({
			params: { resource: 'document', operation: 'share', documentId: { mode: 'id', value: 'doc-1' }, shareOptions: { allowCopy: true } },
			routes: [[`POST ${API}/documents/doc-1/share`, () => ({ id: 's1', allowCopy: true })]],
		});
		await run(new BuildPdfs(), copyOn.context);
		assert.deepEqual(copyOn.calls[0].body, { allowCopy: true });

		const templates = fakeContext({
			params: { resource: 'template', operation: 'getAll', returnAll: false, limit: 5, filters: { query: ' proposal ' } },
			routes: [[`GET ${API}/templates`, () => ({ templates: [{ id: 't1' }, { id: 't2' }] })]],
		});
		const [tplOut] = await run(new BuildPdfs(), templates.context);
		assert.deepEqual(templates.calls[0].qs, { limit: 5, query: 'proposal' });
		assert.equal(tplOut.length, 2);
	});
});

describe('BuildPDFs node: fields', () => {
	/** The fields n8n shows for an operation (as a normal node), in their order. */
	const shown = (resource: string, operation: string) =>
		new BuildPdfs().description.properties.filter((p) => {
			const show = p.displayOptions?.show;
			if (!show) return true;
			if (show.resource && !show.resource.includes(resource)) return false;
			if (show.operation && !show.operation.includes(operation)) return false;
			if (show['@tool'] && show['@tool'][0] !== false) return false;
			return true;
		});

	it('every operation with a document shows Document first after the operation, and at most one Options, last', () => {
		for (const operation of ['edit', 'export', 'get', 'getShare', 'share']) {
			const names = shown('document', operation)
				.map((p) => p.name)
				.filter((name) => name !== 'resource' && name !== 'operation');
			assert.equal(names[0], 'documentId', operation);
			const options = shown('document', operation).filter((p) => p.type === 'collection');
			assert.ok(options.length <= 1, `${operation}: ${options.length} Options collections`);
			if (options.length) assert.equal(names[names.length - 1], options[0].name, operation);
		}
		assert.deepEqual(
			shown('document', 'share').map((p) => p.name).filter((name) => name !== 'resource' && name !== 'operation'),
			['documentId', 'shareOptions'],
		);
	});

	it('the Document field starts in By ID mode, to map {{ $json.documentId }} from an earlier node', () => {
		const field = shown('document', 'share').find((p) => p.name === 'documentId');
		assert.deepEqual(field?.default, { mode: 'id', value: '' });
		assert.equal(field?.modes?.[0].name, 'id');
		assert.match(String(field?.modes?.[0].placeholder), /\{\{ \$json\.documentId \}\}/);
	});
});

describe('BuildPDFs node: as an AI Agent tool', () => {
	const TOOL = '@buildpdfs/n8n-nodes-buildpdfs.buildPdfsTool';
	const DOC = { id: 'doc-1', title: 'Bake sale flyer', editorUrl: 'https://buildpdfs.com/dashboard/documents/doc-1', shareUrl: null };

	it('the tool defaults are: wait for the run, the model writes the prompt and the document ID', () => {
		const props = new BuildPdfs().description.properties;
		const waitFor = props.filter((p) => p.name === 'waitFor');
		const forTool = waitFor.filter((p) => p.displayOptions?.show?.['@tool']?.[0] === true);
		const forNode = waitFor.filter((p) => p.displayOptions?.show?.['@tool']?.[0] === false);
		assert.ok(forTool.length > 0 && forTool.every((p) => p.default === 'run'));
		assert.ok(forNode.length > 0 && forNode.every((p) => p.default === 'pdf'));
		const toolPrompts = props.filter((p) => p.name === 'prompt' && p.displayOptions?.show?.['@tool']?.[0] === true);
		assert.equal(toolPrompts.length, 2);
		assert.ok(toolPrompts.every((p) => String(p.default).includes('$fromAI(')));
		const toolDocs = props.filter((p) => p.name === 'documentId' && p.displayOptions?.show?.['@tool']?.[0] === true);
		assert.ok(toolDocs.length > 0);
		assert.ok(toolDocs.every((p) => String((p.default as { value: string }).value).includes('$fromAI(')));
		const files = props.filter((p) => p.name === 'binaryPropertyName');
		assert.ok(files.every((p) => p.displayOptions?.show?.['@tool']?.[0] === false));
	});

	it('Create waits for the run and returns a short answer with links, no file', async () => {
		const { context, calls } = fakeContext({
			nodeType: TOOL,
			params: { resource: 'document', operation: 'create', prompt: 'A flyer', templateId: '', waitFor: 'run', maxWaitSeconds: 60, options: {} },
			routes: [
				// Before the run the document has no title yet.
				[`POST ${API}/documents`, () => ({ document: { ...DOC, title: 'Untitled document' }, run: RUN })],
				[`GET ${API}/runs/run-1`, () => ({ ...RUN, status: 'succeeded' })],
				[`GET ${API}/documents/doc-1`, () => DOC],
			],
		});
		const [out] = await run(new BuildPdfs(), context);
		assert.deepEqual(calls.map((c) => `${c.method} ${c.url}`), [
			`POST ${API}/documents`,
			`GET ${API}/runs/run-1`,
			`GET ${API}/documents/doc-1`,
		]);
		assert.equal(out[0].binary, undefined);
		assert.deepEqual(out[0].json, {
			documentId: 'doc-1',
			title: 'Bake sale flyer',
			editorUrl: DOC.editorUrl,
			runId: 'run-1',
			status: 'succeeded',
		});
	});

	it('Wait For PDF Link and Export PDF give the link, and nothing is downloaded', async () => {
		const create = fakeContext({
			nodeType: TOOL,
			params: { resource: 'document', operation: 'create', prompt: 'A flyer', templateId: '', waitFor: 'pdf', maxWaitSeconds: 60, options: {} },
			routes: [
				[`POST ${API}/documents`, () => ({ document: DOC, run: { ...RUN, status: 'succeeded' } })],
				[`GET ${API}/documents/doc-1`, () => DOC],
				[`POST ${API}/documents/doc-1/export`, () => PDF],
			],
		});
		const [createOut] = await run(new BuildPdfs(), create.context);
		assert.ok(create.calls.every((c) => c.auth));
		assert.equal(createOut[0].json.pdfUrl, PDF.url);
		assert.equal(createOut[0].binary, undefined);

		const exp = fakeContext({
			nodeType: TOOL,
			params: { resource: 'document', operation: 'export', documentId: { mode: 'id', value: 'doc-1' } },
			routes: [[`POST ${API}/documents/doc-1/export`, () => PDF]],
		});
		const [expOut] = await run(new BuildPdfs(), exp.context);
		assert.equal(exp.calls.length, 1);
		assert.deepEqual(expOut[0].json, { documentId: 'doc-1', pdfUrl: PDF.url, pdfExpiresAt: 'z', pages: 4 });
	});

	it('Edit gets the document after the run for its title and links', async () => {
		const { context, calls } = fakeContext({
			nodeType: TOOL,
			params: { resource: 'document', operation: 'edit', documentId: { mode: 'id', value: 'doc-1' }, prompt: 'Darker', waitFor: 'run', maxWaitSeconds: 60, options: {} },
			routes: [
				[`POST ${API}/documents/doc-1/messages`, () => ({ ...RUN, status: 'succeeded' })],
				[`GET ${API}/documents/doc-1`, () => ({ ...DOC, shareUrl: 'https://buildpdfs.com/d/x' })],
			],
		});
		const [out] = await run(new BuildPdfs(), context);
		assert.deepEqual(calls.map((c) => c.method), ['POST', 'GET']);
		assert.equal(out[0].json.shareUrl, 'https://buildpdfs.com/d/x');
		assert.equal(out[0].json.status, 'succeeded');
	});
});

describe('BuildPDFs Trigger: webhook lifecycle', () => {
	const URL = 'https://n8n.example.com/webhook/abc/webhook';
	const hooks = (context: unknown) => {
		const methods = new BuildPdfsTrigger().webhookMethods.default;
		return {
			checkExists: () => methods.checkExists.call(context as IHookFunctions),
			create: () => methods.create.call(context as IHookFunctions),
			delete: () => methods.delete.call(context as IHookFunctions),
		};
	};

	it('create removes an old webhook for this URL, subscribes, and keeps the secret', async () => {
		const { context, calls, staticData } = fakeContext({
			params: { events: ['run.succeeded', 'document.viewed'] },
			routes: [
				[`GET ${API}/webhooks`, () => ({ webhooks: [{ id: 'old', url: URL, events: ['run.failed'], disabledAt: null }, { id: 'other', url: 'https://x.test', events: [], disabledAt: null }] })],
				[`DELETE ${API}/webhooks/old`, () => undefined],
				[`POST ${API}/webhooks`, () => ({ id: 'wh-1', url: URL, secret: 'whsec_abc', existing: false })],
			],
		});
		assert.equal(await hooks(context).create(), true);
		assert.deepEqual(calls.map((c) => `${c.method} ${c.url}`), [`GET ${API}/webhooks`, `DELETE ${API}/webhooks/old`, `POST ${API}/webhooks`]);
		assert.deepEqual(calls[2].body, { url: URL, events: ['document.viewed', 'run.succeeded'] });
		assert.deepEqual(staticData, { webhookId: 'wh-1', secret: 'whsec_abc' });
	});

	it('create handles existing:true (no secret) by deleting and subscribing again', async () => {
		let posts = 0;
		const { context, staticData } = fakeContext({
			params: { events: ['run.succeeded'] },
			routes: [
				[`GET ${API}/webhooks`, () => ({ webhooks: [] })],
				[`POST ${API}/webhooks`, () => (++posts === 1 ? { id: 'wh-1', secret: null, existing: true } : { id: 'wh-2', secret: 'whsec_new', existing: false })],
				[`DELETE ${API}/webhooks/wh-1`, () => undefined],
			],
		});
		await hooks(context).create();
		assert.deepEqual(staticData, { webhookId: 'wh-2', secret: 'whsec_new' });
	});

	it('checkExists is true only for an active webhook with this URL, these events and a known secret', async () => {
		const list = { webhooks: [{ id: 'wh-1', url: URL, events: ['run.succeeded'], disabledAt: null }] };
		const make = (staticData: object, events: string[], webhooks: object = list) =>
			fakeContext({ params: { events }, staticData: { ...staticData }, routes: [[`GET ${API}/webhooks`, () => webhooks]] });

		assert.equal(await hooks(make({ webhookId: 'wh-1', secret: 's' }, ['run.succeeded']).context).checkExists(), true);
		assert.equal(await hooks(make({ webhookId: 'wh-1' }, ['run.succeeded']).context).checkExists(), false);
		assert.equal(await hooks(make({ webhookId: 'wh-1', secret: 's' }, ['run.failed']).context).checkExists(), false);
		const disabled = { webhooks: [{ ...list.webhooks[0], disabledAt: '2026-11-20T00:00:00Z' }] };
		assert.equal(await hooks(make({ webhookId: 'wh-1', secret: 's' }, ['run.succeeded'], disabled).context).checkExists(), false);
	});

	it('delete removes the webhook and forgets the secret; a 404 is fine', async () => {
		const { context, staticData } = fakeContext({
			params: {},
			staticData: { webhookId: 'wh-1', secret: 's' },
			routes: [[`DELETE ${API}/webhooks/wh-1`, () => { throw httpError(404, 'not_found', 'Not found.'); }]],
		});
		assert.equal(await hooks(context).delete(), true);
		assert.deepEqual(staticData, {});
	});
});

describe('BuildPDFs Trigger: deliveries', () => {
	const SECRET = 'whsec_' + Buffer.from('k'.repeat(32)).toString('base64');
	const event = { id: 'evt_run_1', type: 'run.succeeded', timestamp: '2026-11-20T10:15:00.000Z', data: { run: { id: 'run-1' } } };
	const raw = JSON.stringify(event);
	const delivery = (over: { body?: string; secret?: string; ts?: number; type?: string } = {}) => {
		const body = over.body ?? raw;
		const ts = over.ts ?? Math.floor(Date.now() / 1000);
		const parsed = JSON.parse(body);
		if (over.type) parsed.type = over.type;
		return {
			headers: {
				'webhook-id': 'msg_1',
				'webhook-timestamp': String(ts),
				'webhook-signature': signStandardWebhook({ secret: over.secret ?? SECRET, id: 'msg_1', timestamp: ts, body }),
			},
			rawBody: Buffer.from(body),
			body: parsed,
		};
	};
	const receive = (request: ReturnType<typeof delivery>, secret: string | undefined = SECRET, events = ['run.succeeded']) => {
		const fake = fakeContext({ params: { events }, staticData: secret ? { webhookId: 'wh-1', secret } : {}, routes: [], request });
		return new BuildPdfsTrigger().webhook.call(fake.context as unknown as IWebhookFunctions).then((result) => ({ result, fake }));
	};

	it('a signed delivery starts the workflow with the event', async () => {
		const { result } = await receive(delivery());
		assert.deepEqual(result.workflowData, [[{ json: event }]]);
	});

	it('a wrong signature gets 401 and starts nothing', async () => {
		const { result, fake } = await receive(delivery({ secret: 'whsec_' + Buffer.from('z'.repeat(32)).toString('base64') }));
		assert.equal(result.workflowData, undefined);
		assert.equal(result.noWebhookResponse, true);
		assert.equal(fake.response.statusCode, 401);
	});

	it('a changed body or an old timestamp gets 401', async () => {
		const tampered = delivery();
		tampered.rawBody = Buffer.from(raw.replace('run-1', 'run-2'));
		assert.equal((await receive(tampered)).fake.response.statusCode, 401);
		assert.equal((await receive(delivery({ ts: Math.floor(Date.now() / 1000) - 600 }))).fake.response.statusCode, 401);
	});

	it('without a stored secret the delivery is accepted', async () => {
		const { result } = await receive(delivery({ secret: SECRET }), undefined);
		assert.deepEqual(result.workflowData, [[{ json: event }]]);
	});

	it('an event type the node does not listen to starts nothing', async () => {
		const { result } = await receive(delivery(), SECRET, ['document.viewed']);
		assert.equal(result.workflowData, undefined);
	});
});
