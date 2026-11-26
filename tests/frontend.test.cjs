const test = require('node:test');
const assert = require('node:assert/strict');
const C = require('../public/assets/core.js');
const tx = (date,type,amount,extra={}) => ({id:date+type,date,type,amount,description:'Studio booking',remarks:'INV-123',...extra});

test('money uses integer cents and preserves decimal precision', () => {
  assert.equal(C.cents('0.1')+C.cents('0.2'),30);
  assert.equal(C.decimal(C.cents('00012.3')),'12.30');
  assert.equal(C.decimal(-2450),'-24.50');
  assert.equal(C.cents('999999999.99'),99999999999);
});
test('money rejects exponents, separators, negative entries and excessive precision', () => {
  for(const value of ['1e3','1,000','-1','2.001','12x','','.50','Infinity','9007199254740991'])assert.throws(()=>C.cents(value));
});
test('dates distinguish real leap days and invalid calendar dates', () => {
  assert.equal(C.validDate('2024-02-29'),true);
  assert.equal(C.validDate('2026-02-29'),false);
  for(const value of ['2026-11-31','2026-13-01','2026-1-01','2026-11-00','0000-01-01','1899-12-31','<script>'])assert.equal(C.validDate(value),false);
});
test('date ranges include both endpoints and reject reversed or invalid dates', () => {
  const rows=[tx('2026-10-31','downpayment','1.00'),tx('2026-11-01','downpayment','2.00'),tx('2026-11-30','downpayment','3.00'),tx('2026-12-01','downpayment','4.00')];
  assert.deepEqual(C.inRange(rows,'2026-11-01','2026-11-30').map(row=>row.amount),['2.00','3.00']);
  assert.throws(()=>C.inRange(rows,'2026-12-01','2026-11-01'));
  assert.throws(()=>C.inRange(rows,'2026-02-30','2026-11-01'));
});
test('net income counts all three payment types, deducts expenses, and permits a loss', () => {
  const rows=[tx('2026-11-01','downpayment','100.10'),tx('2026-11-01','partial_payment','50.20'),tx('2026-11-01','final_payment','49.70'),tx('2026-11-01','operation_expenses','250.25')];
  assert.deepEqual(C.summarize(rows),{received:'200.00',expenses:'250.25',net:'-50.25',count:4});
  assert.deepEqual(C.summarize([]),{received:'0.00',expenses:'0.00',net:'0.00',count:0});
});
test('unknown transaction types cannot silently inflate income', () => {
  assert.throws(()=>C.summarize([tx('2026-11-01','other','100.00')]));
});
test('search matches remarks, description, and human transaction types without changing source order', () => {
  const rows=[tx('2026-11-01','downpayment','50.00'),tx('2026-11-03','partial_payment','75.00',{remarks:'Reference ABC'}),tx('2026-11-02','final_payment','25.00')];
  assert.deepEqual(C.searchTransactions(rows,'reference abc','all').map(row=>row.amount),['75.00']);
  assert.equal(C.searchTransactions(rows,'PARTIAL PAYMENT','all').length,1);
  assert.equal(C.searchTransactions(rows,'studio','final_payment').length,1);
  assert.deepEqual(C.searchTransactions(rows,'','all').map(row=>row.date),['2026-11-03','2026-11-02','2026-11-01']);
  assert.equal(rows[0].date,'2026-11-01');
});
test('chart buckets partition dates exactly once and retain received/expense totals', () => {
  const rows=Array.from({length:30},(_,i)=>tx('2026-11-'+String(i+1).padStart(2,'0'),i%2?'operation_expenses':'downpayment','0.10'));
  const buckets=C.buckets(rows,'2026-11-01','2026-11-30');
  assert.equal(buckets[0].start,'2026-11-01');assert.equal(buckets.at(-1).end,'2026-11-30');
  assert.equal(buckets.reduce((sum,bucket)=>sum+bucket.received,0),150);
  assert.equal(buckets.reduce((sum,bucket)=>sum+bucket.expenses,0),150);
  for(let i=1;i<buckets.length;i++)assert.equal(C.dateOffset(buckets[i-1].end,1),buckets[i].start);
});
test('single-day charts and year transitions are valid', () => {
  assert.equal(C.buckets([tx('2026-12-31','final_payment','1.23')],'2026-12-31','2026-12-31').length,1);
  assert.equal(C.buckets([tx('2026-12-31','final_payment','1.23')],'2026-12-31','2026-12-31')[0].received,123);
  assert.equal(C.dateOffset('2026-12-31',1),'2027-01-01');
  assert.equal(C.dateOffset('2024-03-01',-1),'2024-02-29');
});
test('delete removes exactly the selected record without changing the original dataset', () => {
  const rows=[tx('2026-11-01','downpayment','100.00',{id:'keep',version:1}),tx('2026-11-02','final_payment','75.00',{id:'remove',version:2})];
  const result=C.removeTransaction(rows,'remove',2);
  assert.equal(result.deletedId,'remove');assert.deepEqual(result.transactions.map(row=>row.id),['keep']);
  assert.equal(rows.length,2);assert.equal(rows[1].id,'remove');
});
test('delete rejects stale, missing and invalid versions and retains all transactions', () => {
  const rows=[tx('2026-11-01','downpayment','100.00',{id:'record',version:3})];
  for(const version of [2,4,'3',0,null,undefined])assert.throws(()=>C.removeTransaction(rows,'record',version),/changed/);
  assert.throws(()=>C.removeTransaction(rows,'missing',3),/no longer exists/);
  assert.equal(rows.length,1);assert.equal(rows[0].amount,'100.00');
});
test('deleting an expense recalculates net income, date reports and chart totals', () => {
  const rows=[tx('2026-11-01','downpayment','100.00',{id:'income',version:1}),tx('2026-11-02','operation_expenses','25.50',{id:'expense',version:1})];
  const remaining=C.removeTransaction(rows,'expense',1).transactions;
  assert.deepEqual(C.summarize(remaining),{received:'100.00',expenses:'0.00',net:'100.00',count:1});
  assert.equal(C.inRange(remaining,'2026-11-02','2026-11-02').length,0);
  assert.equal(C.buckets(remaining,'2026-11-01','2026-11-30').reduce((sum,bucket)=>sum+bucket.expenses,0),0);
});
test('deleting the last payment produces an empty valid zero-income overview', () => {
  const rows=[tx('2026-11-01','final_payment','100.00',{id:'last',version:1})];
  const remaining=C.removeTransaction(rows,'last',1).transactions;
  assert.deepEqual(C.summarize(remaining),{received:'0.00',expenses:'0.00',net:'0.00',count:0});
  assert.deepEqual(C.searchTransactions(remaining,'','all'),[]);
});
