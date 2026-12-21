'use strict';
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), vm = require('node:vm');
const source = fs.readFileSync('js/core-utils.js', 'utf8');

function fixture({ supported = true, reduced = false, preference = null, blockedStorage = false, userAgent = '', withDom = false } = {}) {
  let now = 0, fails = false, accepted = true;
  const calls = [], storage = new Map(preference ? [['xtj_haptics', preference]] : []);
  const window = new EventTarget(), document = new EventTarget();
  document.hidden = false;
  const rootAttrs = new Map();
  document.documentElement = {
    nodeType: 1,
    getAttribute: k => rootAttrs.has(k) ? rootAttrs.get(k) : null,
    setAttribute: (k, v) => rootAttrs.set(k, String(v)),
    removeAttribute: k => rootAttrs.delete(k)
  };
  window.matchMedia = () => ({ matches: reduced });
  const navigator = { userActivation: { hasBeenActive: false }, userAgent };
  if (supported) navigator.vibrate = value => {
    if (fails) throw new Error('Browser denied vibration');
    calls.push(Array.isArray(value) ? Array.from(value) : value);
    return accepted;
  };
  let iosClicks = 0;
  if (withDom) {
    const byId = new Map();
    const makeEl = tag => {
      const attrs = new Map();
      const cls = new Set();
      const el = new EventTarget();
      el.nodeType = 1;
      el.tagName = String(tag).toUpperCase();
      el.style = {};
      el.children = [];
      el.childNodes = [];
      el.isConnected = false;
      el.classList = { add: c => cls.add(c), remove: c => cls.delete(c), contains: c => cls.has(c) };
      el.setAttribute = (k, v) => { attrs.set(k, String(v)); if (k === 'id') { el.id = String(v); byId.set(el.id, el); } };
      el.getAttribute = k => attrs.has(k) ? attrs.get(k) : null;
      el.hasAttribute = k => attrs.has(k);
      el.removeAttribute = k => attrs.delete(k);
      el.appendChild = child => { child.parentNode = el; child.isConnected = el.isConnected; el.children.push(child); el.childNodes.push(child); if (child.id) byId.set(child.id, child); return child; };
      el.removeChild = child => { const i = el.children.indexOf(child); if (i >= 0) el.children.splice(i, 1); const j = el.childNodes.indexOf(child); if (j >= 0) el.childNodes.splice(j, 1); child.parentNode = null; child.isConnected = false; return child; };
      el.closest = sel => el._closestMatch && el._closestMatch(sel) ? el : null;
      el.querySelectorAll = () => [];
      el.click = () => { if (el.id === 'xtj-ios-haptic-label') iosClicks++; };
      Object.defineProperty(el, 'className', { get: () => Array.from(cls).join(' '), set: v => { cls.clear(); String(v).split(/\s+/).filter(Boolean).forEach(c => cls.add(c)); } });
      return el;
    };
    document.body = makeEl('body');
    document.body.isConnected = true;
    document.readyState = 'complete';
    document.createElement = makeEl;
    document.getElementById = id => byId.get(id) || null;
    document.querySelectorAll = () => [];
  }
  const context = vm.createContext({ window, document, navigator, Event,
    performance: { now: () => now },
    localStorage: {
      getItem(key) { if (blockedStorage) throw new Error('Storage unavailable'); return storage.get(key) || null; },
      setItem(key, value) { if (blockedStorage) throw new Error('Storage unavailable'); storage.set(key, value); }
    }
  });
  vm.runInContext(source, context);
  return { window, document, navigator, calls, storage, api: window.XTJHaptics,
    getIosClicks: () => iosClicks,
    tick(ms = 100) { now += ms; }, activate() { navigator.userActivation.hasBeenActive = true; },
    fail(value) { fails = value; }, accept(value) { accepted = value; }
  };
}

test('optional vibration requires browser support and a real user activation', () => {
  const unsupported = fixture({ supported: false });
  assert.equal(unsupported.api.supported(), false);
  unsupported.activate(); unsupported.api.setEnabled(true);
  assert.equal(unsupported.api.enabled(), false);
  assert.equal(unsupported.api.play('success'), false);
  const f = fixture();
  assert.equal(f.api.play('selection'), false);
  f.activate(); assert.equal(f.api.play('selection'), true);
  assert.deepEqual(f.calls, [6]);
});

