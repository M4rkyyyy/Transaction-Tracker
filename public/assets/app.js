/* Ledgerly's browser client. Credentials and Google API requests stay in PHP. */
(() => {
  'use strict';
  const C = window.LedgerCore;
  const $ = selector => document.querySelector(selector);
  const $$ = selector => [...document.querySelectorAll(selector)];
  const preview = document.documentElement.dataset.preview === 'true';
  const state = {transactions:[],csrfToken:'',currency:'PHP',today:'',storageMode:'local',page:1,pageSize:25,start:'',end:'',editing:null,deleting:null,deleteBusy:false,reportBusy:false,reportRevision:0,initialized:false,activeSheet:'transactions',selection:null};
  let moneyFormatter, toastTimer;
  const svgNS = 'http://www.w3.org/2000/svg';
  const colors = ['#34a853','#4285f4','#a142f4'];
  const gridFields = ['date','type','description','amount','remarks'];
  const formatDate = (value, options={month:'short',day:'numeric',year:'numeric'}) => new Intl.DateTimeFormat('en-PH',{...options,timeZone:'UTC'}).format(new Date(value+'T12:00:00Z'));
  function money(value) {
    const text = String(value), negative = text.startsWith('-');
    const amount = C.cents(negative ? text.slice(1) : text);
    return moneyFormatter.format((negative ? -1 : 1) * amount / 100);
  }
  function make(tag, className, text) {const element=document.createElement(tag);if(className)element.className=className;if(text!==undefined)element.textContent=text;return element;}
  function icon(name) {const svg=document.createElementNS(svgNS,'svg');const use=document.createElementNS(svgNS,'use');use.setAttribute('href','#i-'+name);svg.append(use);svg.setAttribute('aria-hidden','true');return svg;}
  function showError(selector, message) {const element=$(selector);element.textContent=message || '';element.classList.toggle('hidden',!message);}
  function toast(message) {clearTimeout(toastTimer);$('#toast span').textContent=message;$('#toast').classList.remove('hidden');toastTimer=setTimeout(()=>$('#toast').classList.add('hidden'),4500);}
  function openDialog(dialog) {if(!dialog.open)dialog.showModal();}
  function signedCents(value) {return String(value).startsWith('-')?-C.cents(String(value).slice(1)):C.cents(value);}
  function todayLocal() {const date=new Date();return [date.getFullYear(),String(date.getMonth()+1).padStart(2,'0'),String(date.getDate()).padStart(2,'0')].join('-');}

  function selectedTransaction() {
    return state.selection?.id ? state.transactions.find(tx=>tx.id===state.selection.id) || null : null;
  }
  function updateSelectionTools() {
    const transaction=selectedTransaction();
    const disabled=state.activeSheet!=='transactions' || !transaction || state.deleteBusy || $('#save-transaction').disabled;
    $('#toolbar-edit').disabled=disabled;
    $('#toolbar-delete').disabled=disabled;
  }
  function selectCell(cell, focus=false) {
    if(!cell)return;
    const column=Number(cell.dataset.columnIndex), row=Number(cell.closest('tr').dataset.rowNumber);
    const id=cell.dataset.transactionId || null;
    state.selection={id,column,row};
    $$('#transaction-rows .data-cell').forEach(element=>{
      const selected=element===cell;
      element.classList.toggle('selected-cell',selected);
      element.setAttribute('aria-selected',String(selected));
      element.tabIndex=selected?0:-1;
    });
    $$('#transaction-rows tr').forEach(element=>element.classList.toggle('selected-row',element===cell.closest('tr')));
    $$('#transaction-rows .row-actions button').forEach(button=>button.tabIndex=button.closest('tr')===cell.closest('tr')?0:-1);
    $$('#transaction-grid thead th[data-column-index]').forEach(element=>element.classList.toggle('selected-column',Number(element.dataset.columnIndex)===column));
    $('#cell-address').textContent=String.fromCharCode(65+column)+row;
    const transaction=selectedTransaction();
    const value=transaction ? (column===1 ? C.TYPES[transaction.type] : transaction[gridFields[column]] || '') : '';
    $('#cell-value').value=String(value);
    $('#cell-value').title=String(value);
    updateSelectionTools();
    if(focus)cell.focus();
  }
  function restoreGridSelection() {
    const cells=$$('#transaction-rows .data-cell');
    const previous=state.selection;
    const cell=cells.find(element=>previous && Number(element.dataset.columnIndex)===previous.column && (previous.id ? element.dataset.transactionId===previous.id : !element.dataset.transactionId && Number(element.closest('tr').dataset.rowNumber)===previous.row)) || cells[0];
    if(cell)selectCell(cell);
    else {
      state.selection=null;$('#cell-address').textContent='A1';$('#cell-value').value='Date';updateSelectionTools();
    }
  }
  function focusGridSelection() {
    if(state.activeSheet==='transactions')$('#transaction-rows .selected-cell')?.focus();
  }
  function editSelectedCell(cell=$('#transaction-rows .selected-cell')) {
    if(!cell || state.deleteBusy || $('#save-transaction').disabled)return;
    selectCell(cell);
    openTransaction(selectedTransaction());
    $('#entry-'+gridFields[state.selection.column]).focus();
  }
  function gridKeydown(event) {
    const cell=event.target.closest('.data-cell');
    if(!cell || event.ctrlKey || event.metaKey || event.altKey)return;
    if(event.key==='Enter' || event.key==='F2') {event.preventDefault();editSelectedCell(cell);return;}
    if(event.key==='Delete' || event.key==='Backspace') {
      event.preventDefault();selectCell(cell);const transaction=selectedTransaction();if(transaction)openDelete(transaction);return;
    }
    const moves={ArrowLeft:[0,-1],ArrowRight:[0,1],ArrowUp:[-1,0],ArrowDown:[1,0],Home:[0,-5],End:[0,5]};
    const move=moves[event.key];if(!move)return;
    event.preventDefault();const cells=$$('#transaction-rows .data-cell'),index=cells.indexOf(cell);
    if(index<0)return;
    const row=Math.max(0,Math.min(Math.floor(cells.length/5)-1,Math.floor(index/5)+move[0]));
    const column=Math.max(0,Math.min(4,index%5+move[1]));selectCell(cells[row*5+column],true);
  }
  function setActiveSheet(sheet, focus=false) {
    state.activeSheet=sheet;
    $('#formula-bar').classList.toggle('hidden',sheet!=='transactions');
    for(const [name,buttonId,panelId] of [['transactions','nav-transactions','sheet-transactions'],['overview','nav-overview','sheet-overview']]) {
      const active=name===sheet,button=$('#'+buttonId);
      $('#'+panelId).classList.toggle('hidden',!active);
      button.classList.toggle('active',active);button.setAttribute('aria-selected',String(active));button.tabIndex=active?0:-1;
      if(active && focus)button.focus();
    }
    updateSelectionTools();
  }

  async function request(action, payload={}, method='GET') {
    if(preview) return demoRequest(action,payload);
    const options={method,credentials:'same-origin',headers:{Accept:'application/json'}};
    let url='api.php?action='+encodeURIComponent(action);
    if(method==='GET') {for(const [key,value] of Object.entries(payload))url+='&'+encodeURIComponent(key)+'='+encodeURIComponent(value);}
    else {options.headers['Content-Type']='application/json';options.body=JSON.stringify({action,csrfToken:state.csrfToken,...payload});}
    let response;
    try {response=await fetch(url,options);} catch {throw new Error('Could not connect. Check your connection and try again.');}
    let body;
    try {body=await response.json();} catch {throw new Error('The server returned an unexpected response. Check the PHP setup and try again.');}
    if(!response.ok || !body.ok) {
      if(response.status===401 && action!=='login') {$('#login-password').value='';openDialog($('#login-dialog'));}
      const error=new Error(body.error || 'The request could not be completed.');error.fields=body.errors || {};error.status=response.status;throw error;
    }
    return body.data;
  }
  async function bootstrap() {
    document.body.classList.add('is-loading');
    try {
      const data=await request('bootstrap');
      state.csrfToken=data.csrfToken;state.currency=data.currency || 'PHP';state.today=data.today || todayLocal();state.storageMode=data.storageMode;
      moneyFormatter=new Intl.NumberFormat('en-PH',{style:'currency',currency:state.currency,minimumFractionDigits:2,maximumFractionDigits:2});
      const currencyPart=moneyFormatter.formatToParts(0).find(part=>part.type==='currency');$('#amount-currency').textContent=currencyPart?currencyPart.value:state.currency;
      $$('[data-logout]').forEach(button=>button.classList.toggle('hidden',!data.requiresLogin || !data.authenticated));
      if(data.requiresLogin && !data.authenticated) {openDialog($('#login-dialog'));return;}
      if($('#login-dialog').open)$('#login-dialog').close();
      state.transactions=data.transactions || [];
      if(!state.initialized) {setPreset('month');state.initialized=true;}
      updateStorage();render();showError('#error-banner','');
    } catch(error) {showError('#error-banner',error.message);$('#pagination-label').textContent='Unable to load transactions';$('#transaction-rows').replaceChildren(emptyRow('Your workspace could not be loaded.','Check the setup, then refresh this page.'));}
    finally {document.body.classList.remove('is-loading');}
  }
  function updateStorage() {
    if(preview) {
      $('#mode-badge').textContent='Demo · sample data';$('#storage-title').textContent='Demo workspace';$('#storage-note').textContent='Sample records saved in this browser.';$('#storage-status').replaceChildren(make('span'),document.createTextNode('Sample data only'));
      $('#help-storage-note').textContent='This is an interactive preview. Example entries and your changes are saved only in this browser, separately from your PHP app.';
    } else if(state.storageMode==='google_sheets') {
      $('#mode-badge').textContent='Google Sheets';$('#storage-title').textContent='Saved to Google Sheets';$('#storage-note').textContent='Your records are stored in your linked spreadsheet.';$('#storage-status').replaceChildren(make('span'),document.createTextNode('Connected workspace'));
      $('#help-storage-note').textContent='Your records are saved to the Google Sheet linked to this PHP app.';
    } else {
      $('#mode-badge').textContent='Local storage';$('#storage-title').textContent='Saved on this server';$('#storage-note').textContent='Changes are saved after each transaction.';$('#storage-status').replaceChildren(make('span'),document.createTextNode('Local file storage'));
      $('#help-storage-note').textContent='Your records are saved in a local file on the PHP server. Follow the setup guide to connect Google Sheets.';
    }
  }
  function setPreset(preset) {
    const year=state.today.slice(0,4), month=state.today.slice(0,7);
    let start=month+'-01',end=C.dateOffset(nextMonth(month+'-01'),-1);
    if(preset==='last_month') {end=C.dateOffset(start,-1);start=end.slice(0,7)+'-01';}
    if(preset==='year') {start=year+'-01-01';end=year+'-12-31';}
    if(preset==='all') {const dates=state.transactions.map(tx=>tx.date).sort();start=dates[0] || month+'-01';end=dates[dates.length-1] || state.today;}
    if(preset==='custom')return;
    state.start=start;state.end=end;$('#range-start').value=start;$('#range-end').value=end;$('#period-preset').value=preset;state.page=1;
  }
  function nextMonth(date) {const value=new Date(date+'T12:00:00Z');value.setUTCMonth(value.getUTCMonth()+1);return value.toISOString().slice(0,10);}
  function periodTransactions() {return C.inRange(state.transactions,state.start,state.end);}
  function render() {
    const transactions=periodTransactions(), summary=C.summarize(transactions);
    $('#total-received').textContent=money(summary.received);$('#total-expenses').textContent=money(summary.expenses);$('#net-income').textContent=money(summary.net);
    const paymentCount=transactions.filter(tx=>tx.type!=='operation_expenses').length, expenseCount=transactions.length-paymentCount;
    $('#received-detail').textContent=paymentCount+' payment'+(paymentCount===1?'':'s')+' received';$('#expenses-detail').textContent=expenseCount+' operation expense'+(expenseCount===1?'':'s');
    $('#net-margin').textContent=C.cents(summary.received)>0?Math.round(signedCents(summary.net)/C.cents(summary.received)*100)+'% net margin':'No payments yet';
    renderChart(transactions);renderBreakdown(transactions);renderTable();
  }
  function svgElement(tag, attributes={}, text) {const element=document.createElementNS(svgNS,tag);for(const [key,value]of Object.entries(attributes))element.setAttribute(key,value);if(text!==undefined)element.textContent=text;return element;}
  function renderChart(transactions) {
    const values=C.buckets(transactions,state.start,state.end,7), width=640,height=200,left=48,right=9,top=13,bottom=33,plotHeight=height-top-bottom,plotWidth=width-left-right;
    const maximum=Math.max(...values.flatMap(value=>[value.received,value.expenses]),100);
    const power=10**Math.floor(Math.log10(maximum));const ceiling=Math.ceil(maximum/power)*power;
    const svg=svgElement('svg',{viewBox:`0 0 ${width} ${height}`,preserveAspectRatio:'none','aria-hidden':'true'});
    for(let i=0;i<=4;i++) {
      const y=top+plotHeight*i/4;
      svg.append(svgElement('line',{x1:left,y1:y,x2:width-right,y2:y,stroke:'#edf1e9','stroke-dasharray':i===4?'0':'3 4'}));
      const value=ceiling*(1-i/4)/100;
      const label=value>=1000000?(value/1000000).toLocaleString('en',{maximumFractionDigits:1})+'m':value>=1000?(value/1000).toLocaleString('en',{maximumFractionDigits:1})+'k':value.toLocaleString('en',{maximumFractionDigits:value<10?2:0});
      svg.append(svgElement('text',{x:left-9,y:y+3,'text-anchor':'end'},label));
    }
    const slot=plotWidth/values.length,bar=Math.min(20,slot*.23),gap=Math.min(5,slot*.06);
    for(let i=0;i<values.length;i++) {
      const value=values[i],x=left+slot*(i+.5),caption=formatDate(value.start,{month:'short',day:'numeric'})+(value.start!==value.end?' – '+formatDate(value.end,{month:'short',day:'numeric'}):'');
      for(const [key,color,offset]of [['received','#34a853',-bar-gap/2],['expenses','#fbbc04',gap/2]]) {
        const barHeight=value[key]/ceiling*plotHeight;
        const rect=svgElement('rect',{x:x+offset,y:height-bottom-barHeight,width:bar,height:barHeight,rx:3,fill:color});
        rect.append(svgElement('title',{},caption+' · '+(key==='received'?'Received: ':'Expenses: ')+money(C.decimal(value[key]))));svg.append(rect);
      }
      svg.append(svgElement('text',{x,y:height-13,'text-anchor':'middle'},formatDate(value.start,{month:'short',day:'numeric'})));
    }
    $('#cash-chart').replaceChildren(svg);$('#cash-chart').setAttribute('aria-label',`Cash flow for ${formatDate(state.start)} to ${formatDate(state.end)}. Total received ${money(C.summarize(transactions).received)}, expenses ${money(C.summarize(transactions).expenses)}. Each bar includes the dates before the next labeled bar.`);
    $('#chart-period').textContent=formatDate(state.start)+' – '+formatDate(state.end);$('#chart-count').textContent=transactions.length+' transaction'+(transactions.length===1?'':'s');
  }
  function renderBreakdown(transactions) {
    const types=['downpayment','partial_payment','final_payment'];const totals=types.map(type=>transactions.filter(tx=>tx.type===type).reduce((sum,tx)=>sum+C.cents(tx.amount),0));
    const total=totals.reduce((sum,value)=>sum+value,0);let angle=0;
    const stops=totals.map((value,i)=>{const start=angle;angle+=total?value/total*360:0;return colors[i]+' '+start+'deg '+angle+'deg';});
    $('#payment-ring').style.background=total?'conic-gradient('+stops.join(',')+')':'#edf2e9';
    $('#payment-count').textContent=transactions.filter(tx=>tx.type!=='operation_expenses').length;
    const rows=types.map((type,i)=>{const row=make('div','breakdown-row'),label=make('span','breakdown-label'),dot=make('i','breakdown-dot');dot.style.background=colors[i];label.append(dot,document.createTextNode(C.TYPES[type]));row.append(label,make('span','breakdown-value',money(C.decimal(totals[i]))));return row;});
    $('#payment-breakdown').replaceChildren(...rows);
  }
  function emptyRow(title, subtitle, withButton=false) {
    const row=make('tr'),cell=make('td'),empty=make('div','empty-state'),graphic=make('div','empty-icon');row.setAttribute('role','presentation');cell.setAttribute('role','presentation');cell.colSpan=7;graphic.append(icon('list'));empty.append(graphic,make('strong','',title),make('span','',subtitle));
    if(withButton){const button=make('button','button button-secondary','Add your first transaction');button.type='button';button.addEventListener('click',()=>openTransaction());empty.append(button);}
    cell.append(empty);row.append(cell);return row;
  }
  function gridCell(row, column, rowNumber, transaction=null) {
    const cell=make('td','data-cell cell-'+gridFields[column]);
    cell.dataset.columnIndex=String(column);
    if(transaction)cell.dataset.transactionId=transaction.id;
    else cell.dataset.blank='true';
    cell.setAttribute('role','gridcell');cell.tabIndex=-1;
    cell.setAttribute('aria-colindex',String(column+2));
    if(transaction) {
      if(column===0)cell.textContent=formatDate(transaction.date,{month:'short',day:'2-digit',year:'numeric'});
      else if(column===1) {
        const chip=make('span','type-pill type-'+transaction.type,C.TYPES[transaction.type]);
        chip.append(icon('dropdown'));cell.append(chip);
      } else if(column===3)cell.append(make('span','amount-value'+(transaction.type==='operation_expenses'?' expense':''),money(transaction.amount)));
      else cell.textContent=transaction[gridFields[column]] || '';
      cell.title=column===1?C.TYPES[transaction.type]:String(transaction[gridFields[column]] || '');
    }
    cell.addEventListener('focus',()=>selectCell(cell));
    cell.addEventListener('click',()=>selectCell(cell,true));
    cell.addEventListener('dblclick',()=>editSelectedCell(cell));
    row.append(cell);
    return cell;
  }
  function renderTable() {
    const all=periodTransactions();
    const filtered=C.searchTransactions(all,$('#transaction-search').value,$('#type-filter').value);
    const pages=Math.max(1,Math.ceil(filtered.length/state.pageSize));state.page=Math.max(1,Math.min(state.page,pages));
    $('#transaction-count').textContent=String(all.length);
    const start=(state.page-1)*state.pageSize,transactions=filtered.slice(start,start+state.pageSize),rows=[];
    if(!transactions.length)rows.push(emptyRow(state.transactions.length?'No transactions match this view.':'Add your first entry.',state.transactions.length?'Adjust the dates, search, or transaction type to see more records.':'Double-click a blank cell or choose Add row to record a payment or expense.'));
    for(let index=0;index<Math.max(20,transactions.length);index++) {
      const transaction=transactions[index] || null,rowNumber=start+index+2;
      const row=make('tr',transaction?'transaction-row':'blank-row');
      row.dataset.rowNumber=String(rowNumber);row.setAttribute('role','row');row.setAttribute('aria-rowindex',String(index+2));
      const number=make('th','row-number',String(rowNumber));number.setAttribute('scope','row');
      number.setAttribute('aria-label','View row '+rowNumber);row.append(number);
      const cells=gridFields.map((_,column)=>gridCell(row,column,rowNumber,transaction));
      number.addEventListener('click',()=>selectCell(cells[0],true));
      const action=make('td','actions-cell');action.setAttribute('role','gridcell');action.setAttribute('aria-colindex','7');
      if(transaction) {
        const buttons=make('div','row-actions'),edit=make('button','edit-button'),remove=make('button','delete-button');
        edit.type='button';edit.setAttribute('aria-label','Edit '+transaction.description);edit.title='Edit transaction';edit.append(icon('edit'));
        edit.addEventListener('click',()=>{selectCell(cells[2]);openTransaction(transaction);});
        remove.type='button';remove.setAttribute('aria-label','Delete '+transaction.description);remove.title='Delete transaction';remove.append(icon('trash'));
        remove.addEventListener('click',()=>{selectCell(cells[0]);openDelete(transaction);});
        buttons.append(edit,remove);action.append(buttons);
      }
      row.append(action);rows.push(row);
    }
    $('#transaction-rows').replaceChildren(...rows);
    $('#transaction-grid').setAttribute('aria-rowcount',String(Math.max(20,transactions.length)+1));
    $('#pagination-label').textContent=filtered.length?'Rows '+(start+2)+'–'+(start+transactions.length+1)+' · '+filtered.length+' matching transactions':'0 matching transactions';
    $('#page-number').textContent=state.page+' / '+pages;$('#previous-page').disabled=state.page===1;$('#next-page').disabled=state.page>=pages;
    restoreGridSelection();
    const periodLabel=$('#sheet-range-label');if(periodLabel)periodLabel.textContent=formatDate(state.start)+' – '+formatDate(state.end);
  }
  function clearFormErrors() {$$('[data-error-for]').forEach(element=>element.textContent='');$$('#transaction-form [aria-invalid]').forEach(element=>element.removeAttribute('aria-invalid'));showError('#transaction-form-error','');}
  function openTransaction(transaction=null) {
    if($('#save-transaction').disabled || state.deleteBusy)return;
    state.editing=transaction;$('#transaction-form').reset();clearFormErrors();$('#entry-date').value=transaction?transaction.date:state.today;$('#entry-type').value=transaction?transaction.type:'downpayment';$('#entry-description').value=transaction?transaction.description:'';$('#entry-amount').value=transaction?transaction.amount:'';$('#entry-remarks').value=transaction?transaction.remarks:'';
    $('#transaction-dialog-title').textContent=transaction?'Edit transaction':'Add transaction';$('#transaction-dialog-subtitle').textContent=transaction?'Update the details and save your changes.':'Enter the payment or expense details.';$('#save-transaction span').textContent=transaction?'Save changes':'Save transaction';openDialog($('#transaction-dialog'));
  }
  function formFieldError(field,message) {const element=$('[data-error-for="'+field+'"]');if(element)element.textContent=message;const input=$('#transaction-form [name="'+field+'"]');if(input)input.setAttribute('aria-invalid','true');}
  async function saveTransaction(event) {
    event.preventDefault();clearFormErrors();const form=$('#transaction-form');const values=Object.fromEntries(new FormData(form));for(const key of Object.keys(values))values[key]=String(values[key]).trim();
    const errors={};if(!C.validDate(values.date))errors.date='Choose a valid date.';if(!Object.hasOwn(C.TYPES,values.type))errors.type='Choose a transaction type.';if(!values.description)errors.description='Enter a description.';
    try {if(C.cents(values.amount)<=0)errors.amount='Enter an amount greater than zero.';else if(C.cents(values.amount)>99999999999)errors.amount='The maximum amount is 999,999,999.99.';else values.amount=C.decimal(C.cents(values.amount));} catch(error){errors.amount=error.message;}
    if(Array.from(values.description).length>500)errors.description='Keep the description to 500 characters.';if(Array.from(values.remarks).length>2000)errors.remarks='Keep remarks to 2,000 characters.';
    if(Object.keys(errors).length){for(const[field,message]of Object.entries(errors))formFieldError(field,message);form.querySelector('[aria-invalid=true]')?.focus();return;}
    if(state.editing){values.id=state.editing.id;values.version=state.editing.version;}
    const save=$('#save-transaction');save.disabled=true;save.querySelector('span').textContent='Saving…';
    try {
      const result=await request(state.editing?'update':'create',{transaction:values},'POST');const index=state.transactions.findIndex(tx=>tx.id===result.transaction.id);if(index<0)state.transactions.push(result.transaction);else state.transactions[index]=result.transaction;state.selection={id:result.transaction.id,column:state.selection?.column ?? 0,row:state.selection?.row ?? 2};
      $('#transaction-dialog').close();const outside=result.transaction.date<state.start || result.transaction.date>state.end;invalidateReport();render();focusGridSelection();toast((state.editing?'Transaction updated.':'Transaction added.')+(outside?' Outside the current reporting period.':''));
    }catch(error){for(const[field,message]of Object.entries(error.fields || {}))formFieldError(field,message);showError('#transaction-form-error',error.message);}
    finally{save.disabled=false;save.querySelector('span').textContent=state.editing?'Save changes':'Save transaction';updateSelectionTools();}
  }
  function openDelete(transaction) {
    if(state.deleteBusy || $('#save-transaction').disabled)return;
    state.deleting={...transaction};showError('#delete-error','');
    $('#delete-description').textContent=transaction.description;
    $('#delete-date').textContent=formatDate(transaction.date);
    $('#delete-type').textContent=C.TYPES[transaction.type];
    $('#delete-amount').textContent=money(transaction.amount);
    openDialog($('#delete-dialog'));$('#delete-cancel').focus();
  }
  async function deleteTransaction(event) {
    event.preventDefault();if(state.deleteBusy || !state.deleting)return;
    const transaction={id:state.deleting.id,version:state.deleting.version};
    state.deleteBusy=true;showError('#delete-error','');$('#delete-dialog').setAttribute('aria-busy','true');
    $$('#delete-dialog button').forEach(button=>button.disabled=true);$('#confirm-delete span').textContent='Deleting…';
    try {
      const result=await request('delete',{transaction},'POST');
      if(result.deletedId!==transaction.id)throw new Error('The deletion could not be confirmed. Refresh your records before trying again.');
      state.transactions=state.transactions.filter(row=>row.id!==result.deletedId);
      invalidateReport();render();$('#delete-dialog').close();state.deleting=null;focusGridSelection();toast('Transaction deleted. Your totals are up to date.');
    } catch(error) {showError('#delete-error',error.message);}
    finally {state.deleteBusy=false;$('#delete-dialog').removeAttribute('aria-busy');$$('#delete-dialog button').forEach(button=>button.disabled=false);$('#confirm-delete span').textContent='Delete transaction';updateSelectionTools();}
  }
  function resetReport() {$('#report-result').replaceChildren();const box=make('div','report-result-placeholder'),graphic=make('span','metric-icon income-icon');graphic.append(icon('calc'));box.append(graphic,make('strong','','No calculation yet'),make('span','','Select a date range and calculate to see your results.'));$('#report-result').append(box);showError('#report-error','');}
  function invalidateReport() {state.reportRevision++;resetReport();}
  function openReport() {if(state.reportBusy){openDialog($('#report-dialog'));return;}$('#report-start').value=state.start;$('#report-end').value=state.end;resetReport();openDialog($('#report-dialog'));}
  async function computeReport(event) {
    event.preventDefault();showError('#report-error','');const start=$('#report-start').value,end=$('#report-end').value;
    try {C.validateRange(start,end);}catch(error){showError('#report-error',error.message);return;}
    const revision=state.reportRevision;state.reportBusy=true;$('#compute-button').disabled=true;$('#compute-button').lastChild.textContent=' Calculating…';$('#report-start').disabled=true;$('#report-end').disabled=true;
    try {
      const data=await request('report',{start,end});if(revision!==state.reportRevision){resetReport();return;}const summary=data.summary;const result=$('#report-result');const period=make('div','report-period',formatDate(start)+' – '+formatDate(end));const received=make('div','report-line');received.append(make('span','','Total payments received'),make('strong','',money(summary.received)));const expenses=make('div','report-line expense-line');expenses.append(make('span','','− Total operation expenses'),make('strong','',money(summary.expenses)));const net=make('div','report-net');const label=make('span','','Net income');label.append(make('strong','','Total received − expenses'));net.append(label,make('b','',money(summary.net)));const count=make('div','report-record-count',summary.count+' transaction'+(summary.count===1?'':'s')+' included. '+(summary.count?'All entries in this date range are included.':'No entries found for these dates.'));result.replaceChildren(period,received,expenses,net,count);
    } catch(error){showError('#report-error',error.message);resetReport();showError('#report-error',error.message);}
    finally {state.reportBusy=false;$('#compute-button').disabled=false;$('#compute-button').lastChild.textContent='Calculate net income';$('#report-start').disabled=false;$('#report-end').disabled=false;}
  }
  function bind() {
    const dialogBusy=dialog=>(dialog.id==='transaction-dialog' && $('#save-transaction').disabled) || (dialog.id==='delete-dialog' && state.deleteBusy);
    $$('[data-close-dialog]').forEach(button=>button.addEventListener('click',()=>{if(dialogBusy(button.closest('dialog')))return;button.closest('dialog').close();}));
    $('#transaction-dialog').addEventListener('cancel',event=>{if($('#save-transaction').disabled)event.preventDefault();});
    $('#delete-dialog').addEventListener('cancel',event=>{if(state.deleteBusy)event.preventDefault();});
    $('#delete-form').addEventListener('submit',deleteTransaction);
    $$('dialog').forEach(dialog=>dialog.addEventListener('click',event=>{if(event.target===dialog && dialog.id!=='login-dialog' && !dialogBusy(dialog)){const rect=dialog.getBoundingClientRect();if(event.clientX<rect.left || event.clientX>rect.right || event.clientY<rect.top || event.clientY>rect.bottom)dialog.close();}}));
    $('#login-dialog').addEventListener('cancel',event=>event.preventDefault());
    $('#add-button').addEventListener('click',()=>openTransaction());$('#transaction-form').addEventListener('submit',saveTransaction);
    $$('[data-open-report]').forEach(button=>button.addEventListener('click',openReport));$('#report-form').addEventListener('submit',computeReport);$('#report-start').addEventListener('change',resetReport);$('#report-end').addEventListener('change',resetReport);
    $('#help-button').addEventListener('click',()=>openDialog($('#help-dialog')));
    $('#period-preset').addEventListener('change',()=>{if($('#period-preset').value==='custom')return;setPreset($('#period-preset').value);render();showError('#error-banner','');});
    ['#range-start','#range-end'].forEach(selector=>$(selector).addEventListener('change',()=>$('#period-preset').value='custom'));
    $('#range-form').addEventListener('submit',event=>{event.preventDefault();try{C.validateRange($('#range-start').value,$('#range-end').value);state.start=$('#range-start').value;state.end=$('#range-end').value;state.page=1;render();showError('#error-banner','');}catch(error){showError('#error-banner',error.message);}});
    $('#transaction-search').addEventListener('input',()=>{state.page=1;renderTable();});$('#type-filter').addEventListener('change',()=>{state.page=1;renderTable();});$('#previous-page').addEventListener('click',()=>{state.page--;renderTable();});$('#next-page').addEventListener('click',()=>{state.page++;renderTable();});
    $('#nav-overview').addEventListener('click',()=>setActiveSheet('overview'));
    $('#nav-transactions').addEventListener('click',()=>setActiveSheet('transactions'));
    for(const selector of ['#nav-transactions','#nav-overview'])$(selector).addEventListener('keydown',event=>{
      if(event.key==='ArrowLeft' || event.key==='ArrowRight' || event.key==='Home' || event.key==='End') {
        event.preventDefault();const sheet=event.key==='Home'?'transactions':event.key==='End'?'overview':state.activeSheet==='transactions'?'overview':'transactions';setActiveSheet(sheet,true);
      }
    });
    $('#transaction-grid').addEventListener('keydown',gridKeydown);
    $('#toolbar-edit').addEventListener('click',()=>{if(selectedTransaction())editSelectedCell();});
    $('#toolbar-delete').addEventListener('click',()=>{const transaction=selectedTransaction();if(transaction)openDelete(transaction);});
    $('#toggle-filters').addEventListener('click',()=>{
      const expanded=$('#toggle-filters').getAttribute('aria-expanded')!=='true';
      $('#toggle-filters').setAttribute('aria-expanded',String(expanded));$('#toggle-filters').classList.toggle('is-active',expanded);$('#filter-panel').classList.toggle('hidden',!expanded);
    });
    setActiveSheet('transactions');
    $('#login-form').addEventListener('submit',async event=>{event.preventDefault();showError('#login-error','');$('#login-submit').disabled=true;try{await request('login',{password:$('#login-password').value},'POST');$('#login-password').value='';await bootstrap();}catch(error){showError('#login-error',error.message);}finally{$('#login-submit').disabled=false;}});
    $$('[data-logout]').forEach(button=>button.addEventListener('click',async()=>{try{await request('logout',{},'POST');state.transactions=[];render();await bootstrap();}catch(error){showError('#error-banner',error.message);}}));
  }

  // The preview is explicitly opt-in and never runs on the PHP page.
  const DEMO_KEY='ledgerly-preview-v1';let demoMemory;
  function demoTransactions() {
    if(demoMemory)return demoMemory;
    try {const saved=localStorage.getItem(DEMO_KEY);if(saved){const parsed=JSON.parse(saved);if(Array.isArray(parsed)){demoMemory=parsed;return parsed;}}}catch{}
    const today=todayLocal(), month=today.slice(0,7),stamp=today+'T08:00:00Z';
    const samples=[['24','final_payment','Wedding photography package','18000.00','Bank transfer · INV-024'],['22','operation_expenses','Studio supplies & materials','2450.00','November supplies'],['20','partial_payment','Corporate event coverage','12500.00','Second installment'],['18','downpayment','December event reservation','8000.00','Booking confirmed'],['16','operation_expenses','Team transportation','1800.00','Client site visit'],['14','final_payment','Product photography shoot','9500.00','Invoice settled'],['11','downpayment','Portrait session booking','3500.00','Session on Dec 3'],['09','partial_payment','Brand campaign project','6500.00','Installment 2 of 3'],['07','operation_expenses','Equipment maintenance','3200.00','Camera servicing'],['05','downpayment','Company year-end event','15000.00','Booking deposit'],['03','operation_expenses','Internet & software','2850.00','Monthly subscriptions'],['02','partial_payment','Website product photos','4800.00','Second installment']];
    demoMemory=samples.map((sample,index)=>({id:'demo-'+String(index+1).padStart(8,'0'),date:month+'-'+sample[0],type:sample[1],description:sample[2],amount:sample[3],remarks:sample[4],createdAt:stamp,updatedAt:stamp,version:1}));return demoMemory;
  }
  async function demoRequest(action,payload) {
    const transactions=demoTransactions();
    if(action==='bootstrap')return{csrfToken:'preview-only',authenticated:true,requiresLogin:false,storageMode:'local',currency:'PHP',today:todayLocal(),transactions:transactions.map(tx=>({...tx}))};
    if(action==='report'){const selected=C.inRange(transactions,payload.start,payload.end);return{start:payload.start,end:payload.end,summary:C.summarize(selected),transactions:selected};}
    if(action==='delete') {
      const result=C.removeTransaction(transactions,payload.transaction.id,payload.transaction.version);demoMemory=result.transactions;
      try{localStorage.setItem(DEMO_KEY,JSON.stringify(demoMemory));}catch{toast('Preview changes last only for this page session.');}
      return{deletedId:result.deletedId};
    }
    if(action==='create' || action==='update') {
      const tx={...payload.transaction},stamp=new Date().toISOString();if(action==='create'){tx.id='demo-'+(window.crypto?.randomUUID?crypto.randomUUID():Date.now().toString(36));tx.createdAt=stamp;tx.version=1;transactions.push(tx);}else{const index=transactions.findIndex(item=>item.id===tx.id);if(index<0)throw new Error('This transaction no longer exists.');tx.createdAt=transactions[index].createdAt;tx.version=(transactions[index].version || 1)+1;transactions[index]=tx;}tx.updatedAt=stamp;
      try{localStorage.setItem(DEMO_KEY,JSON.stringify(transactions));}catch{toast('Preview changes last only for this page session.');}return{transaction:{...tx}};
    }
    throw new Error('This action is not available in the preview.');
  }
  bind();bootstrap();
})();
