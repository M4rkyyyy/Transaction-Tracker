// Runs the actual browser client with a small DOM substitute. This verifies
// request/state/dialog behavior; it is not a browser layout or rendering test.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const Core = require('../../public/assets/core.js');
const root = path.resolve(__dirname, '../..');

class TextNode {
  constructor(text) { this.nodeType = 3; this.textContent = String(text); this.parentNode = null; }
}
class Element {
  constructor(tag, document) {
    this.tagName = tag.toUpperCase(); this.ownerDocument = document; this.nodeType = 1;
    this.attributes = {}; this.childNodes = []; this.parentNode = null; this.listeners = {};
    this.style = {}; this.value = ''; this.disabled = false; this.open = false;
    this.classList = {
      contains: name => this.className.split(/\s+/).includes(name),
      add: (...names) => { this.className = [...new Set([...this.className.split(/\s+/).filter(Boolean), ...names])].join(' '); },
      remove: (...names) => { this.className = this.className.split(/\s+/).filter(name => !names.includes(name)).join(' '); },
      toggle: (name, force) => { const show = force === undefined ? !this.classList.contains(name) : force; this.classList[show ? 'add' : 'remove'](name); return show; }
    };
  }
  get id() { return this.attributes.id || ''; }
  get className() { return this.attributes.class || ''; }
  set className(value) { this.attributes.class = String(value); }
  get dataset() { return new Proxy({}, { get: (_, key) => this.getAttribute('data-' + String(key).replace(/[A-Z]/g, letter => '-' + letter.toLowerCase())) ?? undefined, set: (_, key, value) => { this.setAttribute('data-' + String(key).replace(/[A-Z]/g, letter => '-' + letter.toLowerCase()), value); return true; } }); }
  get textContent() { return this.childNodes.map(child => child.textContent).join(''); }
  set textContent(value) { this.childNodes = [new TextNode(value == null ? '' : value)]; this.childNodes[0].parentNode = this; }
  get children() { return this.childNodes.filter(child => child.nodeType === 1); }
  get parentElement() { return this.parentNode; }
  get cells() { return this.children.filter(child => ['TD', 'TH'].includes(child.tagName)); }
  get lastChild() { return this.childNodes[this.childNodes.length - 1] || null; }
  append(...items) { for (const item of items) { const child = typeof item === 'object' ? item : new TextNode(item); child.parentNode = this; this.childNodes.push(child); } }
  replaceChildren(...items) { this.childNodes = []; this.append(...items); }
  setAttribute(key, value) { this.attributes[key] = String(value); if (key === 'value') this.value = String(value); if (key === 'disabled') this.disabled = true; if (key.toLowerCase() === 'tabindex') this.tabIndex = Number(value); }
  getAttribute(key) { return this.attributes[key] ?? null; }
  removeAttribute(key) { delete this.attributes[key]; }
  addEventListener(type, listener) { (this.listeners[type] ||= []).push(listener); }
  querySelectorAll(selector) { return descendants(this).filter(element => matchesSelector(element, selector)); }
  querySelector(selector) { return this.querySelectorAll(selector)[0] || null; }
  closest(selector) { let element = this; while (element) { if (matchesSelector(element, selector)) return element; element = element.parentNode; } return null; }
  focus() { this.ownerDocument.activeElement = this; for (const listener of this.listeners.focus || []) listener({ target: this, currentTarget: this, type: 'focus', preventDefault() {} }); }
  showModal() { this.open = true; const autofocus = this.querySelector('[autofocus]'); if (autofocus) autofocus.focus(); }
  close() { this.open = false; }
  getBoundingClientRect() { return { left: 10, top: 10, right: 200, bottom: 200 }; }
  scrollIntoView() {}
  reset() { for (const input of this.querySelectorAll('input,select,textarea')) input.value = input.attributes.value || ''; }
  async emit(type, values = {}) {
    const event = { target: this, type, defaultPrevented: false, propagationStopped: false, preventDefault() { this.defaultPrevented = true; }, stopPropagation() { this.propagationStopped = true; }, ...values };
    let current = this;
    while (current) {
      event.currentTarget = current;
      await Promise.all((current.listeners[type] || []).map(listener => listener(event)));
      if (event.propagationStopped || !['click', 'dblclick', 'keydown', 'input', 'change', 'submit'].includes(type)) break;
      current = current.parentNode;
    }
    if (type === 'cancel' && !event.defaultPrevented) this.close();
    return event;
  }
  async click() { if (this.disabled) return; return this.emit('click'); }
}
function descendants(element) { return element.children.flatMap(child => [child, ...descendants(child)]); }
function matchesSimple(element, selector) {
  if (selector === '*') return true;
  for (const [, excluded] of selector.matchAll(/:not\(([^)]+)\)/g)) if (matchesSimple(element, excluded)) return false;
  selector = selector.replace(/:not\([^)]+\)/g, '');
  const tag = selector.match(/^[a-z][a-z0-9-]*/i)?.[0];
  if (tag && element.tagName !== tag.toUpperCase()) return false;
  for (const [, id] of selector.matchAll(/#([\w-]+)/g)) if (element.id !== id) return false;
  for (const [, name] of selector.matchAll(/\.([\w-]+)/g)) if (!element.classList.contains(name)) return false;
  for (const [, name, quote, quoted, plain] of selector.matchAll(/\[([\w-]+)(?:=(?:(["'])(.*?)\2|([^\]]+)))?\]/g)) {
    if (!(name in element.attributes)) return false;
    const expected = quoted ?? plain;
    if (expected !== undefined && element.getAttribute(name) !== expected) return false;
  }
  return true;
}
function matchesSelector(element, selector) {
  return selector.split(',').some(alternative => {
    const parts = alternative.trim().split(/\s+/); if (!matchesSimple(element, parts.pop())) return false;
    let ancestor = element.parentNode;
    while (parts.length) { const wanted = parts.pop(); while (ancestor && !matchesSimple(ancestor, wanted)) ancestor = ancestor.parentNode; if (!ancestor) return false; ancestor = ancestor.parentNode; }
    return true;
  });
}
function parseDocument(html) {
  const document = { activeElement: null, createElement: tag => new Element(tag, document), createElementNS: (_, tag) => new Element(tag, document), createTextNode: text => new TextNode(text) };
  const container = new Element('document', document); const stack = [container];
  const voids = new Set(['meta', 'link', 'input', 'br', 'hr', 'img', 'source', 'area', 'base', 'wbr']);
  for (const token of html.matchAll(/<!--[\s\S]*?-->|<![^>]*>|<\/?[^>]+>|[^<]+/g)) {
    const text = token[0]; if (text.startsWith('<!')) continue;
    if (text.startsWith('</')) { stack.pop(); continue; }
    if (text.startsWith('<')) {
      const tag = text.match(/^<([\w-]+)/)?.[1]; if (!tag) continue;
      const element = new Element(tag, document);
      const attrs = text.slice(tag.length + 1, text.length - 1).replace(/\/$/, '');
      for (const [, key, double, single, bare] of attrs.matchAll(/([\w:-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g)) element.setAttribute(key, double ?? single ?? bare ?? '');
      stack[stack.length - 1].append(element);
      if (!voids.has(tag) && !text.endsWith('/>')) stack.push(element);
    } else stack[stack.length - 1].append(text);
  }
  document.querySelector = selector => container.querySelector(selector);
  document.querySelectorAll = selector => container.querySelectorAll(selector);
  document.addEventListener = (...args) => container.addEventListener(...args);
  document.documentElement = document.querySelector('html'); document.body = document.querySelector('body');
  for (const select of document.querySelectorAll('select')) select.value = select.querySelector('option')?.getAttribute('value') || '';
  return document;
}
function deferred() { let resolve; const promise = new Promise(done => { resolve = done; }); return { promise, resolve }; }
const clone = value => JSON.parse(JSON.stringify(value));
function record(id, type, amount, date = '2026-11-10', version = 1) { return { id, type, amount, date, version, description: id === 'payment-id-000001' ? '<Payment & booking>' : 'Operating supplies', remarks: '', createdAt: '2026-11-01T00:00:00.000Z', updatedAt: '2026-11-01T00:00:00.000Z' }; }
const records = () => [record('payment-id-000001', 'downpayment', '100.10'), record('expense-id-000001', 'operation_expenses', '40.20')];
async function harness({ preview = false, persisted, initialTransactions, deleteResponse, reportResponse } = {}) {
  const document = parseDocument(fs.readFileSync(path.join(root, 'public/index.php'), 'utf8'));
  document.documentElement.setAttribute('data-preview', String(preview));
  const calls = [], storage = new Map(persisted ? [['ledgerly-preview-v1', JSON.stringify(persisted)]] : []);
  let ledger = initialTransactions ? clone(initialTransactions) : records();
  const window = { LedgerCore: Core, scrollTo() {}, crypto: { randomUUID: () => 'test-uuid' } };
  const context = {
    window, document, console, Intl, Date, URLSearchParams, crypto: window.crypto,
    FormData: class { constructor(form) { this.values = form.querySelectorAll('input,select,textarea').filter(input => input.getAttribute('name') && !input.disabled).map(input => [input.getAttribute('name'), input.value]); } [Symbol.iterator]() { return this.values[Symbol.iterator](); } },
    setTimeout: (callback, delay = 0) => { if (delay === 0) callback(); return 0; }, clearTimeout() {},
    localStorage: { getItem: key => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, value) },
    fetch: async (url, options) => {
      const request = options.method === 'POST' ? JSON.parse(options.body) : Object.fromEntries(new URL('http://local/' + url).searchParams);
      calls.push(clone(request)); let result;
      if (request.action === 'bootstrap') result = { status: 200, body: { ok: true, data: { csrfToken: 'test-csrf-token', authenticated: true, requiresLogin: false, storageMode: 'local', currency: 'PHP', today: '2026-11-26', transactions: clone(ledger) } } };
      else if (request.action === 'delete') {
        result = deleteResponse ? await deleteResponse(request) : { status: 200, body: { ok: true, data: { deletedId: request.transaction.id } } };
        if (result.body.ok) ledger = ledger.filter(tx => tx.id !== request.transaction.id);
      } else if (request.action === 'report') result = reportResponse ? await reportResponse(request) : { status: 200, body: { ok: true, data: { summary: Core.summarize(ledger), transactions: clone(ledger) } } };
      else if (request.action === 'update') {
        const index = ledger.findIndex(tx => tx.id === request.transaction.id); assert.ok(index >= 0);
        const transaction = { ...ledger[index], ...request.transaction, version: ledger[index].version + 1 };
        ledger[index] = transaction; result = { status: 200, body: { ok: true, data: { transaction } } };
      }
      else throw new Error('Unexpected action: ' + request.action);
      return { ok: result.status >= 200 && result.status < 300, status: result.status, json: async () => clone(result.body) };
    }
  };
  // Expose existing closure bindings only inside this test execution. Production
  // app.js has no test hooks and is evaluated otherwise without modification.
  let source = fs.readFileSync(path.join(root, 'public/assets/app.js'), 'utf8');
  assert.ok(source.includes('bind();bootstrap();'), 'Client entry point changed; update this test hook.');
  source = source.replace('bind();bootstrap();', 'window.__testApp={state,openDelete,deleteTransaction,openReport,computeReport,render,request};bind();window.__bootPromise=bootstrap();');
  vm.runInNewContext(source, context, { filename: 'actual-app.js' }); await window.__bootPromise;
  return { app: window.__testApp, document, calls, storage, $: selector => document.querySelector(selector) };
}
const submit = (h, selector) => h.$(selector).emit('submit');
const tick = () => new Promise(resolve => setImmediate(resolve));

module.exports = { harness, submit, tick, deferred, records, record, clone };
