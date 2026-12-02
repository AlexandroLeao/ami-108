// Pin the existing NestJS listener to loopback in the disposable lab process.
const { Server } = require('node:net');
const original = Server.prototype.listen;
Server.prototype.listen = function listen(port, host, ...rest) {
  if (port !== 3001 || host !== '0.0.0.0') throw new Error('Unexpected performance API listener');
  return original.call(this, port, '127.0.0.1', ...rest);
};