test('rapid feedback is bounded, never queued and ignores unrecognized patterns', () => {
  const f = fixture(); f.activate();
  assert.equal(f.api.play('impact'), true);
  for (let i = 0; i < 50; i++) assert.equal(f.api.play('selection'), false);
  assert.deepEqual(f.calls, [10]);
  f.tick(); assert.equal(f.api.play('success'), true);
  assert.deepEqual(f.calls, [10, [12, 35, 16]]);
  f.tick(); assert.equal(f.api.play('arbitrary-long-pattern'), false);
  assert.equal(f.calls.length, 2);
  f.tick(); assert.equal(f.api.play('selection', { milestone: true }), true);
  f.tick(); assert.equal(f.api.play('success', { milestone: true }), true);
  assert.deepEqual(f.calls.slice(-2), [14, [16, 42, 22]]);
});

test('settings persist locally, respect reduced motion by default and can explicitly opt in', () => {
  const f = fixture({ reduced: true }); f.activate();
  assert.equal(f.api.enabled(), false); assert.equal(f.api.play('selection'), false);
  f.api.setEnabled(true); assert.equal(f.api.play('impact'), true);
  assert.equal(f.storage.get('xtj_haptics'), 'on');
  f.api.setEnabled(false); assert.equal(f.api.play('success'), false);
  assert.equal(f.storage.get('xtj_haptics'), 'off');
  assert.deepEqual(f.calls, [10, 0]);
  const reload = fixture({ preference: 'off' }); reload.activate();
  assert.equal(reload.api.play('success'), false);
  const blocked = fixture({ blockedStorage: true }); blocked.activate();
  blocked.api.setEnabled(false); blocked.tick();
  assert.equal(blocked.api.play('selection'), false);
});

test('hidden pages and page restoration never replay a completed operation', () => {
  const f = fixture(); f.activate(); f.api.play('success');
  f.document.hidden = true; f.document.dispatchEvent(new Event('visibilitychange'));
  assert.deepEqual(f.calls, [[12, 35, 16], 0]);
  f.tick(); assert.equal(f.api.play('success'), false);
  f.window.dispatchEvent(new Event('pagehide')); f.document.hidden = false;
  assert.equal(f.api.play('impact'), false);
  f.window.dispatchEvent(new Event('pageshow'));
  assert.deepEqual(f.calls, [[12, 35, 16], 0]);
  assert.equal(f.api.play('selection'), true);
});

test('system rejection, exceptions and cross-tab opt-out cannot break a button handler', () => {
  const f = fixture(); f.activate(); f.accept(false);
  assert.equal(f.api.play('success'), false);
  f.fail(true); assert.doesNotThrow(() => f.api.play('impact'));
  f.fail(false); f.accept(true); f.tick(); f.api.play('impact');
  const event = new Event('storage'); Object.assign(event, { key: 'xtj_haptics', newValue: 'off' });
  f.window.dispatchEvent(event); f.tick();
  assert.equal(f.api.play('success'), false);
  assert.deepEqual(f.calls, [[12, 35, 16], 10, 0]);
});

