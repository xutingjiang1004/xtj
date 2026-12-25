'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { spawn } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..');

test('native shell assets are the ones the page loads, and ios sources stay private', { timeout: 30000 }, async () => {
  const port = 19000 + Math.floor(Math.random() * 1000);
  const child = spawn(process.execPath, ['scripts/serve-static.js'], {
    cwd: ROOT,
    env: { ...process.env, PORT: String(port) },
    stdio: ['ignore', 'pipe', 'pipe']
  });
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('server timeout')), 15000);
    const poll = setInterval(() => {
      fetch('http://127.0.0.1:' + port + '/').then((res) => {
        if (!res.ok) return;
        clearTimeout(timer);
        clearInterval(poll);
        resolve();
      }).catch(() => {});
    }, 100);
    child.on('exit', (code) => {
      clearTimeout(timer);
      clearInterval(poll);
      reject(new Error('server exited ' + code));
    });
  });
  try {
    const page = await get(port, '/');
    assert.equal(page.status, 200);
    assert.match(page.body, /js\/ios-app\.min\.js/);
    assert.match(page.body, /css\/ios-app\.min\.css/);
    const blocked = await get(port, '/ios/XTJ/NativeTabBar.swift');
    assert.equal(blocked.status, 403);
    const script = await get(port, '/js/ios-app.min.js');
    assert.equal(script.status, 200);
    assert.match(script.body, /xtjNativeSelectTab/);
  } finally {
    child.kill('SIGTERM');
  }
});

function get(port, pathname) {
  return new Promise((resolve, reject) => {
    http.get({ host: '127.0.0.1', port, path: pathname }, (res) => {
      let body = '';
      res.on('data', (chunk) => { body += chunk; });
      res.on('end', () => resolve({ status: res.statusCode, body }));
    }).on('error', reject);
  });
}

test('package test script runs the native bridge behavior test', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  assert.match(String(pkg.scripts.test || ''), /ios-app-bridge/);
});
