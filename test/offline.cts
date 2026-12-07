// Loaded before the tests (node --require). No test may reach the network:
// a connection to a host that is not this machine fails loudly.
import net from 'node:net';

const connect = net.Socket.prototype.connect;
(net.Socket.prototype as { connect: unknown }).connect = function guardedConnect(this: net.Socket, ...args: unknown[]) {
	const first = args[0] as { host?: string; path?: string } | string | number | undefined;
	const isIpc = typeof first === 'string' || (typeof first === 'object' && first?.path !== undefined);
	const host = (typeof first === 'object' ? first?.host : (args[1] as string | undefined)) ?? 'localhost';
	if (!isIpc && !/^(localhost|127\.0\.0\.1|::1)$/.test(host)) {
		throw new Error(`Tests must not use the network (tried to connect to ${host}).`);
	}
	return (connect as (...a: unknown[]) => net.Socket).apply(this, args);
};
