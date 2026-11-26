// Exercises the actual app.js spreadsheet interactions through the DOM helper.
// These checks cover behavior and accessibility attributes, not visual layout.
const test = require('node:test');
const assert = require('node:assert/strict');
const { harness, submit, records } = require('./helpers/client-harness.cjs');

const bodyRows = h => h.$('#transaction-rows').children.filter(row => row.cells.some(cell => cell.classList.contains('data-cell')));
const dataRows = h => bodyRows(h).filter(row => row.cells.some(cell => cell.dataset.transactionId));
const cell = (h, row = 0, column = 0) => dataRows(h)[row].querySelector(`[data-column-index="${column}"]`);

test('Transactions and Dashboard tabs reveal distinct panels and announce the selected tab', async () => {
  const h = await harness();
  assert.equal(h.$('#nav-transactions').getAttribute('aria-selected'), 'true');
  assert.equal(h.$('#sheet-transactions').classList.contains('hidden'), false);
  assert.equal(h.$('#sheet-overview').classList.contains('hidden'), true);
  assert.equal(h.$('#formula-bar').classList.contains('hidden'), false);
  await h.$('#nav-overview').click();
  assert.equal(h.$('#nav-overview').getAttribute('aria-selected'), 'true');
  assert.equal(h.$('#nav-transactions').getAttribute('aria-selected'), 'false');
  assert.equal(h.$('#sheet-overview').classList.contains('hidden'), false);
  assert.equal(h.$('#sheet-transactions').classList.contains('hidden'), true);
  assert.equal(h.$('#formula-bar').classList.contains('hidden'), true);
  assert.equal(h.$('#toolbar-edit').disabled, true); assert.equal(h.$('#toolbar-delete').disabled, true);
  await h.$('#nav-transactions').click();
  assert.equal(h.$('#sheet-overview').classList.contains('hidden'), true);
  assert.equal(h.$('#sheet-transactions').classList.contains('hidden'), false);
  assert.equal(h.$('#formula-bar').classList.contains('hidden'), false);
});

test('Grid columns match the sheet headers and selection updates address, value, and toolbar', async () => {
  const h = await harness(); const row = dataRows(h)[0];
  assert.equal(h.$('#transaction-grid').getAttribute('role'), 'grid', 'Grid cells need an enclosing accessible grid.');
  assert.equal(row.cells.length, 7, 'Each row needs the gutter and columns A through F.');
  assert.match(row.cells[1].textContent, /Nov/); assert.match(row.cells[2].textContent, /Downpayment/);
  assert.equal(row.cells[3].textContent, '<Payment & booking>'); assert.match(row.cells[4].textContent, /100\.10/);
  const description = cell(h, 0, 2); await description.click();
  assert.equal(h.$('#cell-address').textContent, 'C2');
  assert.equal(h.$('#cell-value').value, '<Payment & booking>');
  assert.equal(description.classList.contains('selected-cell'), true);
  assert.equal(description.getAttribute('aria-selected'), 'true'); assert.equal(description.tabIndex, 0);
  assert.equal(h.$('#toolbar-edit').disabled, false); assert.equal(h.$('#toolbar-delete').disabled, false);
  assert.notEqual(h.$('#cell-value').getAttribute('readonly'), null, 'The display bar must not imply inline saving.');
});

test('Keyboard sheet navigation updates roving tab focus and Filters reflects its expanded state', async () => {
  const h = await harness(); await h.$('#nav-transactions').emit('keydown', { key: 'ArrowRight' });
  assert.equal(h.$('#nav-overview').getAttribute('aria-selected'), 'true');
  assert.equal(h.document.activeElement, h.$('#nav-overview')); assert.equal(h.$('#nav-transactions').tabIndex, -1);
  assert.equal(h.$('#toolbar-edit').disabled, true); assert.equal(h.$('#toolbar-delete').disabled, true);
  await h.$('#nav-overview').emit('keydown', { key: 'Home' }); assert.equal(h.$('#nav-transactions').getAttribute('aria-selected'), 'true');
  await h.$('#toggle-filters').click();
  assert.equal(h.$('#toggle-filters').getAttribute('aria-expanded'), 'false'); assert.equal(h.$('#filter-panel').classList.contains('hidden'), true);
  await h.$('#toggle-filters').click();
  assert.equal(h.$('#toggle-filters').getAttribute('aria-expanded'), 'true'); assert.equal(h.$('#filter-panel').classList.contains('hidden'), false);
});

test('Arrow keys move the active cell and Enter opens the correct field of the selected transaction', async () => {
  const h = await harness(); await cell(h, 0, 2).click();
  const right = await cell(h, 0, 2).emit('keydown', { key: 'ArrowRight' }); assert.equal(right.defaultPrevented, true);
  assert.equal(h.$('#cell-address').textContent, 'D2'); assert.equal(h.$('#cell-value').value, '100.10');
  await cell(h, 0, 3).emit('keydown', { key: 'ArrowDown' });
  assert.equal(h.$('#cell-address').textContent, 'D3'); assert.equal(h.$('#cell-value').value, '40.20');
  await cell(h, 1, 3).emit('keydown', { key: 'Enter' });
  assert.equal(h.$('#transaction-dialog').open, true); assert.equal(h.$('#entry-description').value, 'Operating supplies');
  assert.equal(h.$('#entry-amount').value, '40.20'); assert.equal(h.document.activeElement, h.$('#entry-amount'));
});

