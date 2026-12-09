// Programmatic style: Create and Edit start a run, poll it, then make and
// download the PDF. That is several dependent requests per item and a
// binary file, which the declarative style cannot do.
import type {
	IDataObject,
	IExecuteFunctions,
	ILoadOptionsFunctions,
	INodeExecutionData,
	INodeListSearchResult,
	INodePropertyOptions,
	INodeType,
	INodeTypeDescription,
	JsonObject,
} from 'n8n-workflow';
import { NodeApiError, NodeConnectionTypes, NodeOperationError, sleep } from 'n8n-workflow';
import {
	buildCreateBody,
	buildMessageBody,
	buildShareBody,
	documentIdFrom,
	idempotencyKey,
	isRunning,
	isToolType,
	pollDelays,
	templateOptions,
	toolResult,
	type CreateFields,
	type WaitFor,
} from '../shared/mapping';
import { apiRequest } from '../shared/transport';
import {
	documentProperties,
	operationProperties,
	resourceProperty,
	runProperties,
	templateProperties,
} from './descriptions';

/** A request body from the parameters. A wrong parameter is the user's error. */
function toBody(this: IExecuteFunctions, itemIndex: number, build: () => IDataObject): IDataObject {
	try {
		return build();
	} catch (error) {
		throw new NodeOperationError(this.getNode(), (error as Error).message, { itemIndex });
	}
}

/** Get the run until it ends or the time is up. */
async function waitForRun(
	this: IExecuteFunctions,
	run: IDataObject,
	maxWaitSeconds: number,
	itemIndex: number,
): Promise<IDataObject> {
	let current = run;
	for (const delay of pollDelays(maxWaitSeconds)) {
		if (!isRunning(current)) return current;
		if (this.getExecutionCancelSignal?.()?.aborted) break;
		await sleep(delay);
		current = await apiRequest.call(this, 'GET', `/runs/${encodeURIComponent(String(run.id))}`, {
			itemIndex,
		});
	}
	if (!isRunning(current)) return current;
	throw new NodeOperationError(
		this.getNode(),
		`The run is still going after ${maxWaitSeconds} seconds`,
		{
			itemIndex,
			description: `Run ID: ${String(run.id)}, document ID: ${String(run.documentId)}. The run goes on. Get it later with Run → Get, or use the BuildPDFs Trigger (Document Ready).`,
		},
	);
}

/** Make the PDF of a document. The answer has a signed download link. */
async function requestExport(
	this: IExecuteFunctions,
	documentId: string,
	itemIndex: number,
): Promise<IDataObject> {
	return (await apiRequest.call(
		this,
		'POST',
		`/documents/${encodeURIComponent(documentId)}/export`,
		{ itemIndex },
	)) as IDataObject;
}

/** Make the PDF of a document and download it into a binary field. */
async function exportPdf(
	this: IExecuteFunctions,
	documentId: string,
	binaryPropertyName: string,
	itemIndex: number,
): Promise<{ json: IDataObject; binary: INodeExecutionData['binary'] }> {
	const pdf = await requestExport.call(this, documentId, itemIndex);
	let file: ArrayBuffer;
	try {
		// A signed link to the file store: it needs no API key.
		file = (await this.helpers.httpRequest({
			method: 'GET',
			url: String(pdf.url),
			encoding: 'arraybuffer',
			json: false,
		})) as ArrayBuffer;
	} catch (error) {
		throw new NodeApiError(this.getNode(), error as JsonObject, {
			message: 'The PDF could not be downloaded',
			itemIndex,
		});
	}
	const binaryData = await this.helpers.prepareBinaryData(
		Buffer.from(file),
		String(pdf.filename || 'document.pdf'),
		'application/pdf',
	);
	return { json: pdf, binary: { [binaryPropertyName]: binaryData } };
}

