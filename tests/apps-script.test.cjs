/* Google service mocks verify bridge behavior; no Google account is contacted. */
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');
const source = fs.readFileSync(path.join(__dirname, '../apps-script/Code.gs'), 'utf8');
const KEY = '0123456789abcdef0123456789abcdef';
const HEADERS = ['id', 'date', 'type', 'description', 'amount', 'remarks', 'createdAt', 'updatedAt', 'version'];

function bridge(options = {}) {
  const events = [];
  const sheets = new Map();
  let nextId = 1;
  let richWrites = 0;
  const properties = {
    SPREADSHEET_ID: 'test-sheet-id', API_KEY: KEY,
    ...(options.properties || {})
  };
  class Sheet {
    constructor() { this.rows = []; }
    getLastRow() {
      let last = this.rows.length;
      while (last && this.rows[last - 1].every(value => value === '' || value == null)) last--;
      return last;
    }
    getLastColumn() {
      return this.rows.reduce((max, row) => {
        let size = row.length;
        while (size && (row[size - 1] === '' || row[size - 1] == null)) size--;
        return Math.max(max, size);
      }, 0);
    }
    getRange(row, col, height = 1, width = 1) { return new Range(this, row, col, height, width); }
    deleteRow(row) {
      assert.equal(locked, true, 'Sheet deletion must be locked');
      assert.ok(row > 1 && row <= this.rows.length, 'Deletion must preserve the header');
      this.rows.splice(row - 1, 1);
      return this;
    }
    setFrozenRows() { return this; }
    autoResizeColumns() { return this; }
  }
  class Range {
    constructor(sheet, row, col, height, width) { Object.assign(this, { sheet, row, col, height, width }); }
    getValues() {
      return Array.from({ length: this.height }, (_, y) => Array.from({ length: this.width }, (_, x) =>
        this.sheet.rows[this.row + y - 1]?.[this.col + x - 1] ?? ''));
    }
    write(values) {
      values.forEach((line, y) => line.forEach((value, x) => {
        const row = this.row + y - 1;
        this.sheet.rows[row] ||= [];
        this.sheet.rows[row][this.col + x - 1] = value;
      }));
      return this;
    }
    setValues(values) {
      for (const row of values) for (const value of row) {
        // Refuse formula-capable writes, so tests catch regressions.
        assert.ok(!(typeof value === 'string' && value.startsWith('=')), 'Untrusted text passed to setValues');
      }
      return this.write(values);
    }
    setValue(value) { return this.setValues([[value]]); }
    setRichTextValues(values) {
      richWrites++;
      return this.write(values.map(row => row.map(value => value.text)));
    }
    setNumberFormat() { return this; }
    setFontWeight() { return this; }
    setBackground() { return this; }
    setFontColor() { return this; }
  }
  const spreadsheet = {
    getSheetByName(name) { return sheets.get(name) || null; },
    insertSheet(name) { const sheet = new Sheet(); sheets.set(name, sheet); return sheet; }
  };
  let locked = false;
  const context = vm.createContext({
    console: { error() { events.push('internal_error'); } },
    PropertiesService: { getScriptProperties() { return { getProperty(name) { return properties[name] ?? null; } }; } },
    Utilities: { getUuid() { return `00000000-0000-4000-8000-${String(nextId++).padStart(12, '0')}`; } },
    LockService: { getScriptLock() { return {
      waitLock() { assert.equal(locked, false); events.push('lock'); locked = true; },
      releaseLock() { assert.equal(locked, true); events.push('release'); locked = false; }
    }; } },
    SpreadsheetApp: {
      openById(id) {
        assert.equal(locked, true, 'Spreadsheet read must be locked');
        if (options.failOpen) throw new Error('DO NOT LEAK secret configuration');
        assert.equal(id, properties.SPREADSHEET_ID); return spreadsheet;
      },
      flush() { assert.equal(locked, true); events.push('flush'); },
      newRichTextValue() { return { setText(text) { this.text = text; return this; }, build() { return { text: this.text }; } }; }
    },
    ContentService: {
      MimeType: { JSON: 'application/json' },
      createTextOutput(text) { return { text, setMimeType(type) { this.mimeType = type; return this; } }; }
    }
  });
  vm.runInContext(source, context, { filename: 'Code.gs' });
  const invoke = body => JSON.parse(context.doPost({ postData: { contents: typeof body === 'string' ? body : JSON.stringify(body) } }).text);
  const api = (action, transaction, extra = {}) => invoke({ action, apiKey: KEY, transaction, ...extra });
  const setup = () => context.setupSheet();
  return { api, invoke, setup, sheets, context, events, properties, get richWrites() { return richWrites; } };
}

