// Pure helpers: node parameters to BuildPDFs API v1 requests, and API
// answers to n8n items. No n8n calls here, so the tests can run them.
import type { IDataObject, INodePropertyOptions } from 'n8n-workflow';

/** The API of buildpdfs.com. The credential can point at another host (a test server). */
export const DEFAULT_BASE_URL = 'https://buildpdfs.com/api/v1';

/** What the node waits for after it starts a run. */
export type WaitFor = 'nothing' | 'run' | 'pdf';

export interface ContentFields {
	content?: string;
	contentFormat?: string;
	contentFilename?: string;
	attachments?: { values?: Array<{ url?: string; filename?: string }> };
	callbackUrl?: string;
}

export interface CreateFields extends ContentFields {
	title?: string;
	type?: string;
}

/** The base URL without a trailing "/". Empty or missing gives the default. Pure. */
export function baseUrl(value: unknown): string {
	const text = typeof value === 'string' ? value.trim() : '';
	return (text || DEFAULT_BASE_URL).replace(/\/+$/, '');
}

/** The run parts that need a prompt: content, attachments, callbackUrl. Pure. */
function runExtras(fields: ContentFields): IDataObject {
	const body: IDataObject = {};
	const text = fields.content ?? '';
	if (text.trim() !== '') {
		const content: IDataObject = { text, format: fields.contentFormat || 'markdown' };
		if (fields.contentFilename?.trim()) content.filename = fields.contentFilename.trim();
		body.content = content;
	}
	const attachments = (fields.attachments?.values ?? [])
		.filter((entry) => (entry.url ?? '').trim() !== '')
		.map((entry) => {
			const item: IDataObject = { url: (entry.url as string).trim() };
			if (entry.filename?.trim()) item.filename = entry.filename.trim();
			return item;
		});
	if (attachments.length > 0) body.attachments = attachments;
	if (fields.callbackUrl?.trim()) body.callbackUrl = fields.callbackUrl.trim();
	return body;
}

/**
 * The body of POST /documents. Without a prompt there is no run, so
 * content, attachments and a callback URL are an error. Pure.
 */
export function buildCreateBody(input: {
	prompt: string;
	templateId: string;
	fields: CreateFields;
}): IDataObject {
	const prompt = input.prompt.trim();
	const extras = runExtras(input.fields);
	if (!prompt && Object.keys(extras).length > 0) {
		throw new Error('Content, attachments and a callback URL need a prompt.');
	}
	const body: IDataObject = {};
	if (prompt) body.prompt = prompt;
	if (input.templateId.trim()) body.templateId = input.templateId.trim();
	if (input.fields.title?.trim()) body.title = input.fields.title.trim();
	if (input.fields.type) body.type = input.fields.type;
	return { ...body, ...extras };
}

/** The body of POST /documents/{id}/messages. Pure. */
export function buildMessageBody(input: { prompt: string; fields: ContentFields }): IDataObject {
	const prompt = input.prompt.trim();
	if (!prompt) throw new Error('The prompt is empty.');
	return { prompt, ...runExtras(input.fields) };
}

/**
 * The waits between polls of GET /runs/{id}: 2 s, then 1.5 times longer
 * each time, at most 15 s each, until their sum reaches maxSeconds. Pure.
 */
export function pollDelays(maxSeconds: number): number[] {
	const budget = Math.max(0, Math.floor(maxSeconds * 1000));
	const delays: number[] = [];
	let total = 0;
	let next = 2000;
	while (total < budget) {
		const delay = Math.min(next, 15000, budget - total);
		delays.push(delay);
		total += delay;
		next = Math.round(next * 1.5);
	}
	return delays;
}

/** True while a run goes on. Pure. */
export function isRunning(run: IDataObject | null | undefined): boolean {
	return !!run && run.status === 'running';
}

/**
 * The Idempotency-Key of a POST that starts a run. A retry of the same
 * node and item in the same execution sends the same key, so the API
 * does not start a second run. Pure.
 */
