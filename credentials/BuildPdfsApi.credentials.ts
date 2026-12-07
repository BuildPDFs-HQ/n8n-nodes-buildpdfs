import type {
	IAuthenticateGeneric,
	Icon,
	ICredentialTestRequest,
	ICredentialType,
	INodeProperties,
} from 'n8n-workflow';
import { CLIENT_HEADER, CLIENT_VALUE } from '../nodes/shared/client';

export class BuildPdfsApi implements ICredentialType {
	name = 'buildPdfsApi';

	displayName = 'BuildPDFs API';

	icon: Icon = { light: 'file:../icons/buildpdfs.svg', dark: 'file:../icons/buildpdfs.dark.svg' };

	documentationUrl = 'https://buildpdfs.com/integrations/n8n';

	properties: INodeProperties[] = [
		{
			displayName: 'API Key',
			name: 'apiKey',
			type: 'string',
			typeOptions: { password: true },
			default: '',
			required: true,
			placeholder: 'bp_live_...',
			description:
				'Make a key in BuildPDFs: <a href="https://buildpdfs.com/dashboard/settings?tab=api-keys">Settings → API & apps</a>. It starts with bp_live_. Keys need a paid BuildPDFs plan.',
		},
		{
			displayName: 'API URL',
			name: 'baseUrl',
			type: 'string',
			default: 'https://buildpdfs.com/api/v1',
			description: 'Change it only to test against another BuildPDFs server',
		},
	];

	authenticate: IAuthenticateGeneric = {
		type: 'generic',
		properties: {
			headers: {
				Authorization: '=Bearer {{$credentials.apiKey}}',
			},
		},
	};

	test: ICredentialTestRequest = {
		request: {
			baseURL: '={{($credentials.baseUrl || "https://buildpdfs.com/api/v1").replace(/\\/+$/, "")}}',
			url: '/me',
			method: 'GET',
			headers: { [CLIENT_HEADER]: CLIENT_VALUE },
		},
	};
}
