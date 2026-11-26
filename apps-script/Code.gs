/**
 * Ledgerly Google Sheets bridge. Keep this script and its API_KEY private.
 *
 * Script properties: SPREADSHEET_ID, API_KEY (32+ random characters), and
 * optional SHEET_NAME (default: Transactions). Run setupSheet() once, then
 * deploy as a Web app, executing as yourself, with access set to Anyone.
 * PHP authenticates every data request; browser code never calls this URL.
 */
const LEDGER_HEADERS = [
  'id', 'date', 'type', 'description', 'amount', 'remarks',
  'createdAt', 'updatedAt', 'version'
];
const LEDGER_TYPES = [
  'downpayment', 'partial_payment', 'final_payment', 'operation_expenses'
];
const LEDGER_MAX_CENTS = 99999999999;

/** Public health check deliberately contains no configuration or records. */
function doGet() {
  return json_({ ok: true, service: 'Ledgerly Sheets bridge' });
}

function doPost(event) {
  try {
    const raw = event && event.postData && event.postData.contents;
    if (typeof raw !== 'string' || raw.length > 65536) {
      throw bridgeError_('validation', 'Send a JSON request body.');
    }
    let request;
    try { request = JSON.parse(raw); }
    catch (_) { throw bridgeError_('validation', 'Request body must be valid JSON.'); }
    if (!request || typeof request !== 'object' || Array.isArray(request)) {
      throw bridgeError_('validation', 'Send a JSON object.');
    }

    const config = config_();
    if (!constantTimeEqual_(request.apiKey, config.apiKey)) {
      throw bridgeError_('unauthorized', 'Unauthorized request.');
    }
    if (['list', 'create', 'update', 'delete'].indexOf(request.action) === -1) {
      throw bridgeError_('validation', 'Unsupported action.');
    }
    const input = ['create', 'update'].indexOf(request.action) !== -1 ? validateTransaction_(request.transaction) : null;
    if (request.action === 'update' || request.action === 'delete') validateIdentity_(request.transaction);

    const result = withSheetLock_(function () {
      const sheet = managedSheet_(config, false);
      const rows = readTransactions_(sheet);
      if (request.action === 'list') {
        return { transactions: rows.map(function (entry) { return entry.transaction; }) };
      }
      if (request.action === 'delete') {
        const entry = rows.find(function (item) {
          return item.transaction.id === request.transaction.id;
        });
        if (!entry) throw bridgeError_('not_found', 'This transaction no longer exists.');
        if (entry.transaction.version !== request.transaction.version) {
          throw bridgeError_('conflict', 'This transaction changed. Refresh and try again.');
        }
        sheet.deleteRow(entry.row);
        return { deletedId: entry.transaction.id };
      }

      const now = new Date().toISOString();
      let transaction;
      let row;
      if (request.action === 'create') {
        transaction = Object.assign({}, input, {
          id: Utilities.getUuid(), createdAt: now, updatedAt: now, version: 1
        });
        row = sheet.getLastRow() + 1;
      } else {
        const entry = rows.find(function (item) {
          return item.transaction.id === request.transaction.id;
        });
        if (!entry) throw bridgeError_('not_found', 'This transaction no longer exists.');
        if (entry.transaction.version !== request.transaction.version) {
          throw bridgeError_('conflict', 'This transaction changed. Refresh and try again.');
        }
        transaction = Object.assign({}, input, {
          id: entry.transaction.id,
          createdAt: entry.transaction.createdAt,
          updatedAt: now,
          version: entry.transaction.version + 1
        });
        row = entry.row;
      }
      writeTransaction_(sheet, row, transaction);
      return { transaction: transaction };
    });
    return json_({ ok: true, data: result });
  } catch (error) {
    if (error && error.bridgeCode) {
      const response = { ok: false, code: error.bridgeCode, error: error.message };
      if (error.fields) response.errors = error.fields;
      return json_(response);
    }
    // Do not log the request, key, spreadsheet contents, or exception details.
    console.error('Ledgerly Sheets bridge: an internal operation failed.');
    return json_({ ok: false, code: 'internal', error: 'The spreadsheet is unavailable. Check the bridge setup and try again.' });
  }
}

