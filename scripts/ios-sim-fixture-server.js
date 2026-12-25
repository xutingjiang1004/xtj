'use strict';
// Local deterministic page served to the iOS Simulator during CI UI tests.
const http = require('node:http');

const port = Number(process.env.PORT || 4173);
const html = `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>XTJ iOS UI Fixture</title>
<style>
  html, body { margin: 0; min-height: 100%; font-family: -apple-system, BlinkMacSystemFont, sans-serif; background: #eef7f3; color: #17313a; }
  body { padding: 24px 16px 120px; }
  .dock-panel { display: none; padding: 20px; background: #fff; border-radius: 18px; margin-top: 16px; }
  .dock-panel.active { display: block; }
  .dock-tab { padding: 8px; margin: 4px; }
  .dock-tab.active { font-weight: bold; }
  button { font-size: 16px; padding: 10px 14px; margin: 8px 6px 8px 0; border-radius: 12px; border: 1px solid #bcd; background: #fff; color: #17313a; }
  #composerInput { display: block; font-size: 16px; padding: 12px; width: 92%; margin-top: 12px; border-radius: 12px; border: 1px solid #bcd; }
  .modal-overlay { display: none; position: fixed; inset: 0; background: rgba(10, 25, 18, 0.35); z-index: 999; align-items: center; justify-content: center; }
  .modal-overlay .modal-box { background: #fbfdfc; border-radius: 20px; padding: 28px; transition: opacity 350ms ease; }
  [data-theme="dark"] body { background: #0b1311; color: #e6f1ed; }
  [data-theme="dark"] .dock-panel { background: #16231f; }
</style>
</head>
<body>
<div id="dockBar" style="display:none">
  <button class="dock-tab active" data-tab="posts"></button>
  <button class="dock-tab" data-tab="chat"></button>
  <button class="dock-tab" data-tab="ai-chat"></button>
  <button class="dock-tab" data-tab="ai" aria-label="照片墙"></button>
  <button class="dock-tab" data-tab="profile"></button>
</div>
<h1>xtj 原生壳测试页</h1>
<div id="panelPosts" class="dock-panel active">面板-posts</div>
<div id="panelChat" class="dock-panel">面板-chat</div>
<div id="panelAiChat" class="dock-panel">面板-ai-chat</div>
<div id="panelAi" class="dock-panel">面板-ai</div>
<div id="panelProfile" class="dock-panel">面板-profile</div>
<div>
  <button id="openModalBtn" type="button">打开测试弹窗</button>
  <button id="darkBtn" type="button">切换深色</button>
  <button id="pickBtn" type="button">选择附件</button>
</div>
<input type="text" id="composerInput" placeholder="输入测试文字" aria-label="输入测试文字" enterkeyhint="return">
<div id="deliveredNames"></div>
<div id="testModal" class="modal-overlay" aria-hidden="true">
  <div class="modal-box">
    <p>测试弹窗</p>
    <button id="closeModalBtn" type="button">关闭弹窗</button>
  </div>
</div>
<script>
  (function () {
    var tabs = { posts: 'panelPosts', chat: 'panelChat', 'ai-chat': 'panelAiChat', ai: 'panelAi', profile: 'panelProfile' };
    window.switchDockTab = function (tab) {
      if (!Object.prototype.hasOwnProperty.call(tabs, tab)) return;
      document.querySelectorAll('.dock-tab').forEach(function (b) { b.classList.toggle('active', b.getAttribute('data-tab') === tab); });
      Object.keys(tabs).forEach(function (key) { document.getElementById(tabs[key]).classList.toggle('active', key === tab); });
      return tab;
    };
    document.getElementById('openModalBtn').addEventListener('click', function () {
      var m = document.getElementById('testModal');
      m.classList.add('active');
      m.style.display = 'flex';
      m.setAttribute('aria-hidden', 'false');
    });
    document.getElementById('closeModalBtn').addEventListener('click', function () {
      var m = document.getElementById('testModal');
      m.classList.remove('active');
      m.setAttribute('aria-hidden', 'true');
      setTimeout(function () { if (!m.classList.contains('active')) m.style.display = 'none'; }, 380);
    });
    document.getElementById('darkBtn').addEventListener('click', function () {
      document.documentElement.setAttribute('data-theme', 'dark');
    });
    document.getElementById('pickBtn').addEventListener('click', function () {
      document.getElementById('fileInp').click();
    });
    var fileInput = document.createElement('input');
    fileInput.type = 'file';
    fileInput.id = 'fileInp';
    fileInput.multiple = true;
    fileInput.accept = 'image/*,video/*,.pdf,.zip';
    fileInput.style.display = 'none';
    fileInput.addEventListener('change', function () {
      document.getElementById('deliveredNames').textContent = Array.from(fileInput.files).map(function (f) { return f.name; }).join(',');
    });
    document.body.appendChild(fileInput);
    document.getElementById('composerInput').addEventListener('keydown', function (event) {
      if (event.key === 'Enter' || event.keyCode === 13) { this.blur(); event.preventDefault(); }
    });
  })();
</script>
</body>
</html>`;

http.createServer((req, res) => {
  if (req.url === '/health') {
    res.writeHead(200, { 'content-type': 'text/plain' });
    res.end('ok');
    return;
  }
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
  res.end(html);
}).listen(port, '127.0.0.1', () => {
  console.log('iOS simulator fixture listening on 127.0.0.1:' + port);
});