function input(overrides = {}) {
  return { date: '2026-11-26', type: 'downpayment', description: 'Website project', amount: '1234.50', remarks: 'Bank transfer', ...overrides };
}

test('health response contains no records or credentials', () => {
  const app = bridge();
  const health = JSON.parse(app.context.doGet().text);
  assert.deepEqual(health, { ok: true, service: 'Ledgerly Sheets bridge' });
  assert.equal(app.events.length, 0);
});

test('authentication rejects requests before any spreadsheet access', () => {
  const app = bridge();
  for (const apiKey of [undefined, null, '', 'bad-key', KEY.slice(0, -1) + 'x']) {
    assert.equal(app.api('list', undefined, { apiKey }).code, 'unauthorized');
  }
  assert.equal(app.events.length, 0);
});

test('invalid JSON, arrays, unsupported actions and overlong bodies fail safely', () => {
  const app = bridge();
  for (const body of ['{broken', '[]', 'null', JSON.stringify({ apiKey: KEY, action: 'unsupported' }), 'x'.repeat(65537)]) {
    assert.equal(app.invoke(body).code, 'validation');
  }
  assert.equal(app.events.length, 0);
});

test('setup creates exactly the managed schema and is repeatable', () => {
  const app = bridge();
  assert.equal(app.setup(), 'Ready: Transactions');
  assert.equal(app.setup(), 'Ready: Transactions');
  assert.deepEqual(Array.from(app.sheets.get('Transactions').rows[0]), HEADERS);
  assert.equal(app.sheets.size, 1);
  assert.deepEqual(app.events, ['lock', 'flush', 'release', 'lock', 'flush', 'release']);
});

test('data API requires explicit sheet setup', () => {
  const app = bridge();
  assert.equal(app.api('list').code, 'configuration');
  assert.equal(app.sheets.size, 0);
  assert.deepEqual(app.events, ['lock', 'flush', 'release']);
});

test('setup refuses an existing nonmatching sheet without overwriting it', () => {
  const app = bridge(); app.setup();
  const sheet = app.sheets.get('Transactions');
  sheet.rows = [['My important data', 'Other column'], ['Keep me', 9]];
  const before = JSON.stringify(sheet.rows);
  assert.throws(() => app.setup(), /columns do not match/);
  assert.equal(JSON.stringify(sheet.rows), before);
  assert.equal(app.events.at(-1), 'release');
});

test('schema with unexpected extra data columns is rejected without changes', () => {
  const app = bridge(); app.setup();
  app.sheets.get('Transactions').rows[0].push('Unexpected');
  assert.equal(app.api('create', input()).code, 'configuration');
  assert.equal(app.sheets.get('Transactions').rows.length, 1);
});

test('create/list returns exact decimal amount, stable date, UUID and numeric sheet cells', () => {
  const app = bridge(); app.setup();
  const result = app.api('create', input());
  assert.equal(result.ok, true);
  const transaction = result.data.transaction;
  assert.match(transaction.id, /^[a-f0-9-]{36}$/);
  assert.equal(transaction.date, '2026-11-26');
  assert.equal(transaction.amount, '1234.50');
  assert.equal(transaction.version, 1);
  assert.match(transaction.createdAt, /^\d{4}-\d{2}-\d{2}T.*Z$/);
  assert.deepEqual(app.api('list').data.transactions, [transaction]);
  const row = app.sheets.get('Transactions').rows[1];
  assert.equal(row[4], 1234.5);
  assert.equal(row[8], 1);
  assert.equal(app.richWrites, 1);
});

test('all payment types and operation expenses are accepted', () => {
  const app = bridge(); app.setup();
  for (const type of ['downpayment', 'partial_payment', 'final_payment', 'operation_expenses']) {
    assert.equal(app.api('create', input({ type, amount: '0.01' })).ok, true);
  }
  assert.equal(app.api('list').data.transactions.length, 4);
});

test('update retains ID/createdAt, replaces editable fields and increments version', () => {
  const app = bridge(); app.setup();
  const initial = app.api('create', input()).data.transaction;
  const changed = app.api('update', {
    ...initial, description: 'Updated description', type: 'final_payment', amount: '5000',
    remarks: '', date: '2026-12-01', createdAt: 'Attempted overwrite'
  }).data.transaction;
  assert.equal(changed.id, initial.id);
  assert.equal(changed.createdAt, initial.createdAt);
  assert.equal(changed.version, 2);
  assert.equal(changed.amount, '5000.00');
  assert.equal(changed.date, '2026-12-01');
  assert.equal(changed.remarks, '');
  assert.equal(app.sheets.get('Transactions').rows.length, 2);
  assert.deepEqual(app.api('list').data.transactions, [changed]);
});