test('Double-click and toolbar Edit open the intended row and saving refreshes its displayed cell', async () => {
  const h = await harness(); await cell(h, 0, 1).emit('dblclick');
  assert.equal(h.$('#transaction-dialog').open, true); assert.equal(h.document.activeElement, h.$('#entry-type'));
  h.$('#transaction-dialog').close(); await cell(h, 0, 2).click(); await h.$('#toolbar-edit').click();
  assert.equal(h.$('#entry-description').value, '<Payment & booking>');
  h.$('#entry-description').value = 'Confirmed booking'; await submit(h, '#transaction-form');
  const update = h.calls.find(call => call.action === 'update');
  assert.equal(update.transaction.id, 'payment-id-000001'); assert.equal(update.transaction.version, 1);
  assert.equal(update.transaction.description, 'Confirmed booking'); assert.equal(h.$('#transaction-dialog').open, false);
  assert.match(h.$('#transaction-rows').textContent, /Confirmed booking/);
  assert.equal(h.$('#cell-address').textContent, 'C2'); assert.equal(h.$('#cell-value').value, 'Confirmed booking');
});

test('Toolbar Delete targets the selected transaction and keeps the existing confirmation flow', async () => {
  const h = await harness(); await cell(h, 1, 2).click(); await h.$('#toolbar-delete').click();
  assert.equal(h.$('#delete-dialog').open, true); assert.equal(h.$('#delete-description').textContent, 'Operating supplies');
  await h.$('#delete-cancel').click(); assert.equal(h.calls.filter(call => call.action === 'delete').length, 0);
  await h.$('#toolbar-delete').click(); await submit(h, '#delete-form');
  assert.equal(h.calls.find(call => call.action === 'delete').transaction.id, 'expense-id-000001');
  assert.match(h.$('#net-income').textContent, /100\.10/); assert.equal(h.app.state.transactions.length, 1);
});

test('Filtering changes the visible sheet and selection cannot keep targeting a hidden transaction', async () => {
  const h = await harness(); await cell(h, 0, 2).click();
  h.$('#transaction-search').value = 'Operating'; await h.$('#transaction-search').emit('input');
  assert.equal(dataRows(h).length, 1); assert.equal(cell(h, 0, 2).textContent, 'Operating supplies');
  if (!h.$('#toolbar-delete').disabled) {
    await h.$('#toolbar-delete').click(); assert.equal(h.$('#delete-description').textContent, 'Operating supplies');
  }
  h.$('#transaction-search').value = 'No such record'; await h.$('#transaction-search').emit('input');
  assert.equal(dataRows(h).length, 0); assert.equal(h.$('#toolbar-edit').disabled, true); assert.equal(h.$('#toolbar-delete').disabled, true);
});

test('Blank cells retain sheet addresses, disable record actions, and open Add on double-click', async () => {
  const h = await harness(); const blank = h.$('#transaction-rows').querySelector('.data-cell[data-blank="true"][data-column-index="2"]');
  assert.ok(blank, 'The sheet should include blank rows.'); await blank.click();
  assert.equal(h.$('#cell-value').value, ''); assert.equal(h.$('#toolbar-edit').disabled, true); assert.equal(h.$('#toolbar-delete').disabled, true);
  await blank.emit('dblclick'); assert.equal(h.$('#transaction-dialog').open, true);
  assert.equal(h.$('#transaction-dialog-title').textContent, 'Add transaction'); assert.equal(h.$('#entry-description').value, '');
  assert.equal(h.document.activeElement, h.$('#entry-description'));
});

test('Saving a new preview transaction from a blank cell selects and persists the new record', async () => {
  const h = await harness({ preview: true, persisted: records() });
  const blank = h.$('#transaction-rows').querySelector('.data-cell[data-blank="true"][data-column-index="2"]');
  await blank.emit('dblclick');
  h.$('#entry-date').value = h.app.state.today; h.$('#entry-type').value = 'downpayment';
  h.$('#entry-description').value = 'New booking from blank row'; h.$('#entry-amount').value = '325.50';
  h.$('#entry-remarks').value = 'Preview persistence check';
  await submit(h, '#transaction-form');
  const created = h.app.state.transactions.find(tx => tx.description === 'New booking from blank row');
  assert.ok(created, 'The blank-cell form must create a transaction.');
  assert.equal(created.amount, '325.50'); assert.equal(created.remarks, 'Preview persistence check');
  assert.equal(h.$('#transaction-dialog').open, false);
  assert.equal(h.$('#cell-value').value, 'New booking from blank row');
  const selected = h.$('#transaction-rows .selected-cell');
  assert.equal(selected.dataset.transactionId, created.id); assert.equal(selected.dataset.columnIndex, '2');
  const persisted = JSON.parse(h.storage.get('ledgerly-preview-v1'));
  assert.equal(persisted.find(tx => tx.id === created.id).description, 'New booking from blank row');
  const reloaded = await harness({ preview: true, persisted });
  assert.equal(reloaded.app.state.transactions.some(tx => tx.id === created.id), true);
});
