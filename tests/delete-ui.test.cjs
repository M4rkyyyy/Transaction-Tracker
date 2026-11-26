// Actual-client behavior tests; the helper simulates DOM APIs, not browser layout.
const test = require('node:test');
const assert = require('node:assert/strict');
const { harness, submit, tick, deferred, records, clone } = require('./helpers/client-harness.cjs');

test('Delete opens a specific safe-text confirmation and Cancel sends no mutation', async () => {
  const h = await harness(); const original = clone(h.app.state.transactions);
  const button = h.$('#transaction-rows').querySelector('.delete-button'); assert.ok(button, 'Each row needs a Delete action.');
  await button.click();
  assert.equal(h.$('#delete-dialog').open, true);
  assert.equal(h.$('#delete-description').textContent, '<Payment & booking>');
  assert.equal(h.document.activeElement, h.$('#delete-cancel'), 'Cancel should receive default focus.');
  await h.$('#delete-cancel').click();
  assert.equal(h.$('#delete-dialog').open, false);
  assert.deepEqual(clone(h.app.state.transactions), original);
  assert.equal(h.calls.filter(call => call.action === 'delete').length, 0);
});

test('Confirm posts id/version/CSRF, blocks duplicate and close while pending, then recalculates', async () => {
  const gate = deferred(); const h = await harness({ deleteResponse: () => gate.promise });
  await h.$('#transaction-rows').querySelector('.delete-button').click();
  const saving = submit(h, '#delete-form'); await tick();
  const deletion = h.calls.find(call => call.action === 'delete');
  assert.deepEqual(deletion, { action: 'delete', csrfToken: 'test-csrf-token', transaction: { id: 'payment-id-000001', version: 1 } });
  assert.equal(h.$('#confirm-delete').disabled, true); assert.equal(h.$('#delete-cancel').disabled, true);
  await submit(h, '#delete-form'); await h.$('#delete-cancel').click();
  const cancel = await h.$('#delete-dialog').emit('cancel'); assert.equal(cancel.defaultPrevented, true);
  await h.$('#delete-dialog').emit('click', { clientX: 0, clientY: 0 });
  assert.equal(h.$('#delete-dialog').open, true);
  assert.equal(h.calls.filter(call => call.action === 'delete').length, 1);
  assert.equal(h.app.state.transactions.length, 2, 'No optimistic deletion before the server succeeds.');
  gate.resolve({ status: 200, body: { ok: true, data: { deletedId: 'payment-id-000001' } } }); await saving;
  assert.equal(h.$('#delete-dialog').open, false); assert.equal(h.app.state.transactions.length, 1);
  assert.match(h.$('#total-received').textContent, /0\.00/); assert.match(h.$('#total-expenses').textContent, /40\.20/); assert.match(h.$('#net-income').textContent, /-.*40\.20/);
  assert.equal(h.$('#transaction-count').textContent, '1');
  assert.equal(h.$('#transaction-rows').textContent.includes('<Payment & booking>'), false);
});

test('A rejected stale-version delete preserves the row and offers a retryable error', async () => {
  const h = await harness({ deleteResponse: async () => ({ status: 409, body: { ok: false, error: 'This transaction changed. Refresh and try again.' } }) });
  await h.$('#transaction-rows').querySelector('.delete-button').click(); await submit(h, '#delete-form');
  assert.equal(h.app.state.transactions.length, 2); assert.equal(h.$('#delete-dialog').open, true);
  assert.match(h.$('#delete-error').textContent, /Refresh/); assert.equal(h.$('#confirm-delete').disabled, false); assert.equal(h.$('#delete-cancel').disabled, false);
});

test('An expired sign-in opens authentication and leaves deletion uncommitted', async () => {
  const h = await harness({ deleteResponse: async () => ({ status: 401, body: { ok: false, error: 'Please sign in to continue.' } }) });
  h.app.openDelete(h.app.state.transactions[0]); await submit(h, '#delete-form');
  assert.equal(h.$('#login-dialog').open, true); assert.equal(h.app.state.transactions.length, 2);
  assert.equal(h.$('#delete-dialog').open, true); assert.equal(h.$('#confirm-delete').disabled, false);
});

test('A lost connection or mismatched deletion response never removes an unconfirmed row', async () => {
  for (const response of [
    async () => { throw new Error('offline'); },
    async () => ({ status: 200, body: { ok: true, data: { deletedId: 'different-record-id' } } })
  ]) {
    const h = await harness({ deleteResponse: response });
    h.app.openDelete(h.app.state.transactions[0]); await submit(h, '#delete-form');
    assert.equal(h.app.state.transactions.length, 2); assert.equal(h.$('#delete-dialog').open, true);
    assert.equal(h.$('#delete-error').classList.contains('hidden'), false); assert.equal(h.$('#confirm-delete').disabled, false);
  }
});

test('Deleting an expense increases net income and removing the last row leaves an empty ledger', async () => {
  const h = await harness(); h.app.openDelete(h.app.state.transactions.find(tx => tx.type === 'operation_expenses')); await submit(h, '#delete-form');
  assert.match(h.$('#net-income').textContent, /100\.10/); assert.match(h.$('#total-expenses').textContent, /0\.00/);
  h.app.openDelete(h.app.state.transactions[0]); await submit(h, '#delete-form');
  assert.equal(h.app.state.transactions.length, 0); assert.match(h.$('#net-income').textContent, /0\.00/); assert.match(h.$('#transaction-rows').textContent, /first entry/);
});

test('A pending income report cannot restore stale totals after a successful deletion', async () => {
  const gate = deferred(); const h = await harness({ reportResponse: () => gate.promise });
  h.app.openReport(); const report = submit(h, '#report-form'); await tick(); h.$('#report-dialog').close();
  h.app.openDelete(h.app.state.transactions[0]); await submit(h, '#delete-form');
  gate.resolve({ status: 200, body: { ok: true, data: { summary: { received: '100.10', expenses: '40.20', net: '59.90', count: 2 } } } }); await report;
  assert.equal(h.$('#report-result').textContent.includes('59.90'), false, 'A report fetched before a mutation must be invalidated.');
  assert.match(h.$('#net-income').textContent, /-.*40\.20/);
});

test('Preview deletion persists and an empty saved preview never reseeds examples', async () => {
  const h = await harness({ preview: true, persisted: records() });
  for (const tx of [...h.app.state.transactions]) { h.app.openDelete(tx); await submit(h, '#delete-form'); }
  const saved = JSON.parse(h.storage.get('ledgerly-preview-v1')); assert.deepEqual(saved, []);
  const reloaded = await harness({ preview: true, persisted: saved }); assert.equal(reloaded.app.state.transactions.length, 0);
  assert.equal(h.calls.length, 0, 'Preview must not contact the PHP API.');
});