export class BuildPdfs implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'BuildPDFs',
		name: 'buildPdfs',
		icon: { light: 'file:../../icons/buildpdfs.svg', dark: 'file:../../icons/buildpdfs.dark.svg' },
		group: ['transform'],
		version: 1,
		subtitle: '={{$parameter["operation"] + ": " + $parameter["resource"]}}',
		description: 'Make designed, print-ready multi-page PDFs with AI',
		defaults: { name: 'BuildPDFs' },
		inputs: [NodeConnectionTypes.Main],
		outputs: [NodeConnectionTypes.Main],
		usableAsTool: true,
		credentials: [{ name: 'buildPdfsApi', required: true }],
		properties: [
			resourceProperty,
			...operationProperties,
			...documentProperties,
			...runProperties,
			...templateProperties,
		],
	};

	methods = {
		loadOptions: {
			async getTemplates(this: ILoadOptionsFunctions): Promise<INodePropertyOptions[]> {
				const res = (await apiRequest.call(this, 'GET', '/templates')) as {
					templates: Array<{ id: string; name: string; category?: string; description?: string }>;
				};
				return [
					{ name: 'None (Blank Page)', value: '', description: 'Start from a blank page' },
					...templateOptions(res.templates ?? []),
				];
			},
		},
		listSearch: {
			async searchDocuments(
				this: ILoadOptionsFunctions,
				filter?: string,
				paginationToken?: string,
			): Promise<INodeListSearchResult> {
				const qs: IDataObject = { limit: 100 };
				if (paginationToken) qs.cursor = paginationToken;
				const res = (await apiRequest.call(this, 'GET', '/documents', { qs })) as {
					documents: Array<{ id: string; title: string; editorUrl: string }>;
					nextCursor: string | null;
				};
				const words = (filter ?? '').toLowerCase().split(/\s+/).filter(Boolean);
				const results = (res.documents ?? [])
					.filter((doc) => words.every((word) => doc.title.toLowerCase().includes(word)))
					.map((doc) => ({ name: doc.title, value: doc.id, url: doc.editorUrl }));
				return { results, paginationToken: res.nextCursor ?? undefined };
			},
		},
	};

	async execute(this: IExecuteFunctions): Promise<INodeExecutionData[][]> {
		const items = this.getInputData();
		const returnData: INodeExecutionData[] = [];
		// As an AI Agent tool, the node never returns a file: an agent cannot read one.
		const asTool = isToolType(this.getNode().type);

		for (let i = 0; i < items.length; i++) {
			try {
				const resource = this.getNodeParameter('resource', i) as string;
				const operation = this.getNodeParameter('operation', i) as string;

				if (resource === 'document' && (operation === 'create' || operation === 'edit')) {
					const fields = this.getNodeParameter('options', i, {}) as CreateFields;
					const waitFor = this.getNodeParameter('waitFor', i) as WaitFor;
					const headers = {
						'Idempotency-Key': idempotencyKey({
							executionId: String(this.getExecutionId()),
							nodeId: this.getNode().id,
							operation,
							itemIndex: i,
						}),
					};

					let documentId: string;
					let document: IDataObject | undefined;
					let run: IDataObject | null;
					if (operation === 'create') {
						const body = toBody.call(this, i, () =>
							buildCreateBody({
								prompt: this.getNodeParameter('prompt', i, '') as string,
								templateId: this.getNodeParameter('templateId', i, '') as string,
								fields,
							}),
						);
						const res = (await apiRequest.call(this, 'POST', '/documents', {
							body,
							headers,
							itemIndex: i,
						})) as { document: IDataObject; run: IDataObject | null };
						document = res.document;
						documentId = String(res.document.id);
						run = res.run;
					} else {
						documentId = documentIdFrom(
							this.getNodeParameter('documentId', i, '', { extractValue: true }),
						);
						const body = toBody.call(this, i, () =>
							buildMessageBody({ prompt: this.getNodeParameter('prompt', i) as string, fields }),
						);
						run = (await apiRequest.call(
							this,
							'POST',
							`/documents/${encodeURIComponent(documentId)}/messages`,
							{ body, headers, itemIndex: i },
						)) as IDataObject;
					}

					const waited = waitFor !== 'nothing' && run !== null;
					if (waited) {
						const maxWaitSeconds = this.getNodeParameter('maxWaitSeconds', i, 600) as number;
						run = await waitForRun.call(this, run as IDataObject, maxWaitSeconds, i);
						if (run.status !== 'succeeded') {
							throw new NodeOperationError(
								this.getNode(),
								run.status === 'failed'
									? `The run failed: ${String(run.error ?? 'no reason given')}`
									: 'The run was canceled',
								{ itemIndex: i, description: `Run ID: ${String(run.id)}, document ID: ${documentId}` },
							);
						}
					}

					// After a run, get the document again: its title and latest run change during the run.
					// Edit gives only the run, so an agent needs the document for its title and links.
					if (waited || (asTool && !document)) {
						document = (await apiRequest.call(
							this,
							'GET',
							`/documents/${encodeURIComponent(documentId)}`,
							{ itemIndex: i },
						)) as IDataObject;
					}

					if (asTool) {
						const pdf = waitFor === 'pdf' ? await requestExport.call(this, documentId, i) : null;
						returnData.push({ json: toolResult({ documentId, document, run, pdf }), pairedItem: { item: i } });
						continue;
					}

					const pdf =
						waitFor === 'pdf'
							? await exportPdf.call(this, documentId, this.getNodeParameter('binaryPropertyName', i) as string, i)
							: null;
					// The short fields come first, so the next node can map them (for example
					// {{ $json.documentId }}). "document", "run" and "export" stay for older workflows.
					const json: IDataObject = {
						...toolResult({ documentId, document, run, pdf: pdf?.json }),
						...(document ? { document } : {}),
						run,
						...(pdf ? { export: pdf.json } : {}),
					};
					returnData.push({ json, ...(pdf ? { binary: pdf.binary } : {}), pairedItem: { item: i } });
					continue;
				}

				if (resource === 'document') {
					if (operation === 'getAll') {
						const returnAll = this.getNodeParameter('returnAll', i) as boolean;
						const limit = returnAll ? Infinity : (this.getNodeParameter('limit', i) as number);
						const documents: IDataObject[] = [];
						let cursor: string | null = null;
						do {
							const qs: IDataObject = { limit: Math.min(100, limit - documents.length) };
							if (cursor) qs.cursor = cursor;
							const res = (await apiRequest.call(this, 'GET', '/documents', { qs, itemIndex: i })) as {
								documents: IDataObject[];
								nextCursor: string | null;
							};
							documents.push(...res.documents);
							cursor = res.nextCursor;
						} while (cursor && documents.length < limit);
						for (const doc of documents.slice(0, limit)) {
							returnData.push({ json: doc, pairedItem: { item: i } });
						}
						continue;
					}

					const documentId = documentIdFrom(
						this.getNodeParameter('documentId', i, '', { extractValue: true }),
					);
					const path = `/documents/${encodeURIComponent(documentId)}`;
					if (operation === 'get') {
						const doc = (await apiRequest.call(this, 'GET', path, { itemIndex: i })) as IDataObject;
						returnData.push({ json: doc, pairedItem: { item: i } });
					} else if (operation === 'getShare') {
						// GET only reads: share is null when the document has no active link.
						const { share } = (await apiRequest.call(this, 'GET', `${path}/share`, {
							itemIndex: i,
						})) as { share: IDataObject | null };
						returnData.push({ json: { documentId, share }, pairedItem: { item: i } });
					} else if (operation === 'share') {
						const options = this.getNodeParameter('shareOptions', i, {}) as { allowCopy?: boolean };
						const share = (await apiRequest.call(this, 'POST', `${path}/share`, {
							body: buildShareBody(options),
							itemIndex: i,
						})) as IDataObject;
						returnData.push({ json: { documentId, ...share }, pairedItem: { item: i } });
					} else if (operation === 'export' && asTool) {
						const pdf = await requestExport.call(this, documentId, i);
						returnData.push({ json: toolResult({ documentId, pdf }), pairedItem: { item: i } });
					} else if (operation === 'export') {
						const binaryPropertyName = this.getNodeParameter('binaryPropertyName', i) as string;
						const pdf = await exportPdf.call(this, documentId, binaryPropertyName, i);
						returnData.push({ json: { documentId, ...pdf.json }, binary: pdf.binary, pairedItem: { item: i } });
					}
					continue;
				}

				if (resource === 'run' && operation === 'get') {
					const runId = (this.getNodeParameter('runId', i) as string).trim();
					const run = (await apiRequest.call(this, 'GET', `/runs/${encodeURIComponent(runId)}`, {
						itemIndex: i,
					})) as IDataObject;
					returnData.push({ json: run, pairedItem: { item: i } });
					continue;
				}

				if (resource === 'template' && operation === 'getAll') {
					const returnAll = this.getNodeParameter('returnAll', i) as boolean;
					const filters = this.getNodeParameter('filters', i, {}) as { query?: string };
					const qs: IDataObject = {};
					if (!returnAll) qs.limit = this.getNodeParameter('limit', i) as number;
					if (filters.query?.trim()) qs.query = filters.query.trim();
					const res = (await apiRequest.call(this, 'GET', '/templates', { qs, itemIndex: i })) as {
						templates: IDataObject[];
					};
					for (const template of res.templates) {
						returnData.push({ json: template, pairedItem: { item: i } });
					}
					continue;
				}

				throw new NodeOperationError(
					this.getNode(),
					`The operation "${operation}" is not known for "${resource}"`,
					{ itemIndex: i },
				);
			} catch (error) {
				if (this.continueOnFail()) {
					returnData.push({ json: { error: (error as Error).message }, pairedItem: { item: i } });
					continue;
				}
				// Wrapping an error of the same class gives back that error.
				if (error instanceof NodeApiError) {
					throw new NodeApiError(this.getNode(), error as unknown as JsonObject);
				}
				throw new NodeOperationError(this.getNode(), error as Error, { itemIndex: i });
			}
		}

		return [returnData];
	}
}