test('iPhone Safari iOS 18+/26.5+ enters ios-switch mode while older iOS and desktop Safari stay unsupported', () => {
  const ios18 = fixture({ supported: false, withDom: true, userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1' });
  assert.equal(ios18.api.mode(), 'ios-switch');
  assert.equal(ios18.api.supported(), true);
  assert.equal(ios18.api.enabled(), true);
  assert.equal(ios18.document.documentElement.getAttribute('data-xtj-haptics'), 'ios-switch');

  const ios265 = fixture({ supported: false, withDom: true, userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_5 like Mac OS X) AppleWebKit/605.1.15 Version/26.5 Mobile/15E148 Safari/604.1' });
  assert.equal(ios265.api.mode(), 'ios-switch');
  assert.equal(ios265.api.supported(), true);

  const ios16 = fixture({ supported: false, withDom: true, userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 16_7 like Mac OS X) AppleWebKit/605.1.15 Version/16.6 Mobile/15E148 Safari/604.1' });
  assert.equal(ios16.api.mode(), 'none');
  assert.equal(ios16.api.supported(), false);

  const macSafari = fixture({ supported: false, withDom: true, userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/18.0 Safari/605.1.15' });
  assert.equal(macSafari.api.mode(), 'none');
  assert.equal(macSafari.api.supported(), false);
});

test('ios-switch mode deduplicates direct-tap haptics, throttles fallback plays, and never attaches to Dock or labels', () => {
  const f = fixture({ supported: false, withDom: true, userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_5 like Mac OS X) AppleWebKit/605.1.15 Version/26.5 Mobile/15E148 Safari/604.1' });
  f.activate();

  // Programmatic fallback works once per 80ms window when not preceded by a direct overlay tap.
  assert.equal(f.api.play('success'), true);
  assert.equal(f.getIosClicks(), 1);
  assert.equal(f.api.play('impact'), false);
  assert.equal(f.getIosClicks(), 1);

  // A trusted click on an overlay suppresses redundant programmatic play() in the same tap turn.
  f.tick(100);
  const fakeOverlay = f.document.createElement('label');
  fakeOverlay.className = 'xtj-haptic-overlay';
  const tapEv = new Event('click');
  Object.defineProperty(tapEv, 'isTrusted', { value: true });
  Object.defineProperty(tapEv, 'target', { value: fakeOverlay });
  f.document.dispatchEvent(tapEv);
  assert.equal(f.api.play('impact'), false);
  assert.equal(f.getIosClicks(), 1);

  // Never attach to Dock elements or nested labels.
  const dockBtn = f.document.createElement('button');
  dockBtn._closestMatch = sel => sel.includes('#dockBar');
  assert.equal(f.api.attach(dockBtn), false);
  const labelEl = f.document.createElement('label');
  assert.equal(f.api.attach(labelEl), false);
  const okBtn = f.document.createElement('button');
  assert.equal(f.api.attach(okBtn), true);
  assert.equal(okBtn.children.length, 1);
  assert.equal(okBtn.children[0].className, 'xtj-haptic-overlay');
});

test('dock tabs opt into an overlay only with explicit allowDockTab; dock chrome and non-tab nodes stay excluded', () => {
  const f = fixture({ supported: false, withDom: true, userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_5 like Mac OS X) AppleWebKit/605.1.15 Version/26.5 Mobile/15E148 Safari/604.1' });
  f.activate();

  const dockTab = f.document.createElement('button');
  dockTab.classList.add('dock-tab');
  dockTab._closestMatch = sel => sel.includes('#dockBar');
  // Default attach (no opt-in) must still refuse Dock elements.
  assert.equal(f.api.attach(dockTab), false);
  // Explicit opt-in on a real .dock-tab button is allowed.
  assert.equal(f.api.attach(dockTab, { allowDockTab: true }), true);
  assert.equal(dockTab.children.length, 1);
  assert.equal(dockTab.children[0].className, 'xtj-haptic-overlay');

  // Dock chrome is never allowed even when the caller mistakenly opts in.
  const indicator = f.document.createElement('span');
  indicator.classList.add('dock-liquid-lens');
  indicator._closestMatch = sel => sel.includes('#dockBar');
  assert.equal(f.api.attach(indicator, { allowDockTab: true }), false);

  // A non-dock button still attaches normally without opt-in.
  const plain = f.document.createElement('button');
  assert.equal(f.api.attach(plain), true);
});

test('iOS Safari play() never clicks hidden switch label while a text input or textarea is focused', () => {
  const f = fixture({ supported: false, withDom: true, userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 Version/18.5 Mobile/15E148 Safari/604.1' });
  f.activate();

  const textarea = f.document.createElement('textarea');
  f.document.activeElement = textarea;
  assert.equal(f.api.play('success'), false);
  assert.equal(f.api.play('selection'), false);
  assert.equal(f.getIosClicks(), 0, 'must not trigger hidden label click while typing in textarea');

  const textInput = f.document.createElement('input');
  textInput.type = 'text';
  f.document.activeElement = textInput;
  f.tick();
  assert.equal(f.api.play('success'), false);
  assert.equal(f.getIosClicks(), 0, 'must not trigger hidden label click while typing in text input');

  // Once focus leaves text fields, programmatic play() works normally again.
  f.document.activeElement = f.document.body;
  f.tick();
  assert.equal(f.api.play('success'), true);
  assert.equal(f.getIosClicks(), 1);
});


