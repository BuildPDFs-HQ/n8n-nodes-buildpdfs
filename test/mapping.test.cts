import { strict as assert } from 'node:assert';
import { describe, it } from 'node:test';
import {
	apiErrorMessage,
	apiErrorStatus,
	baseUrl,
	buildCreateBody,
	buildMessageBody,
	buildShareBody,
	documentIdFrom,
	idempotencyKey,
	pollDelays,
	isToolType,
	sameEvents,
	templateOptions,
	toolResult,
} from '../nodes/shared/mapping';

describe('buildCreateBody', () => {
	it('maps every field', () => {
		assert.deepEqual(
			buildCreateBody({
				prompt: '  A 4-page guide  ',
				templateId: 'tpl_1',
				fields: {
					title: 'Guide',
					type: 'guide',
					content: '# Notes',
					contentFormat: 'markdown',
					contentFilename: 'notes.md',
					attachments: { values: [{ url: 'https://example.com/a.pdf', filename: '' }, { url: ' ' }] },
					callbackUrl: 'https://n8n.example.com/webhook-waiting/1',
				},
			}),
			{
				prompt: 'A 4-page guide',
				templateId: 'tpl_1',
				title: 'Guide',
				type: 'guide',
				content: { text: '# Notes', format: 'markdown', filename: 'notes.md' },
				attachments: [{ url: 'https://example.com/a.pdf' }],
				callbackUrl: 'https://n8n.example.com/webhook-waiting/1',
			},
		);
	});

	it('sends only what is set', () => {
		assert.deepEqual(buildCreateBody({ prompt: 'x', templateId: '', fields: {} }), { prompt: 'x' });
		assert.deepEqual(buildCreateBody({ prompt: '', templateId: 'tpl', fields: {} }), { templateId: 'tpl' });
	});

	it('defaults the content format to markdown', () => {
		const body = buildCreateBody({ prompt: 'x', templateId: '', fields: { content: 'hi' } });
		assert.deepEqual(body.content, { text: 'hi', format: 'markdown' });
	});

	it('refuses content, attachments or a callback without a prompt', () => {
		assert.throws(() => buildCreateBody({ prompt: ' ', templateId: '', fields: { content: 'hi' } }), /need a prompt/);
		assert.throws(
			() => buildCreateBody({ prompt: '', templateId: '', fields: { callbackUrl: 'https://x.test' } }),
			/need a prompt/,
		);
	});
});

describe('buildMessageBody', () => {
	it('maps the prompt and run fields', () => {
		assert.deepEqual(
			buildMessageBody({ prompt: ' Darker cover ', fields: { content: 'x', contentFormat: 'text', title: 'ignored' } as never }),
			{ prompt: 'Darker cover', content: { text: 'x', format: 'text' } },
		);
	});

	it('refuses an empty prompt', () => {
		assert.throws(() => buildMessageBody({ prompt: '  ', fields: {} }), /prompt is empty/);
	});
});

describe('buildShareBody', () => {
	it('sends allowCopy only when the option is added', () => {
		assert.deepEqual(buildShareBody({}), {});
		assert.deepEqual(buildShareBody({ allowCopy: true }), { allowCopy: true });
		assert.deepEqual(buildShareBody({ allowCopy: false }), { allowCopy: false });
	});
});

describe('pollDelays', () => {
	it('backs off from 2 s by 1.5x up to 15 s', () => {
		assert.deepEqual(pollDelays(60).slice(0, 7), [2000, 3000, 4500, 6750, 10125, 15000, 15000]);
	});

	it('adds up to the max wait exactly', () => {
		for (const seconds of [10, 61, 300, 600, 3600]) {
			assert.equal(pollDelays(seconds).reduce((a, b) => a + b, 0), seconds * 1000);
		}
	});

	it('is empty for no wait', () => {
		assert.deepEqual(pollDelays(0), []);
	});
});

