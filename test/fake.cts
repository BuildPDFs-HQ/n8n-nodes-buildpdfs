// A small stand-in for n8n's function contexts: it records each request
// and answers from a list of routes.
import type { IDataObject, IHttpRequestOptions } from 'n8n-workflow';

export interface Call {
	method: string;
	url: string;
	body?: unknown;
	qs?: IDataObject;
	headers?: IDataObject;
	auth: boolean;
	encoding?: string;
}

export type Route = (call: Call) => unknown;

export function httpError(status: number, code: string, message: string) {
	return Object.assign(new Error(`Request failed with status code ${status}`), {
		httpCode: String(status),
		response: { status, data: { error: { code, message } } },
	});
}

export function fakeContext(input: {
	params: Record<string, unknown>;
	routes: Array<[string, Route]>;
	items?: number;
	staticData?: IDataObject;
	webhookUrl?: string;
	continueOnFail?: boolean;
	nodeType?: string;
	request?: { headers: Record<string, string>; rawBody: Buffer; body: IDataObject };
}) {
	const calls: Call[] = [];
	const staticData = input.staticData ?? {};
	const response = { statusCode: 200, sent: undefined as unknown };
	const answer = (options: IHttpRequestOptions, auth: boolean) => {
		const call: Call = {
			method: options.method ?? 'GET',
			url: options.url,
			body: options.body,
			qs: options.qs,
			headers: options.headers,
			auth,
			encoding: options.encoding,
		};
		calls.push(call);
		const key = `${call.method} ${call.url}`;
		const route = input.routes.find(([pattern]) => pattern === key);
		if (!route) throw new Error(`No route for ${key}`);
		return Promise.resolve().then(() => route[1](call));
	};
	const node = { id: 'node-1', name: 'BuildPDFs', type: input.nodeType ?? '@buildpdfs/n8n-nodes-buildpdfs.buildPdfs', typeVersion: 1, position: [0, 0], parameters: {} };
	const context = {
		getInputData: () => Array.from({ length: input.items ?? 1 }, () => ({ json: {} })),
		getNodeParameter: (name: string, _i: number, fallback?: unknown, options?: { extractValue?: boolean }) => {
			const value = name in input.params ? input.params[name] : fallback;
			if (options?.extractValue && value && typeof value === 'object') return (value as { value: unknown }).value;
			return value;
		},
		getNode: () => node,
		getExecutionId: () => 'exec-7',
		getExecutionCancelSignal: () => undefined,
		continueOnFail: () => input.continueOnFail ?? false,
		getCredentials: async () => ({ apiKey: 'bp_live_test', baseUrl: 'https://api.test/api/v1/' }),
		getWorkflowStaticData: () => staticData,
		getNodeWebhookUrl: () => input.webhookUrl ?? 'https://n8n.example.com/webhook/abc/webhook',
		getRequestObject: () => input.request,
		getHeaderData: () => input.request?.headers ?? {},
		getBodyData: () => input.request?.body ?? {},
		getResponseObject: () => ({
			status(code: number) {
				response.statusCode = code;
				return this;
			},
			json(body: unknown) {
				response.sent = body;
				return this;
			},
		}),
		helpers: {
			httpRequestWithAuthentication: (_name: string, options: IHttpRequestOptions) => answer(options, true),
			httpRequest: (options: IHttpRequestOptions) => answer(options, false),
			prepareBinaryData: async (data: Buffer, fileName: string, mimeType: string) => ({
				data: data.toString('base64'),
				fileName,
				mimeType,
			}),
			returnJsonArray: (data: IDataObject) => [{ json: data }],
		},
	};
	return { context, calls, staticData, response };
}