/** Run from the editor after setting Script properties. Never overwrites data. */
function setupSheet() {
  const config = config_();
  return withSheetLock_(function () {
    const sheet = managedSheet_(config, true);
    sheet.setFrozenRows(1);
    sheet.getRange(1, 1, 1, LEDGER_HEADERS.length)
      .setFontWeight('bold').setBackground('#173c38').setFontColor('#ffffff');
    sheet.autoResizeColumns(1, LEDGER_HEADERS.length);
    return 'Ready: ' + config.sheetName;
  });
}

function config_() {
  const properties = PropertiesService.getScriptProperties();
  const spreadsheetId = properties.getProperty('SPREADSHEET_ID');
  const apiKey = properties.getProperty('API_KEY');
  const sheetName = properties.getProperty('SHEET_NAME') || 'Transactions';
  if (!spreadsheetId || !apiKey || apiKey.length < 32) {
    throw bridgeError_('configuration', 'Set SPREADSHEET_ID and an API_KEY of at least 32 characters in Script properties.');
  }
  return { spreadsheetId: spreadsheetId, apiKey: apiKey, sheetName: sheetName };
}

function managedSheet_(config, allowCreate) {
  const spreadsheet = SpreadsheetApp.openById(config.spreadsheetId);
  let sheet = spreadsheet.getSheetByName(config.sheetName);
  if (!sheet && allowCreate) sheet = spreadsheet.insertSheet(config.sheetName);
  if (!sheet) throw bridgeError_('configuration', 'Run setupSheet() in the Apps Script editor first.');
  if (sheet.getLastRow() === 0) {
    if (!allowCreate) throw bridgeError_('configuration', 'Run setupSheet() in the Apps Script editor first.');
    sheet.getRange(1, 1, 1, LEDGER_HEADERS.length).setValues([LEDGER_HEADERS.slice()]);
  }
  const header = sheet.getRange(1, 1, 1, LEDGER_HEADERS.length).getValues()[0];
  if (sheet.getLastColumn() !== LEDGER_HEADERS.length ||
      LEDGER_HEADERS.some(function (name, index) { return header[index] !== name; })) {
    throw bridgeError_('configuration', 'The sheet columns do not match Ledgerly. Use an empty sheet or restore the original headers; existing data was preserved.');
  }
  return sheet;
}

function readTransactions_(sheet) {
  if (sheet.getLastRow() < 2) return [];
  const values = sheet.getRange(2, 1, sheet.getLastRow() - 1, LEDGER_HEADERS.length).getValues();
  const ids = {};
  const entries = [];
  values.forEach(function (row, index) {
    if (row.every(function (value) { return value === ''; })) return;
    try {
      const amount = typeof row[4] === 'number' ? numericAmount_(row[4]) : row[4];
      const record = validateTransaction_({
        date: row[1], type: row[2], description: row[3], amount: amount, remarks: row[5]
      });
      const version = typeof row[8] === 'number' ? row[8] : Number(row[8]);
      validateIdentity_({ id: row[0], version: version });
      if (ids[row[0]]) throw new Error('Duplicate transaction.');
      if (!isIsoTimestamp_(row[6]) || !isIsoTimestamp_(row[7])) throw new Error('Invalid timestamp.');
      ids[row[0]] = true;
      entries.push({ row: index + 2, transaction: Object.assign(record, {
        id: row[0], createdAt: row[6], updatedAt: row[7], version: version
      }) });
    } catch (_) {
      throw bridgeError_('configuration', 'A transaction row is invalid. Restore the managed sheet data before continuing.');
    }
  });
  return entries;
}