describe('small helpers', () => {
	it('baseUrl drops a trailing slash and falls back to the default', () => {
		assert.equal(baseUrl(''), 'https://buildpdfs.com/api/v1');
		assert.equal(baseUrl(undefined), 'https://buildpdfs.com/api/v1');
		assert.equal(baseUrl('http://localhost:3000/api/v1/'), 'http://localhost:3000/api/v1');
	});

	it('idempotencyKey is stable for one item and differs per item', () => {
		const a = idempotencyKey({ executionId: '42', nodeId: 'n1', operation: 'create', itemIndex: 0 });
		assert.equal(a, idempotencyKey({ executionId: '42', nodeId: 'n1', operation: 'create', itemIndex: 0 }));
		assert.notEqual(a, idempotencyKey({ executionId: '42', nodeId: 'n1', operation: 'create', itemIndex: 1 }));
		assert.ok(a.length <= 200);
	});

	it('documentIdFrom reads an editor URL or an ID', () => {
		assert.equal(documentIdFrom('https://buildpdfs.com/dashboard/documents/abc-123?tab=x'), 'abc-123');
		assert.equal(documentIdFrom(' abc-123 '), 'abc-123');
	});

	it('templateOptions sorts by name and shows the category', () => {
		assert.deepEqual(
			templateOptions([
				{ id: 'b', name: 'Proposal', category: 'Business' },
				{ id: 'a', name: 'Ebook' },
			]),
			[
				{ name: 'Ebook', value: 'a', description: undefined },
				{ name: 'Proposal (Business)', value: 'b', description: undefined },
			],
		);
	});

	it('apiErrorMessage finds our error body where n8n puts it', () => {
		const body = { error: { code: 'run_in_progress', message: 'A run is still going.' } };
		const want = 'A run is still going. (run_in_progress)';
		assert.equal(apiErrorMessage({ response: { body } }), want);
		assert.equal(apiErrorMessage({ response: { data: body } }), want);
		assert.equal(apiErrorMessage({ cause: { response: { data: JSON.stringify(body) } } }), want);
		assert.equal(apiErrorMessage({ context: { data: body } }), want);
		assert.equal(apiErrorMessage(new Error('socket hang up')), undefined);
	});

	it('apiErrorStatus reads the status', () => {
		assert.equal(apiErrorStatus({ httpCode: '404' }), 404);
		assert.equal(apiErrorStatus({ response: { status: 409 } }), 409);
		assert.equal(apiErrorStatus({}), undefined);
	});

	it('sameEvents ignores order', () => {
		assert.ok(sameEvents(['run.failed', 'run.succeeded'], ['run.succeeded', 'run.failed']));
		assert.ok(!sameEvents(['run.failed'], ['run.succeeded', 'run.failed']));
		assert.ok(!sameEvents(undefined, []));
	});
});

describe('tool mode', () => {
	it('isToolType is true only for the tool variant of the node', () => {
		assert.equal(isToolType('@buildpdfs/n8n-nodes-buildpdfs.buildPdfsTool'), true);
		assert.equal(isToolType('@buildpdfs/n8n-nodes-buildpdfs.buildPdfs'), false);
	});

	it('toolResult keeps ids, status and links, and drops empty fields', () => {
		assert.deepEqual(
			toolResult({
				documentId: 'doc-1',
				document: { id: 'doc-1', title: 'Guide', editorUrl: 'https://e', shareUrl: null, createdAt: 'x' },
				run: { id: 'run-1', status: 'succeeded', error: null, documentId: 'doc-1' },
				pdf: { url: 'https://f', expiresAt: 'z', pages: 4, bytes: 9, filename: 'Guide.pdf' },
			}),
			{
				documentId: 'doc-1',
				title: 'Guide',
				editorUrl: 'https://e',
				runId: 'run-1',
				status: 'succeeded',
				pdfUrl: 'https://f',
				pdfExpiresAt: 'z',
				pages: 4,
			},
		);
		assert.deepEqual(toolResult({ documentId: 'doc-2' }), { documentId: 'doc-2' });
	});
});
