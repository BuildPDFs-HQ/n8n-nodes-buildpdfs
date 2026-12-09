// The parameters of the BuildPDFs node, by resource.
import type { INodeProperties } from 'n8n-workflow';

const DOCUMENT_TYPES = [
	'document',
	'report',
	'guide',
	'worksheet',
	'whitepaper',
	'playbook',
	'ebook',
	'presentation',
];

const show = (resource: string, operation: string[], extra: Record<string, unknown[]> = {}) => ({
	show: { resource: [resource], operation, ...extra },
});

// '@tool' is true when the node runs as an AI Agent tool (its type name ends
// in "Tool"). In that mode some fields have other defaults.
const NODE = { '@tool': [false] };
const TOOL = { '@tool': [true] };

/**
 * A value that the model fills in. It is the same text the editor writes for
 * "Let the model define this parameter", so the user can still change it.
 */
const fromAI = (key: string, description: string) =>
	`={{ /*n8n-auto-generated-fromAI-override*/ $fromAI('${key}', \`${description}\`, 'string') }}`;

export const resourceProperty: INodeProperties = {
	displayName: 'Resource',
	name: 'resource',
	type: 'options',
	noDataExpression: true,
	options: [
		{ name: 'Document', value: 'document' },
		{ name: 'Run', value: 'run' },
		{ name: 'Template', value: 'template' },
	],
	default: 'document',
};

export const operationProperties: INodeProperties[] = [
	{
		displayName: 'Operation',
		name: 'operation',
		type: 'options',
		noDataExpression: true,
		displayOptions: { show: { resource: ['document'] } },
		options: [
			{
				name: 'Create',
				value: 'create',
				description: 'Make a document from a prompt, a template or both',
				action: 'Create a document',
			},
			{
				name: 'Edit',
				value: 'edit',
				description: 'Ask for changes to a document (starts a run)',
				action: 'Edit a document',
			},
			{
				name: 'Export PDF',
				value: 'export',
				description: 'Make the PDF and download it as a file (for an AI Agent: its link)',
				action: 'Export a document as PDF',
			},
			{
				name: 'Get',
				value: 'get',
				description: 'Get a document and its latest run',
				action: 'Get a document',
			},
			{
				name: 'Get Many',
				value: 'getAll',
				description: 'List your documents, last updated first',
				action: 'Get many documents',
			},
			{
				name: 'Get Share Link',
				value: 'getShare',
				description: 'Get the share link and its view and copy counts, without making one',
				action: 'Get the share link of a document',
			},
			{
				name: 'Share',
				value: 'share',
				description: 'Get the public share link (made on first use)',
				action: 'Share a document',
			},
		],
		default: 'create',
	},
	{
		displayName: 'Operation',
		name: 'operation',
		type: 'options',
		noDataExpression: true,
		displayOptions: { show: { resource: ['run'] } },
		options: [
			{ name: 'Get', value: 'get', description: 'Get a run and its status', action: 'Get a run' },
		],
		default: 'get',
	},
	{
		displayName: 'Operation',
		name: 'operation',
		type: 'options',
		noDataExpression: true,
		displayOptions: { show: { resource: ['template'] } },
		options: [
			{
				name: 'Get Many',
				value: 'getAll',
				description: 'List the templates',
				action: 'Get many templates',
			},
		],
		default: 'getAll',
	},
];

const documentLocator: INodeProperties = {
	displayName: 'Document',
	name: 'documentId',
	type: 'resourceLocator',
	default: { mode: 'id', value: '' },
	required: true,
	description: 'The document to use',
	hint: 'Map the documentId from an earlier BuildPDFs node, for example {{ $json.documentId }}',
	modes: [
		{
			displayName: 'By ID',
			name: 'id',
			type: 'string',
			placeholder: 'e.g. {{ $json.documentId }}',
		},
		{
			displayName: 'From List',
			name: 'list',
			type: 'list',
			typeOptions: { searchListMethod: 'searchDocuments', searchable: true },
		},
		{
			displayName: 'By URL',
			name: 'url',
			type: 'string',
			placeholder: 'https://buildpdfs.com/dashboard/documents/...',
			validation: [
				{
					type: 'regex',
					properties: {
						regex: 'https?://.+/documents/[^/?#]+.*',
						errorMessage: 'Paste the address of the document in the BuildPDFs editor',
					},
				},
			],
			extractValue: { type: 'regex', regex: '/documents/([^/?#]+)' },
		},
	],
};

/** The document field for the given operations: an ID (mapped from an earlier node) or a list for people, an ID from the model for an agent. */
const documentField = (operations: string[]): INodeProperties[] => [
	{ ...documentLocator, displayOptions: show('document', operations, NODE) },
	{
		...documentLocator,
		default: {
			__rl: true,
			mode: 'id',
			value: fromAI('documentId', 'The ID of the BuildPDFs document, from an earlier Create'),
		},
		displayOptions: show('document', operations, TOOL),
	},
];

