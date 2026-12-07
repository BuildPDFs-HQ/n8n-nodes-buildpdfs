import { strict as assert } from 'node:assert';
import { describe, it } from 'node:test';
import { signStandardWebhook, verifyStandardWebhook } from '../nodes/shared/signature';

// The reference vector of the Standard Webhooks libraries:
// standard-webhooks/libraries/javascript/src/webhook.test.ts, "sign function works".
const VECTOR = {
	secret: 'whsec_MfKQ9r8GKYqrTwjUPD8ILPZIo2LaLaSw',
	id: 'msg_p5jXN8AQM9LWM0D4loKWxJek',
	timestamp: 1614265330,
	body: '{"test": 2432232314}',
	signature: 'v1,g0hM9SsE+OTPJTGt/tmIKtSyZlE3uFJELVlNIOLJ1OE=',
};

const check = (over: Partial<Parameters<typeof verifyStandardWebhook>[0]> = {}) =>
	verifyStandardWebhook({
		secret: VECTOR.secret,
		id: VECTOR.id,
		timestamp: String(VECTOR.timestamp),
		signature: VECTOR.signature,
		body: VECTOR.body,
		nowSeconds: VECTOR.timestamp + 10,
		...over,
	});

describe('Standard Webhooks signature', () => {
	it('signs the reference vector', () => {
		assert.equal(signStandardWebhook(VECTOR), VECTOR.signature);
	});

	it('takes a secret without the whsec_ prefix', () => {
		assert.equal(signStandardWebhook({ ...VECTOR, secret: VECTOR.secret.slice(6) }), VECTOR.signature);
	});

	it('accepts the reference vector', () => {
		assert.deepEqual(check(), { ok: true });
	});

	it('accepts one good signature among several', () => {
		assert.deepEqual(check({ signature: `v1,bm90IHRoaXMgb25l ${VECTOR.signature}` }), { ok: true });
	});

	it('refuses a changed body', () => {
		assert.deepEqual(check({ body: '{"test": 2432232315}' }), { ok: false, reason: 'no_match' });
	});

	it('refuses another message id', () => {
		assert.deepEqual(check({ id: 'msg_other' }), { ok: false, reason: 'no_match' });
	});

	it('refuses another secret', () => {
		assert.deepEqual(check({ secret: 'whsec_' + Buffer.from('x'.repeat(32)).toString('base64') }), {
			ok: false,
			reason: 'no_match',
		});
	});

	it('refuses a v2 or unversioned signature', () => {
		const mac = VECTOR.signature.slice(3);
		assert.equal(check({ signature: `v2,${mac}` }).ok, false);
		assert.equal(check({ signature: mac }).ok, false);
	});

	it('refuses a timestamp older or newer than 5 minutes', () => {
		assert.deepEqual(check({ nowSeconds: VECTOR.timestamp + 301 }), { ok: false, reason: 'stale' });
		assert.deepEqual(check({ nowSeconds: VECTOR.timestamp - 301 }), { ok: false, reason: 'stale' });
		assert.deepEqual(check({ nowSeconds: VECTOR.timestamp + 300 }), { ok: true });
	});

	it('refuses missing headers and a bad timestamp', () => {
		assert.deepEqual(check({ id: undefined }), { ok: false, reason: 'missing_headers' });
		assert.deepEqual(check({ signature: '' }), { ok: false, reason: 'missing_headers' });
		assert.deepEqual(check({ timestamp: '16142x' }), { ok: false, reason: 'bad_timestamp' });
	});
});
