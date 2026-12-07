// The calls to the BuildPDFs API v1 through n8n's authenticated request helper.
import type {
	IDataObject,
	IExecuteFunctions,
	IHookFunctions,
	IHttpRequestMethods,
	IHttpRequestOptions,
	ILoadOptionsFunctions,
	JsonObject,
} from 'n8n-workflow';
import { NodeApiError } from 'n8n-workflow';
import { CLIENT_HEADER, CLIENT_VALUE } from './client';
import { apiErrorMessage, apiErrorStatus, baseUrl } from './mapping';

export const CREDENTIAL_NAME = 'buildPdfsApi';

type Context = IExecuteFunctions | IHookFunctions | ILoadOptionsFunctions;

/** One API request, with the client header. An error becomes a NodeApiError with our message. */
export async function apiRequest(
	this: Context,
	method: IHttpRequestMethods,
	path: string,
	options: { body?: IDataObject; qs?: IDataObject; headers?: IDataObject; itemIndex?: number } = {},
	// eslint-disable-next-line @typescript-eslint/no-explicit-any
): Promise<any> {
	const credentials = await this.getCredentials(CREDENTIAL_NAME);
	const request: IHttpRequestOptions = {
		method,
		url: `${baseUrl(credentials.baseUrl)}${path}`,
		json: true,
		headers: { [CLIENT_HEADER]: CLIENT_VALUE, ...options.headers },
	};
	if (options.body) request.body = options.body;
	if (options.qs) request.qs = options.qs;
	try {
		return await this.helpers.httpRequestWithAuthentication.call(this, CREDENTIAL_NAME, request);
	} catch (error) {
		const status = apiErrorStatus(error);
		throw new NodeApiError(this.getNode(), error as JsonObject, {
			message: apiErrorMessage(error),
			httpCode: status ? String(status) : undefined,
			itemIndex: options.itemIndex,
		});
	}
}