test('stale updates fail with conflict without changing rows', () => {
  const app = bridge(); app.setup();
  const initial = app.api('create', input()).data.transaction;
  app.api('update', { ...initial, amount: '22.22' });
  const before = JSON.stringify(app.sheets.get('Transactions').rows);
  const stale = app.api('update', { ...initial, amount: '33.33' });
  assert.equal(stale.code, 'conflict');
  assert.equal(JSON.stringify(app.sheets.get('Transactions').rows), before);
  assert.equal(app.events.at(-1), 'release');
});

test('unknown records and invalid IDs/versions fail', () => {
  const app = bridge(); app.setup();
  assert.equal(app.api('update', input({ id: '1234567890123456', version: 1 })).code, 'not_found');
  for (const identity of [{ id: 'short', version: 1 }, { id: '1234567890123456', version: '1' }, { id: '1234567890123456', version: 0 }]) {
    assert.equal(app.api('update', input(identity)).code, 'validation');
  }
});

test('delete removes first, middle, last and only records while preserving the header and other rows', () => {
  for (const { count, target } of [{ count: 3, target: 0 }, { count: 3, target: 1 }, { count: 3, target: 2 }, { count: 1, target: 0 }]) {
    const app = bridge(); app.setup();
    const records = Array.from({ length: count }, (_, index) => app.api('create', input({
      description: `Record ${index}`, type: index % 2 ? 'operation_expenses' : 'final_payment',
      amount: `${index + 1}.25`
    })).data.transaction);
    const originalRows = app.sheets.get('Transactions').rows.map(row => [...row]);
    const { id, version } = records[target];
    app.events.length = 0;
    const result = app.api('delete', { id, version });
    assert.deepEqual(result, { ok: true, data: { deletedId: id } });
    assert.deepEqual(app.events, ['lock', 'flush', 'release']);
    assert.deepEqual(app.api('list').data.transactions, records.filter(record => record.id !== id));
    assert.deepEqual(app.sheets.get('Transactions').rows, originalRows.filter((_, index) => index !== target + 1));
    assert.deepEqual(Array.from(app.sheets.get('Transactions').rows[0]), HEADERS);
  }
});

test('delete targets stable IDs after previous removals shift physical row positions', () => {
  const app = bridge(); app.setup();
  const records = ['downpayment', 'operation_expenses', 'partial_payment', 'final_payment'].map((type, index) =>
    app.api('create', input({ type, description: `Retain exact record ${index}` })).data.transaction);
  assert.equal(app.api('delete', { id: records[0].id, version: 1 }).ok, true);
  assert.equal(app.api('delete', { id: records[2].id, version: 1 }).ok, true);
  assert.deepEqual(app.api('list').data.transactions, [records[1], records[3]]);
  assert.deepEqual(app.sheets.get('Transactions').rows[0], HEADERS);
});

test('stale and missing deletes leave all sheet rows unchanged', () => {
  const app = bridge(); app.setup();
  const record = app.api('create', input()).data.transaction;
  const updated = app.api('update', { ...record, description: 'Edited before deletion' }).data.transaction;
  const before = JSON.stringify(app.sheets.get('Transactions').rows);
  assert.equal(app.api('delete', { id: record.id, version: record.version }).code, 'conflict');
  assert.equal(JSON.stringify(app.sheets.get('Transactions').rows), before);
  assert.equal(app.api('delete', { id: '00000000-0000-4000-8000-999999999999', version: 1 }).code, 'not_found');
  assert.equal(JSON.stringify(app.sheets.get('Transactions').rows), before);
  assert.equal(app.api('delete', { id: updated.id, version: updated.version }).ok, true);
  const afterDelete = JSON.stringify(app.sheets.get('Transactions').rows);
  assert.equal(app.api('delete', { id: updated.id, version: updated.version }).code, 'not_found');
  assert.equal(JSON.stringify(app.sheets.get('Transactions').rows), afterDelete);
});