const waitOptions = (pdfName: string, pdfDescription: string) => [
	{
		name: 'Nothing',
		value: 'nothing',
		description: 'Return at once with the run while it goes on',
	},
	{
		name: 'Run to End',
		value: 'run',
		description: 'Wait until the run ends, then return it',
	},
	{ name: pdfName, value: 'pdf', description: pdfDescription },
];

const waitProperties = (operation: string): INodeProperties[] => [
	{
		displayName: 'Wait For',
		name: 'waitFor',
		type: 'options',
		noDataExpression: true,
		displayOptions: show('document', [operation], NODE),
		options: waitOptions(
			'PDF',
			'Wait until the run ends, then make the PDF and return it as a file',
		),
		default: 'pdf',
		description:
			'A run takes 1 to 5 minutes. For long waits, use Nothing with a callback URL and a Wait node, or the BuildPDFs Trigger.',
	},
	{
		// As a tool: wait for the run and return links. An agent cannot read a file.
		displayName: 'Wait For',
		name: 'waitFor',
		type: 'options',
		noDataExpression: true,
		displayOptions: show('document', [operation], TOOL),
		options: waitOptions(
			'PDF Link',
			'Wait until the run ends, then make the PDF and return its download link',
		),
		default: 'run',
		description:
			'A run takes 1 to 5 minutes. The answer has the document ID, the status and the editor link.',
	},
	{
		displayName: 'Put Output File in Field',
		name: 'binaryPropertyName',
		type: 'string',
		default: 'data',
		required: true,
		displayOptions: show('document', [operation], { ...NODE, waitFor: ['pdf'] }),
		hint: 'The name of the output binary field to put the PDF in',
	},
	{
		displayName: 'Max Wait (Seconds)',
		name: 'maxWaitSeconds',
		type: 'number',
		typeOptions: { minValue: 10, maxValue: 3600 },
		default: 600,
		displayOptions: { show: { resource: ['document'], operation: [operation], waitFor: ['run', 'pdf'] } },
		description:
			'Stop waiting after this many seconds. The node then fails with the run ID; the run goes on.',
	},
];

const runFields = (operation: string): INodeProperties => ({
	displayName: 'Options',
	name: 'options',
	type: 'collection',
	placeholder: 'Add Option',
	default: {},
	displayOptions: show('document', [operation]),
	options: [
		...(operation === 'create'
			? ([
					{
						displayName: 'Title',
						name: 'title',
						type: 'string',
						default: '',
						description: 'The title of the document. Default: BuildPDFs names it.',
					},
					{
						displayName: 'Type',
						name: 'type',
						type: 'options',
						options: DOCUMENT_TYPES.map((value) => ({
							name: value.charAt(0).toUpperCase() + value.slice(1),
							value,
						})),
						default: 'document',
						description: "The kind of document. Default: the template's type, else Document.",
					},
				] as INodeProperties[])
			: []),
		{
			displayName: 'Attachments',
			name: 'attachments',
			type: 'fixedCollection',
			typeOptions: { multipleValues: true },
			default: {},
			placeholder: 'Add Attachment',
			description: 'Files on the public internet (https) for the document, at most 10',
			options: [
				{
					displayName: 'Attachment',
					name: 'values',
					values: [
						{
							displayName: 'URL',
							name: 'url',
							type: 'string',
							default: '',
							placeholder: 'https://example.com/brief.pdf',
						},
						{
							displayName: 'File Name',
							name: 'filename',
							type: 'string',
							default: '',
							description: 'The file name in the document. Default: the end of the URL.',
						},
					],
				},
			],
		},
		{
			displayName: 'Callback URL',
			name: 'callbackUrl',
			type: 'string',
			default: '',
			placeholder: '={{ $execution.resumeUrl }}',
			description:
				'BuildPDFs POSTs the end of the run to this URL once. With a Wait node set to "On Webhook Call", use {{ $execution.resumeUrl }}. Must be https.',
		},
		{
			displayName: 'Content',
			name: 'content',
			type: 'string',
			typeOptions: { rows: 6 },
			default: '',
			description:
				'Source material for the document: notes, data, a page. It is saved as a file of the document and the AI reads it.',
		},
		{
			displayName: 'Content File Name',
			name: 'contentFilename',
			type: 'string',
			default: '',
			description: 'The file name of the content in the document. Default: content.md.',
		},
		{
			displayName: 'Content Format',
			name: 'contentFormat',
			type: 'options',
			options: [
				{ name: 'HTML', value: 'html' },
				{ name: 'Markdown', value: 'markdown' },
				{ name: 'Text', value: 'text' },
			],
			default: 'markdown',
		},
	],
});

