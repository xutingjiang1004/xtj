'use strict';

// Debug-only local mock for the iOS App. Does not change production or the website.
const http = require('http');
const fs = require('fs');
const path = require('path');
const { SECURITY_HEADERS_LOCAL } = require('../render-api/security-headers');

const ROOT = path.resolve(__dirname, '..');
const PORT = Number(process.env.PORT || 4173);
const MOCK_TOKEN = 'ios-mock-token';
const PHOTO_ID = '11111111-1111-4111-8111-111111111111';

const mime = {
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon'
};

const SENSITIVE_SEGMENTS = ['.git', '.env', 'node_modules', 'render-api', 'tests', 'scripts', 'mcp-servers', 'supabase', 'backups', 'output', 'audit-reports', 'downloads', 'miniprogram', 'ios', '.commandcode', '.workbuddy', 'docs'];

const posts = [
  {
    id: 'ios-mock-post-1',
    user_name: 'Alice',
    content: '本地测试帖：用来检查 App 里的三个点菜单。',
    created_at: '2026-12-26T00:00:00.000Z',
    visibility: 'public',
    views: 1
  }
];

const photos = [
  {
    id: PHOTO_ID,
    user_name: 'Alice',
    media_url: '/api/photo/' + PHOTO_ID + '/media',
    created_at: '2026-12-26T00:00:00.000Z',
    visibility: 'public',
    views: 1,
    content: JSON.stringify({
      type: 'photo',
      caption: '本地测试图',
      mimeType: 'image/png',
      width: 320,
      height: 320,
      thumb: '/api/photo/' + PHOTO_ID + '/media?preview=1'
    })
  }
];

const STATE_FILE = path.join(require('os').tmpdir(), 'xtj-ios-mock-user.txt');
let loggedInName = '';
try { loggedInName = fs.readFileSync(STATE_FILE, 'utf8').trim(); } catch (_) { loggedInName = ''; }

const dmMessages = [];
let dmSeq = 1;
const dmUploads = new Map();
let dmUploadSeq = 1;

function dmPreview(content) {
  try {
    const parsed = JSON.parse(content || '{}');
    if (parsed && typeof parsed.text === 'string' && parsed.text) return parsed.text;
    if (parsed && parsed.media && parsed.media.kind === 'image') return '图片';
  } catch (_) {}
  return String(content || '');
}

function mockConversations(user) {
  const latest = new Map();
  dmMessages.forEach((row) => {
    const peer = row.user_name === user ? row.media_url : (row.media_url === user ? row.user_name : '');
    if (!peer) return;
    latest.set(peer, {
      peer_name: peer,
      last_message: dmPreview(row.content),
      last_message_at: row.created_at,
      last_message_type: 'text',
      unread_count: 0,
      deleted: false
    });
  });
  return Array.from(latest.values());
}

function ensureSeedChat(user) {
  if (!user) return;
  const hasPeer = dmMessages.some((row) =>
    (row.user_name === user && row.media_url === 'xxz') ||
    (row.user_name === 'xxz' && row.media_url === user)
  );
  if (!hasPeer) {
    dmMessages.push(dmRow('xxz', user, JSON.stringify({ type: 'dm', text: 'share me', read_at: null })));
  }
}

function dmRow(sender, target, content) {
  const id = 'ios-mock-dm-' + dmSeq;
  dmSeq += 1;
  return {
    id,
    user_name: sender,
    media_url: target,
    content: content || JSON.stringify({ type: 'dm', text: '', read_at: null }),
    created_at: new Date().toISOString(),
    media_type: 'dm'
  };
}

// 1x1 mint PNG, enough for album-save and photo-wall preview checks.
const MOCK_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64'
);

function send(res, status, body, headers) {
  const payload = Buffer.isBuffer(body) ? body : (typeof body === 'string' ? body : JSON.stringify(body));
  const contentType = Buffer.isBuffer(body)
    ? 'image/png'
    : (typeof body === 'string' ? 'text/plain; charset=utf-8' : 'application/json; charset=utf-8');
  res.writeHead(status, Object.assign({
    'Content-Type': contentType,
    'Cache-Control': 'no-cache'
  }, SECURITY_HEADERS_LOCAL, headers || {}));
  res.end(payload);
}

function readBodyBuffer(req) {
  return new Promise((resolve) => {
    const chunks = [];
    req.on('data', (chunk) => chunks.push(chunk));
    req.on('end', () => resolve(Buffer.concat(chunks)));
  });
}

function readBody(req) {
  return readBodyBuffer(req).then((buf) => buf.toString('utf8'));
}

