// Standard Webhooks check (https://www.standardwebhooks.com). BuildPDFs signs
// each webhook delivery and each run callback this way:
//   webhook-signature: "v1,<base64 HMAC-SHA256 of '<id>.<timestamp>.<body>'>"
// The key is the secret after "whsec_", base64-decoded.
import { createHmac, timingSafeEqual } from 'crypto';

/** The most seconds between the webhook-timestamp and now. */
export const SIGNATURE_TOLERANCE_SECONDS = 5 * 60;

const SECRET_PREFIX = 'whsec_';

export type SignatureCheck =
	| { ok: true }
	| { ok: false; reason: 'missing_headers' | 'bad_timestamp' | 'stale' | 'no_match' };

/** The "v1,<base64>" value for one message. Pure. */
export function signStandardWebhook(input: {
	secret: string;
	id: string;
	timestamp: number | string;
	body: string;
}): string {
	const raw = input.secret.startsWith(SECRET_PREFIX)
		? input.secret.slice(SECRET_PREFIX.length)
		: input.secret;
	const key = Buffer.from(raw, 'base64');
	const mac = createHmac('sha256', key)
		.update(`${input.id}.${input.timestamp}.${input.body}`)
		.digest('base64');
	return `v1,${mac}`;
}

/**
 * Checks the three Standard Webhooks headers against the raw body.
 * `signature` can hold more than one value, separated by spaces (a key
 * rotation sends two). Compare in constant time. Pure.
 */
export function verifyStandardWebhook(input: {
	secret: string;
	id: string | undefined;
	timestamp: string | undefined;
	signature: string | undefined;
	body: string;
	nowSeconds: number;
	toleranceSeconds?: number;
}): SignatureCheck {
	const { id, timestamp, signature } = input;
	if (!id || !timestamp || !signature) return { ok: false, reason: 'missing_headers' };
	if (!/^\d+$/.test(timestamp)) return { ok: false, reason: 'bad_timestamp' };
	const tolerance = input.toleranceSeconds ?? SIGNATURE_TOLERANCE_SECONDS;
	if (Math.abs(input.nowSeconds - Number(timestamp)) > tolerance) {
		return { ok: false, reason: 'stale' };
	}
	const expected = Buffer.from(
		signStandardWebhook({ secret: input.secret, id, timestamp, body: input.body }),
	);
	const match = signature.split(' ').some((value) => {
		const candidate = Buffer.from(value.trim());
		return candidate.length === expected.length && timingSafeEqual(candidate, expected);
	});
	return match ? { ok: true } : { ok: false, reason: 'no_match' };
}