export const documentProperties: INodeProperties[] = [
	// create
	{
		displayName: 'Prompt',
		name: 'prompt',
		type: 'string',
		typeOptions: { rows: 4 },
		default: '',
		placeholder: 'A 6-page onboarding guide for new clients of a bookkeeping firm',
		displayOptions: show('document', ['create'], NODE),
		description:
			'What to make. Leave it empty to copy the template only: no run, no credits.',
	},
	{
		displayName: 'Prompt',
		name: 'prompt',
		type: 'string',
		typeOptions: { rows: 4 },
		default: fromAI(
			'prompt',
			'What document to make: its purpose, audience, number of pages and the facts to put in it',
		),
		displayOptions: show('document', ['create'], TOOL),
		description: 'What to make. Defined by the model by default.',
	},
	{
		displayName: 'Template Name or ID',
		name: 'templateId',
		type: 'options',
		typeOptions: { loadOptionsMethod: 'getTemplates' },
		default: '',
		displayOptions: show('document', ['create']),
		description:
			'The design to start from. Choose from the list, or specify an ID using an <a href="https://docs.n8n.io/code/expressions/">expression</a>.',
	},
	...waitProperties('create'),
	runFields('create'),

	// edit
	...documentField(['edit']),
	{
		displayName: 'Prompt',
		name: 'prompt',
		type: 'string',
		typeOptions: { rows: 4 },
		default: '',
		required: true,
		placeholder: 'Add a pricing table on page 3 and make the cover darker',
		displayOptions: show('document', ['edit'], NODE),
		description: 'What to change',
	},
	{
		displayName: 'Prompt',
		name: 'prompt',
		type: 'string',
		typeOptions: { rows: 4 },
		default: fromAI('prompt', 'What to change in the document, for example: add a pricing table on page 3'),
		required: true,
		displayOptions: show('document', ['edit'], TOOL),
		description: 'What to change. Defined by the model by default.',
	},
	...waitProperties('edit'),
	runFields('edit'),

	// export, get, getShare, share
	...documentField(['export', 'get', 'getShare', 'share']),
	{
		displayName: 'Options',
		name: 'shareOptions',
		type: 'collection',
		placeholder: 'Add Option',
		default: {},
		displayOptions: show('document', ['share']),
		options: [
			{
				displayName: 'Let People Make a Copy',
				name: 'allowCopy',
				type: 'boolean',
				default: false,
				description:
					'Whether people with the link can make their own editable copy (they need a BuildPDFs account). Not added: the link keeps its setting (off for a new link).',
			},
		],
	},
	{
		displayName: 'Put Output File in Field',
		name: 'binaryPropertyName',
		type: 'string',
		default: 'data',
		required: true,
		displayOptions: show('document', ['export'], NODE),
		hint: 'The name of the output binary field to put the PDF in',
	},

	// getAll
	{
		displayName: 'Return All',
		name: 'returnAll',
		type: 'boolean',
		default: false,
		displayOptions: show('document', ['getAll']),
		description: 'Whether to return all results or only up to a given limit',
	},
	{
		displayName: 'Limit',
		name: 'limit',
		type: 'number',
		typeOptions: { minValue: 1 },
		default: 50,
		displayOptions: { show: { resource: ['document'], operation: ['getAll'], returnAll: [false] } },
		description: 'Max number of results to return',
	},
];

export const runProperties: INodeProperties[] = [
	{
		displayName: 'Run ID',
		name: 'runId',
		type: 'string',
		default: '',
		required: true,
		displayOptions: show('run', ['get']),
		description: 'The ID of the run, from Create or Edit (run.ID) or from the trigger',
	},
];

export const templateProperties: INodeProperties[] = [
	{
		displayName: 'Return All',
		name: 'returnAll',
		type: 'boolean',
		default: false,
		displayOptions: show('template', ['getAll']),
		description: 'Whether to return all results or only up to a given limit',
	},
	{
		displayName: 'Limit',
		name: 'limit',
		type: 'number',
		typeOptions: { minValue: 1, maxValue: 500 },
		default: 50,
		displayOptions: { show: { resource: ['template'], operation: ['getAll'], returnAll: [false] } },
		description: 'Max number of results to return',
	},
	{
		displayName: 'Filters',
		name: 'filters',
		type: 'collection',
		placeholder: 'Add Filter',
		default: {},
		displayOptions: show('template', ['getAll']),
		options: [
			{
				displayName: 'Search',
				name: 'query',
				type: 'string',
				default: '',
				description:
					'Only templates whose name, description, category or type has every word of this',
			},
		],
	},
];
