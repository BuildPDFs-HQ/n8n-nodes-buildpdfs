// Webhook trigger. On activate it subscribes the n8n webhook URL to the
// chosen events (POST /webhooks) and keeps the signing secret in the
// node's static data. Each delivery is checked per Standard Webhooks
// before the workflow starts.
import type {
	IDataObject,
	IHookFunctions,
	INodeType,
	INodeTypeDescription,
	IWebhookFunctions,
	IWebhookResponseData,
	JsonObject,
} from 'n8n-workflow';
import { NodeApiError, NodeConnectionTypes, NodeOperationError } from 'n8n-workflow';
import { apiErrorStatus, sameEvents } from '../shared/mapping';
import { verifyStandardWebhook } from '../shared/signature';
import { apiRequest } from '../shared/transport';

interface ApiWebhook {
	id: string;
	url: string;
	events: string[];
	disabledAt: string | null;
}

interface StaticData {
	webhookId?: string;
	secret?: string;
}

function chosenEvents(this: IHookFunctions): string[] {
	return [...(this.getNodeParameter('events') as string[])].sort();
}

async function deleteWebhook(this: IHookFunctions, id: string): Promise<void> {
	try {
		await apiRequest.call(this, 'DELETE', `/webhooks/${encodeURIComponent(id)}`);
	} catch (error) {
		// Already gone: that is the goal.
		if (apiErrorStatus(error) === 404) return;
		throw new NodeApiError(this.getNode(), error as JsonObject);
	}
}

export class BuildPdfsTrigger implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'BuildPDFs Trigger',
		name: 'buildPdfsTrigger',
		icon: { light: 'file:../../icons/buildpdfs.svg', dark: 'file:../../icons/buildpdfs.dark.svg' },
		group: ['trigger'],
		version: 1,
		subtitle: '={{$parameter["events"].join(", ")}}',
		description: 'Starts the workflow when a document is ready, a run fails, a PDF is made or a shared document is opened',
		defaults: { name: 'BuildPDFs Trigger' },
		inputs: [],
		outputs: [NodeConnectionTypes.Main],
		credentials: [{ name: 'buildPdfsApi', required: true }],
		webhooks: [
			{
				name: 'default',
				httpMethod: 'POST',
				responseMode: 'onReceived',
				path: 'webhook',
			},
		],
		properties: [
			{
				displayName: 'Events',
				name: 'events',
				type: 'multiOptions',
				required: true,
				default: ['run.succeeded'],
				options: [
					{
						name: 'Document Ready',
						value: 'run.succeeded',
						description: 'A run ended well: the document is made or changed',
					},
					{
						name: 'Document Viewed',
						value: 'document.viewed',
						description: 'Someone opened the share link (at most once per document each 30 minutes)',
					},
					{
						name: 'PDF Exported',
						value: 'document.exported',
						description: 'A PDF was made, in BuildPDFs or by a workflow',
					},
					{
						name: 'Run Failed',
						value: 'run.failed',
						description: 'A run did not finish',
					},
				],
			},
			{
				displayName:
					'n8n must be reachable on a public https address for BuildPDFs to send events. Each listening workflow (test or active) uses one of your webhooks.',
				name: 'notice',
				type: 'notice',
				default: '',
			},
		],
	};

	webhookMethods = {
		default: {
			async checkExists(this: IHookFunctions): Promise<boolean> {
				const data = this.getWorkflowStaticData('node') as StaticData;
				// Without the secret the node cannot check deliveries: make a new webhook.
				if (!data.webhookId || !data.secret) return false;
				const url = this.getNodeWebhookUrl('default');
				const res = (await apiRequest.call(this, 'GET', '/webhooks')) as { webhooks: ApiWebhook[] };
				const hook = (res.webhooks ?? []).find((w) => w.id === data.webhookId);
				if (hook && !hook.disabledAt && hook.url === url && sameEvents(hook.events, chosenEvents.call(this))) {
					return true;
				}
				delete data.webhookId;
				delete data.secret;
				return false;
			},

			async create(this: IHookFunctions): Promise<boolean> {
				const data = this.getWorkflowStaticData('node') as StaticData;
				const url = this.getNodeWebhookUrl('default') as string;
				const events = chosenEvents.call(this);

				// A webhook for this URL that the node has no secret for, or with
				// other events, blocks a new one (one URL, one webhook). It is this
				// node's own URL, so remove it first.
				const res = (await apiRequest.call(this, 'GET', '/webhooks')) as { webhooks: ApiWebhook[] };
				for (const hook of res.webhooks ?? []) {
					if (hook.url === url) await deleteWebhook.call(this, hook.id);
				}

				let created = (await apiRequest.call(this, 'POST', '/webhooks', {
					body: { url, events },
				})) as ApiWebhook & { secret: string | null; existing: boolean };
				if (created.existing || !created.secret) {
					// Another activation made it in between: it has no secret for us.
					await deleteWebhook.call(this, created.id);
					created = (await apiRequest.call(this, 'POST', '/webhooks', {
						body: { url, events },
					})) as ApiWebhook & { secret: string | null; existing: boolean };
				}
				if (!created.secret) {
					throw new NodeOperationError(
						this.getNode(),
						'BuildPDFs did not return a signing secret for the webhook',
						{ description: 'Delete the webhook for this URL in BuildPDFs and activate the workflow again.' },
					);
				}
				data.webhookId = created.id;
				data.secret = created.secret;
				return true;
			},

			async delete(this: IHookFunctions): Promise<boolean> {
				const data = this.getWorkflowStaticData('node') as StaticData;
				if (data.webhookId) await deleteWebhook.call(this, data.webhookId);
				delete data.webhookId;
				delete data.secret;
				return true;
			},
		},
	};

	async webhook(this: IWebhookFunctions): Promise<IWebhookResponseData> {
		const req = this.getRequestObject();
		const headers = this.getHeaderData();
		const body = this.getBodyData();
		const data = this.getWorkflowStaticData('node') as StaticData;

		if (data.secret) {
			const raw = (req as unknown as { rawBody?: Buffer | string }).rawBody;
			const header = (name: string) => {
				const value = headers[name];
				return Array.isArray(value) ? value[0] : value;
			};
			const check = verifyStandardWebhook({
				secret: data.secret,
				id: header('webhook-id'),
				timestamp: header('webhook-timestamp'),
				signature: header('webhook-signature'),
				body: raw === undefined ? JSON.stringify(body) : raw.toString(),
				nowSeconds: Math.floor(Date.now() / 1000),
			});
			if (!check.ok) {
				const res = this.getResponseObject();
				res.status(401).json({ error: 'invalid_signature', reason: check.reason });
				return { noWebhookResponse: true };
			}
		}

		const events = this.getNodeParameter('events') as string[];
		if (typeof body.type === 'string' && !events.includes(body.type)) {
			// Not an event this node listens to: answer 200 and do nothing.
			return { webhookResponse: { received: true } };
		}

		return { workflowData: [this.helpers.returnJsonArray(body as IDataObject)] };
	}
}
