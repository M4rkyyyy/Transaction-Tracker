(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.LedgerCore = api;
})(typeof window !== 'undefined' ? window : null, function () {
  'use strict';
  const TYPES = Object.freeze({downpayment:'Downpayment',partial_payment:'Partial payment',final_payment:'Final payment',operation_expenses:'Operation expenses'});
  function cents(value) {
    const text = String(value).trim();
    if (!/^\d+(?:\.\d{1,2})?$/.test(text)) throw new Error('Enter a positive amount with up to two decimal places.');
    const [whole, fraction = ''] = text.split('.');
    const result = Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
    if (!Number.isSafeInteger(result)) throw new Error('This amount is too large.');
    return result;
  }
  function decimal(value) {
    if (!Number.isSafeInteger(value)) throw new Error('Invalid monetary value.');
    const sign = value < 0 ? '-' : '';
    const positive = Math.abs(value);
    return sign + Math.floor(positive / 100) + '.' + String(positive % 100).padStart(2, '0');
  }
  function validDate(value) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value || '') || value < '1900-01-01' || value > '9999-12-31') return false;
    const date = new Date(value + 'T12:00:00Z');
    return !Number.isNaN(date.getTime()) && date.toISOString().slice(0,10) === value;
  }
  function validateRange(start, end) {
    if (!validDate(start) || !validDate(end)) throw new Error('Choose a valid start and end date.');
    if (start > end) throw new Error('The start date must be on or before the end date.');
    return {start, end};
  }
  function inRange(transactions, start, end) {
    validateRange(start, end);
    return transactions.filter(tx => tx.date >= start && tx.date <= end);
  }
  function summarize(transactions) {
    let received = 0, expenses = 0;
    for (const tx of transactions) {
      if (!Object.hasOwn(TYPES, tx.type)) throw new Error('Unknown transaction type.');
      const amount = cents(tx.amount);
      if (tx.type === 'operation_expenses') expenses += amount; else received += amount;
      if (!Number.isSafeInteger(received) || !Number.isSafeInteger(expenses) || !Number.isSafeInteger(received - expenses)) throw new Error('The total exceeds the supported amount.');
    }
    return {received:decimal(received),expenses:decimal(expenses),net:decimal(received-expenses),count:transactions.length};
  }
  function searchTransactions(transactions, query, type) {
    const needle = String(query).trim().toLocaleLowerCase();
    return transactions.filter(tx => (type === 'all' || tx.type === type) && (!needle || [tx.description,tx.remarks,tx.date,TYPES[tx.type],tx.amount].join(' ').toLocaleLowerCase().includes(needle))).sort((a,b) => b.date.localeCompare(a.date) || (b.createdAt || '').localeCompare(a.createdAt || '') || String(b.id).localeCompare(String(a.id)));
  }
  function dateOffset(date, days) {
    const result = new Date(date + 'T12:00:00Z');
    result.setUTCDate(result.getUTCDate() + days);
    return result.toISOString().slice(0,10);
  }
  function buckets(transactions, start, end, count = 7) {
    validateRange(start,end);
    const days = Math.round((new Date(end+'T12:00:00Z')-new Date(start+'T12:00:00Z'))/86400000)+1;
    const size = Math.ceil(days / Math.min(count, days));
    const result = [];
    for (let i = 0; i < days; i += size) {
      const bucketStart = dateOffset(start, i);
      const bucketEnd = dateOffset(start, Math.min(i+size-1,days-1));
      const summary = summarize(inRange(transactions,bucketStart,bucketEnd));
      result.push({start:bucketStart,end:bucketEnd,received:cents(summary.received),expenses:cents(summary.expenses)});
    }
    return result;
  }
  function removeTransaction(transactions, id, version) {
    const transaction = transactions.find(row => row.id === id);
    if (!transaction) throw new Error('This transaction no longer exists. Refresh the page to update your records.');
    if (!Number.isSafeInteger(version) || version < 1 || transaction.version !== version) throw new Error('This transaction has changed. Refresh the page before deleting it.');
    return {transactions:transactions.filter(row => row.id !== id),deletedId:id};
  }
  return {TYPES,cents,decimal,validDate,validateRange,inRange,summarize,searchTransactions,dateOffset,buckets,removeTransaction};
});