function cookieUser(req) {
  const raw = String(req.headers.cookie || '');
  if (!/(?:^|;\s*)xtj_ios_mock=1(?:;|$)/.test(raw)) return '';
  return loggedInName;
}

function hasSensitiveSegment(urlPath) {
  const normalizedPath = String(urlPath || '').replace(/\\/g, '/').toLowerCase();
  return normalizedPath.split('/').some((seg) => SENSITIVE_SEGMENTS.indexOf(seg) >= 0);
}

function serveFile(req, res, pathname) {
  if (hasSensitiveSegment(pathname)) {
    send(res, 403, 'Forbidden');
    return;
  }
  const relative = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
  const file = path.resolve(ROOT, relative);
  if (file !== ROOT && file.indexOf(ROOT + path.sep) !== 0) {
    send(res, 403, 'Forbidden');
    return;
  }
  fs.stat(file, (err, stat) => {
    if (err || !stat.isFile()) {
      send(res, 404, 'Not found');
      return;
    }
    res.writeHead(200, Object.assign({
      'Content-Type': mime[path.extname(file).toLowerCase()] || 'application/octet-stream',
      'Cache-Control': 'no-cache'
    }, SECURITY_HEADERS_LOCAL));
    fs.createReadStream(file).pipe(res);
  });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://127.0.0.1');
  const pathname = decodeURIComponent(url.pathname);

  if (pathname === '/health') {
    send(res, 200, { ok: true, mock: true });
    return;
  }

  if (pathname === '/api/photo/' + PHOTO_ID + '/media') {
    send(res, 200, MOCK_PNG, { 'Content-Type': 'image/png' });
    return;
  }

  if (pathname.indexOf('/api/dm/media/') === 0) {
    const id = pathname.slice('/api/dm/media/'.length);
    const stored = dmUploads.get(id);
    if (!stored) {
      send(res, 404, { ok: false, error: '图片不存在' });
      return;
    }
    send(res, 200, stored.data, { 'Content-Type': stored.type || 'application/octet-stream' });
    return;
  }

  if (pathname.indexOf('/api/') === 0 || pathname.indexOf('/admin/') === 0) {
    console.log('[ios-app-mock]', req.method, pathname, 'cookie=', req.headers.cookie || '');
    if (pathname === '/api/config/public') {
      send(res, 200, {
        supabase_url: 'https://ithowxqignlhkwaykglt.supabase.co',
        supabase_anon_key: 'sb_publishable_ios_mock_only_never_production'
      });
      return;
    }
    if (pathname === '/api/feed') {
      const user = cookieUser(req);
      send(res, 200, {
        ok: true,
        posts,
        comments: [],
        likes: [],
        next_offset: posts.length,
        endReached: true,
        total_post_count: posts.length,
        viewer_id: user,
        guest_limited: !user
      });
      return;
    }
    if (pathname === '/api/photo/share' && req.method === 'POST') {
      const user = cookieUser(req);
      if (!user) {
        send(res, 401, { ok: false, error: '请先登录' });
        return;
      }
      await readBody(req);
      send(res, 200, { ok: true, share_path: '/share/photos/iosmockshare' });
      return;
    }
    if (pathname === '/api/photos/public') {
      const user = cookieUser(req);
      if (!user) {
        send(res, 401, { ok: false, error: '请先登录' });
        return;
      }
      send(res, 200, { ok: true, data: photos, sort: 'date_desc', has_more: false, next_cursor: null });
      return;
    }
    if (pathname === '/api/user/login' && req.method === 'POST') {
      const body = JSON.parse((await readBody(req)) || '{}');
      const name = String(body.user_name || '').trim();
      if (!name || !body.password) {
        send(res, 400, { error: '缺少用户名或密码' });
        return;
      }
      loggedInName = name;
      try { fs.writeFileSync(STATE_FILE, name); } catch (_) {}
      send(res, 200, { token: MOCK_TOKEN, user_name: name }, {
        'Set-Cookie': 'xtj_ios_mock=1; Path=/; HttpOnly; SameSite=Lax; Max-Age=7776000'
      });
      return;
    }
    if (pathname === '/api/user/refresh') {
      const user = cookieUser(req);
      if (!user) {
        send(res, 401, { error: '未登录' });
        return;
      }
      send(res, 200, { token: MOCK_TOKEN, user_name: user });
      return;
    }
    if (pathname === '/api/user/profile') {
      const user = cookieUser(req);
      send(res, 200, { ok: true, user_name: user, profile: { user_name: user } });
      return;
    }
    if (pathname === '/api/user/restrictions') {
      send(res, 200, { ok: true, is_banned: false, is_blacklisted: false, is_muted: false });
      return;
    }
    if (pathname === '/api/dm/list') {
      const user = cookieUser(req);
      if (!user) {
        send(res, 401, { error: '未登录' });
        return;
      }
      ensureSeedChat(user);
      send(res, 200, { ok: true, data: dmMessages.slice(), conversations: mockConversations(user) });
      return;
    }
    if (pathname === '/api/dm/messages') {
      const user = cookieUser(req);
      const target = String(url.searchParams.get('target') || '').trim();
      if (!user) {
        send(res, 401, { error: '未登录' });
        return;
      }
      ensureSeedChat(user);
      const rows = dmMessages.filter((row) =>
        (row.user_name === user && row.media_url === target) ||
        (row.user_name === target && row.media_url === user)
      );
      send(res, 200, { ok: true, data: rows, has_more: false, next_cursor: null });
      return;
    }
    if (pathname === '/api/dm/upload' && req.method === 'POST') {
      const user = cookieUser(req);
      if (!user) {
        send(res, 401, { error: '未登录' });
        return;
      }
      const data = await readBodyBuffer(req);
      if (!data.length) {
        send(res, 400, { ok: false, error: '缺少文件数据' });
        return;
      }
      const id = 'ios-mock-dm-upload-' + dmUploadSeq;
      dmUploadSeq += 1;
      const mimeType = String(url.searchParams.get('mime_type') || 'application/octet-stream');
      const kind = String(url.searchParams.get('kind') || 'image');
      dmUploads.set(id, { data, type: mimeType, kind });
      send(res, 200, {
        ok: true,
        storage_path: id,
        public_url: '/api/dm/media/' + id,
        kind,
        mime_type: mimeType,
        size_bytes: data.length
      });
      return;
    }
    if (pathname === '/api/dm/send' && req.method === 'POST') {
      const user = cookieUser(req);
      if (!user) {
        send(res, 401, { error: '未登录' });
        return;
      }
      const body = JSON.parse((await readBody(req)) || '{}');
      const target = String(body.target_user || '').trim();
      if (!target) {
        send(res, 400, { error: '接收用户无效' });
        return;
      }
      let content = String(body.content || '');
      const storagePath = String(body.storage_path || '').trim();
      if (storagePath) {
        const stored = dmUploads.get(storagePath);
        if (!stored) {
          send(res, 400, { ok: false, error: '附件还没上传完成' });
          return;
        }
        let payload = {};
        try { payload = JSON.parse(content || '{}') || {}; } catch (_) { payload = { type: 'dm', text: content }; }
        payload.type = payload.type || 'dm';
        payload.media = {
          kind: String(body.kind || stored.kind || 'image'),
          url: '/api/dm/media/' + storagePath,
          mimeType: String(body.mime_type || stored.type || '')
        };
        if (body.media_width) payload.media.w = Number(body.media_width) || 0;
        if (body.media_height) payload.media.h = Number(body.media_height) || 0;
        content = JSON.stringify(payload);
      }
      const message = dmRow(user, target, content);
      dmMessages.push(message);
      send(res, 200, { ok: true, message });
      return;
    }
    if (pathname === '/api/agent/chat/new' && req.method === 'POST') {
      send(res, 200, { ok: true, conversation_id: 'ios-mock-conversation' });
      return;
    }
    if ((pathname === '/api/agent/chat/stream' || pathname === '/api/agent/custom-chat/stream') && req.method === 'POST') {
      await readBody(req);
      res.writeHead(200, Object.assign({
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache',
        Connection: 'keep-alive'
      }, SECURITY_HEADERS_LOCAL));
      const chunks = ['本地测试回复：', '小猫还在打字，', '你可以继续输入。'];
      let index = 0;
      const timer = setInterval(() => {
        if (index < chunks.length) {
          res.write('data: ' + JSON.stringify({ type: 'content', text: chunks[index] }) + '\n\n');
          index += 1;
          return;
        }
        clearInterval(timer);
        res.write('data: ' + JSON.stringify({ type: 'done', content: chunks.join('') }) + '\n\n');
        res.end();
      }, 700);
      req.on('close', () => clearInterval(timer));
      return;
    }
    send(res, 200, { ok: true, mock: true, items: [], posts: [], comments: [], likes: [], data: [] });
    return;
  }

  if (pathname === '/photos' || pathname === '/chat' || pathname === '/profile' || pathname === '/ai' || pathname === '/posts') {
    serveFile(req, res, '/');
    return;
  }

  serveFile(req, res, pathname);
});

server.listen(PORT, '127.0.0.1', () => {
  console.log('[ios-app-mock] http://127.0.0.1:' + PORT);
});
