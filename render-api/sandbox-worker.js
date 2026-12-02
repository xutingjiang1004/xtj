'use strict';
const { parentPort, workerData } = require('node:worker_threads');
const sandbox = require('./sandbox');

try {
  const result = sandbox.runInSandbox(workerData.code, workerData.input, workerData.opts);
  parentPort.postMessage({ ok: true, result: result });
} catch (err) {
  parentPort.postMessage({
    ok: false,
    message: (err && err.message) || '沙箱执行失败',
    code: err && err.code ? String(err.code) : '',
    sandboxUnavailable: !!(err && err.sandboxUnavailable)
  });
}