function writeTransaction_(sheet, row, transaction) {
  // RichTextValue writes literal text, including leading '=' and apostrophes.
  // Do not pass user descriptions/remarks to setValues(), which parses formulas.
  const values = LEDGER_HEADERS.map(function (name) {
    return SpreadsheetApp.newRichTextValue().setText(String(transaction[name])).build();
  });
  sheet.getRange(row, 1, 1, LEDGER_HEADERS.length).setNumberFormat('@').setRichTextValues([values]);
  sheet.getRange(row, 5).setNumberFormat('#,##0.00').setValue(cents_(transaction.amount) / 100);
  sheet.getRange(row, 9).setNumberFormat('0').setValue(transaction.version);
}

function validateTransaction_(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw bridgeError_('validation', 'A transaction object is required.');
  }
  const errors = {};
  const description = typeof input.description === 'string' ? input.description.trim() : '';
  const remarks = typeof input.remarks === 'string' ? input.remarks.trim() : '';
  if (!validDate_(input.date)) errors.date = 'Enter a valid date in YYYY-MM-DD format.';
  if (LEDGER_TYPES.indexOf(input.type) === -1) errors.type = 'Choose a valid transaction type.';
  if (!description || Array.from(description).length > 500) errors.description = 'Enter a description of 1 to 500 characters.';
  if ((input.remarks != null && typeof input.remarks !== 'string') || Array.from(remarks).length > 2000) {
    errors.remarks = 'Remarks must be at most 2,000 characters.';
  }
  let amount;
  try {
    const cents = cents_(input.amount);
    if (cents < 1 || cents > LEDGER_MAX_CENTS) throw new Error('Amount out of range.');
    amount = decimal_(cents);
  } catch (_) { errors.amount = 'Enter an amount from 0.01 to 999,999,999.99 with up to two decimal places.'; }
  if (Object.keys(errors).length) throw bridgeError_('validation', 'Check the highlighted fields.', errors);
  return { date: input.date, type: input.type, description: description, amount: amount, remarks: remarks };
}

function validateIdentity_(input) {
  if (!input || typeof input.id !== 'string' || !/^[A-Za-z0-9_-]{16,100}$/.test(input.id)) {
    throw bridgeError_('validation', 'A valid transaction ID is required.');
  }
  if (!Number.isSafeInteger(input.version) || input.version < 1 || input.version >= Number.MAX_SAFE_INTEGER) {
    throw bridgeError_('validation', 'A valid transaction version is required.');
  }
}

function cents_(value) {
  if (typeof value !== 'string' && typeof value !== 'number') throw new Error('Invalid amount.');
  const text = String(value);
  if (!/^\d{1,9}(?:\.\d{1,2})?$/.test(text)) throw new Error('Invalid amount.');
  const parts = text.split('.');
  return Number(parts[0]) * 100 + Number(((parts[1] || '') + '00').slice(0, 2));
}

function decimal_(cents) {
  return String(Math.floor(cents / 100)) + '.' + String(cents % 100).padStart(2, '0');
}

function numericAmount_(value) {
  if (!Number.isFinite(value) || Math.abs(value - Math.round(value * 100) / 100) > 0.0000001) {
    throw new Error('Invalid amount.');
  }
  return value.toFixed(2);
}

function validDate_(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) || Number(value.slice(0, 4)) < 1900) return false;
  const date = new Date(value + 'T00:00:00.000Z');
  return !isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function isIsoTimestamp_(value) {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value) &&
    !isNaN(new Date(value).getTime());
}

function constantTimeEqual_(actual, expected) {
  if (typeof actual !== 'string' || actual.length !== expected.length) return false;
  let difference = 0;
  for (let i = 0; i < expected.length; i++) difference |= actual.charCodeAt(i) ^ expected.charCodeAt(i);
  return difference === 0;
}

function withSheetLock_(callback) {
  const lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try { return callback(); }
  finally {
    try { SpreadsheetApp.flush(); }
    finally { lock.releaseLock(); }
  }
}

function bridgeError_(code, message, fields) {
  const error = new Error(message);
  error.bridgeCode = code;
  if (fields) error.fields = fields;
  return error;
}

function json_(value) {
  return ContentService.createTextOutput(JSON.stringify(value)).setMimeType(ContentService.MimeType.JSON);
}
