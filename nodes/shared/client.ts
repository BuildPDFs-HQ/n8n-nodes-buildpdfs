// The header that tells BuildPDFs which program calls the API: its request
// log keeps the name, so support can tell n8n's calls from Zapier's. The
// name and the value format are CLIENT_HEADER and clientHeaderValue() of
// @buildpdfs/contract/v1 (packages/contract/src/v1/client.ts in the
// BuildPDFs repo). This package is published on its own, so they are
// copied here; test/client.test.cts checks the copy against the contract
// and the package version.
export const CLIENT_HEADER = 'BuildPDFs-Client';
export const CLIENT_VALUE = 'n8n/0.1.1';