test('delete authenticates and validates identity without accessing sheet data', () => {
  const app = bridge();
  for (const apiKey of [undefined, null, '', 'wrong-key', KEY.slice(0, -1) + 'x']) {
    assert.equal(app.api('delete', { id: '1234567890123456', version: 1 }, { apiKey }).code, 'unauthorized');
  }
  for (const identity of [undefined, null, {}, { id: 'short', version: 1 }, { id: '1234567890123456', version: '1' }, { id: '1234567890123456', version: 0 }, { id: '1234567890123456', version: 1.5 }]) {
    assert.equal(app.api('delete', identity).code, 'validation');
  }
  assert.equal(app.events.length, 0);
});

test('valid leap/boundary dates accepted and impossible or ambiguous dates rejected', () => {
  const app = bridge(); app.setup();
  for (const date of ['1900-01-01', '2000-02-29', '2024-02-29', '9999-12-31']) {
    assert.equal(app.api('create', input({ date })).ok, true, date);
  }
  for (const date of ['1899-12-31', '1900-02-29', '2026-02-29', '2026-02-30', '2026-13-01', '2026-1-01', '11/26/2026', null]) {
    assert.ok(app.api('create', input({ date })).errors.date, String(date));
  }
});

test('amounts use decimal precision and enforce positive cap', () => {
  const app = bridge(); app.setup();
  for (const [amount, canonical] of [['0.01', '0.01'], ['1', '1.00'], ['1.2', '1.20'], ['999999999.99', '999999999.99']]) {
    assert.equal(app.api('create', input({ amount })).data.transaction.amount, canonical);
  }
  assert.equal(app.api('list').ok, true);
  for (const amount of ['0', '0.00', '-1', '1.001', '1e2', '1,000', '1000000000', 'NaN', Infinity, null, ' 1 ']) {
    assert.ok(app.api('create', input({ amount })).errors.amount, String(amount));
  }
});

test('description and remarks limits count Unicode characters consistently', () => {
  const app = bridge(); app.setup();
  assert.equal(app.api('create', input({ description: '😀'.repeat(500), remarks: 'é'.repeat(2000) })).ok, true);
  // PHP's default JSON encoding escapes astral characters as surrogate pairs.
  const escaped = JSON.stringify({ action: 'create', apiKey: KEY, transaction: input({ description: '😀'.repeat(500), remarks: '😀'.repeat(2000) }) })
    .replace(/[\u007f-\uffff]/g, char => '\\u' + char.charCodeAt(0).toString(16).padStart(4, '0'));
  assert.equal(app.invoke(escaped).ok, true);
  assert.ok(app.api('create', input({ description: '😀'.repeat(501) })).errors.description);
  assert.ok(app.api('create', input({ remarks: 'é'.repeat(2001) })).errors.remarks);
  assert.ok(app.api('create', input({ description: ' \n\t ' })).errors.description);
  assert.ok(app.api('create', input({ remarks: { bad: 'object' } })).errors.remarks);
  assert.ok(app.api('create', input({ type: 'unexpected_type' })).errors.type);
});

test('spreadsheet formula-like text stays literal and roundtrips without apostrophe damage', () => {
  const app = bridge(); app.setup();
  for (const text of ['=IMPORTXML("https://example.invalid", "//x")', '+123', '-125', '@SUM(A:A)', "'original apostrophe", '<script>alert(1)</script>']) {
    const created = app.api('create', input({ description: text, remarks: text })).data.transaction;
    const loaded = app.api('list').data.transactions.find(row => row.id === created.id);
    assert.equal(loaded.description, text);
    assert.equal(loaded.remarks, text);
  }
});

test('invalid or duplicate stored records stop writes instead of dropping records', () => {
  const app = bridge(); app.setup();
  app.api('create', input());
  const sheet = app.sheets.get('Transactions');
  sheet.rows.push([...sheet.rows[1]]);
  const before = JSON.stringify(sheet.rows);
  assert.equal(app.api('list').code, 'configuration');
  assert.equal(app.api('create', input()).code, 'configuration');
  assert.equal(JSON.stringify(sheet.rows), before);
});

test('missing configuration and internal errors never expose exception details', () => {
  const badConfig = bridge({ properties: { API_KEY: 'short' } });
  assert.equal(badConfig.api('list').code, 'configuration');
  const app = bridge({ failOpen: true });
  const response = app.api('list');
  assert.equal(response.code, 'internal');
  assert.ok(!JSON.stringify(response).includes('DO NOT LEAK'));
  assert.ok(!JSON.stringify(response).includes(KEY));
  assert.deepEqual(app.events, ['lock', 'flush', 'release', 'internal_error']);
});