export function idempotencyKey(parts: {
	executionId: string;
	nodeId: string;
	operation: string;
	itemIndex: number;
}): string {
	return `n8n-${parts.executionId}-${parts.nodeId}-${parts.operation}-${parts.itemIndex}`.slice(0, 200);
}

/** True when n8n runs the node as an AI Agent tool (its type name ends in "Tool"). Pure. */
export function isToolType(type: string): boolean {
	return type.endsWith('Tool');
}

/**
 * The short answer for an AI Agent: ids, status and links. An agent cannot
 * read a binary file, and a long object costs tokens. Fields with no value
 * are left out. Pure.
 */
export function toolResult(input: {
	documentId: string;
	document?: IDataObject | null;
	run?: IDataObject | null;
	pdf?: IDataObject | null;
}): IDataObject {
	const { document, run, pdf } = input;
	const out: IDataObject = {
		documentId: input.documentId,
		title: document?.title,
		editorUrl: document?.editorUrl,
		shareUrl: document?.shareUrl,
		runId: run?.id,
		status: run?.status,
		error: run?.error,
		pdfUrl: pdf?.url,
		pdfExpiresAt: pdf?.expiresAt,
		pages: pdf?.pages,
	};
	for (const key of Object.keys(out)) {
		if (out[key] === undefined || out[key] === null || out[key] === '') delete out[key];
	}
	return out;
}

/** The body of POST /documents/{id}/share. An option that is not added keeps the link's setting. Pure. */
export function buildShareBody(options: { allowCopy?: boolean }): IDataObject {
	return typeof options.allowCopy === 'boolean' ? { allowCopy: options.allowCopy } : {};
}

/** The document id from an editor URL, a share-less id or a resource locator value. Pure. */
export function documentIdFrom(value: unknown): string {
	const text = String(value ?? '').trim();
	const match = text.match(/\/documents\/([^/?#]+)/);
	return match ? match[1] : text;
}

/** Templates as dropdown options, by name. Pure. */
export function templateOptions(
	templates: Array<{ id: string; name: string; category?: string; description?: string }>,
): INodePropertyOptions[] {
	return templates
		.map((t) => ({
			name: t.category ? `${t.name} (${t.category})` : t.name,
			value: t.id,
			description: t.description,
		}))
		.sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * A person's message from an API error. Our error body is
 * `{ error: { code, message } }`; n8n puts it in different places
 * depending on the helper and the version. Pure.
 */
export function apiErrorMessage(error: unknown): string | undefined {
	const e = error as {
		response?: { body?: unknown; data?: unknown };
		cause?: { response?: { body?: unknown; data?: unknown } };
		context?: { data?: unknown };
		description?: unknown;
	};
	const bodies = [
		e?.response?.body,
		e?.response?.data,
		e?.cause?.response?.body,
		e?.cause?.response?.data,
		e?.context?.data,
		e?.description,
	];
	for (const raw of bodies) {
		let body = raw;
		if (typeof body === 'string') {
			try {
				body = JSON.parse(body);
			} catch {
				continue;
			}
		}
		const inner = (body as { error?: { code?: unknown; message?: unknown } } | undefined)?.error;
		if (inner && typeof inner.message === 'string') {
			return typeof inner.code === 'string' ? `${inner.message} (${inner.code})` : inner.message;
		}
	}
	return undefined;
}

/** The HTTP status of an API error, if n8n kept it. Pure. */
export function apiErrorStatus(error: unknown): number | undefined {
	const e = error as {
		httpCode?: unknown;
		statusCode?: unknown;
		response?: { status?: unknown; statusCode?: unknown };
		cause?: { response?: { status?: unknown } };
	};
	const values = [e?.httpCode, e?.statusCode, e?.response?.status, e?.response?.statusCode, e?.cause?.response?.status];
	for (const value of values) {
		const n = Number(value);
		if (Number.isInteger(n) && n >= 100) return n;
	}
	return undefined;
}

/** True when two event lists hold the same events, in any order. Pure. */
export function sameEvents(a: unknown, b: string[]): boolean {
	if (!Array.isArray(a) || a.length !== b.length) return false;
	const set = new Set(a);
	return b.every((event) => set.has(event));
}
