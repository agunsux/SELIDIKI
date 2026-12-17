'use strict';

const net = require('node:net');
const marker = Symbol.for('selidiki.test.blockExternalNetwork');
const loopback = (host) => ['127.0.0.1', '::1', 'localhost', '[::1]'].includes(host);

// Preserve Supertest's ephemeral local servers while preventing any cross-host I/O.
if (!net.Socket.prototype[marker]) {
  const connect = net.Socket.prototype.connect;
  net.Socket.prototype.connect = function (...args) {
    const [first, second] = Array.isArray(args[0]) ? args[0] : args;
    const host = typeof first === 'object' ? first.host : typeof second === 'string' ? second : undefined;
    if ((host && !loopback(host)) || first?.lookup) throw new Error('External test network is disabled');
    return connect.apply(this, args);
  };
  net.Socket.prototype[marker] = true;
}
const fetch = globalThis.fetch;
globalThis.fetch = async (input, ...args) => {
  const url = new URL(input?.url ?? input);
  if (!loopback(url.hostname)) throw new Error('External test fetch must be mocked');
  return fetch(input, ...args);
};