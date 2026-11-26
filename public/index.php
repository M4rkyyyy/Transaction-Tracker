<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <meta name="theme-color" content="#f8fafd">
  <meta name="description" content="Record payments and expenses in a spreadsheet-style transaction tracker.">
  <title>Transaction tracker</title>
  <link rel="stylesheet" href="./assets/style.css">
  <script defer src="./assets/core.js"></script>
  <script defer src="./assets/app.js"></script>
</head>
<body>
<svg class="icon-sprite" xmlns="http://www.w3.org/2000/svg" aria-hidden="true"><defs>
<symbol id="i-grid" viewBox="0 0 24 24"><rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/></symbol>
<symbol id="i-list" viewBox="0 0 24 24"><path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/></symbol>
<symbol id="i-calc" viewBox="0 0 24 24"><rect x="5" y="2" width="14" height="20" rx="3"/><path d="M8 6h8M8 11h1M15 11h1M8 15h1M15 15h1M8 19h1M15 19h1"/></symbol>
<symbol id="i-plus" viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></symbol>
<symbol id="i-arrow" viewBox="0 0 24 24"><path d="M7 17 17 7M7 7h10v10"/></symbol>
<symbol id="i-down" viewBox="0 0 24 24"><path d="m7 7 10 10M7 17h10V7"/></symbol>
<symbol id="i-wallet" viewBox="0 0 24 24"><path d="M20 8V5a2 2 0 0 0-2-2H6a3 3 0 0 0 0 6h14v12H6a3 3 0 0 1-3-3V6M20 12h-5v5h5"/><path d="M16 14.5h.01"/></symbol>
<symbol id="i-search" viewBox="0 0 24 24"><circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 5 5"/></symbol>
<symbol id="i-edit" viewBox="0 0 24 24"><path d="m16 3 5 5L9 20l-6 1 1-6L16 3ZM13 6l5 5"/></symbol>
<symbol id="i-close" viewBox="0 0 24 24"><path d="m6 6 12 12M18 6 6 18"/></symbol>
<symbol id="i-trash" viewBox="0 0 24 24"><path d="M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7M14 10v7"/></symbol>
<symbol id="i-calendar" viewBox="0 0 24 24"><rect x="3" y="5" width="18" height="16" rx="3"/><path d="M7 3v4M17 3v4M3 11h18"/></symbol>
<symbol id="i-check" viewBox="0 0 24 24"><path d="m5 12 4 4L19 6"/></symbol>
<symbol id="i-help" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M9 9a3 3 0 0 1 6 0c0 2-3 2-3 5M12 17h.01"/></symbol>
<symbol id="i-sheet" viewBox="0 0 24 24"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8l-6-6Z"/><path d="M14 2v6h6M8 12h8v6H8zM8 15h8M12 12v6"/></symbol>
<symbol id="i-logout" viewBox="0 0 24 24"><path d="M9 5H4v14h5M14 8l4 4-4 4M8 12h10"/></symbol>
<symbol id="i-chevron" viewBox="0 0 24 24"><path d="m9 5 7 7-7 7"/></symbol>
<symbol id="i-dropdown" viewBox="0 0 24 24"><path d="m7 10 5 5 5-5"/></symbol>
<symbol id="i-filter" viewBox="0 0 24 24"><path d="M4 5h16M7 12h10M10 19h4"/></symbol>
</defs></svg>
<div class="spreadsheet-app">
  <header class="document-header">
    <div class="document-icon" aria-hidden="true"><svg><use href="#i-sheet"/></svg></div>
    <div class="document-info">
      <h1>Transaction tracker</h1>
      <div class="document-details"><span id="storage-title">Transaction register</span><span class="detail-divider" aria-hidden="true">·</span><span id="storage-status" class="storage-status"><span></span>Loading records</span></div>
      <span id="storage-note" class="sr-only">Payments and expenses</span>
    </div>
    <div class="document-actions">
      <span id="mode-badge" class="mode-badge">Transaction tracker</span>
      <button class="icon-button header-help" id="help-button" type="button" aria-label="How to use this tracker" title="Help"><svg><use href="#i-help"/></svg></button>
      <button class="button button-secondary hidden" id="logout-button" data-logout type="button" aria-label="Sign out" title="Sign out"><svg><use href="#i-logout"/></svg><span>Sign out</span></button>
    </div>
  </header>
  <main id="main-content" class="spreadsheet-workspace">
    <div class="sheet-toolbar" role="toolbar" aria-label="Transaction actions">
      <button class="button button-primary" id="add-button" type="button"><svg><use href="#i-plus"/></svg>Add row</button>
      <span class="toolbar-divider" aria-hidden="true"></span>
      <button class="toolbar-button" id="toolbar-edit" type="button" disabled title="Edit selected transaction"><svg><use href="#i-edit"/></svg>Edit</button>
      <button class="toolbar-button" id="toolbar-delete" type="button" disabled title="Delete selected transaction"><svg><use href="#i-trash"/></svg>Delete</button>
      <span class="toolbar-divider" aria-hidden="true"></span>
      <button class="toolbar-button" data-open-report type="button"><svg><use href="#i-calc"/></svg>Compute income</button>
      <button class="toolbar-button filter-toggle" id="toggle-filters" type="button" aria-controls="filter-panel" aria-expanded="true"><svg><use href="#i-filter"/></svg>Filters</button>
      <div class="search-field"><svg><use href="#i-search"/></svg><label class="sr-only" for="transaction-search">Search transactions</label><input id="transaction-search" type="search" placeholder="Search transactions"></div>
    </div>
    <div id="error-banner" class="error-banner hidden" role="alert"></div>
    <section id="filter-panel" class="filter-panel" aria-label="Filter transactions and dashboard">
      <form id="range-form" class="date-range-form">
        <label class="filter-label" for="period-preset">Date range</label>
        <select id="period-preset"><option value="month">This month</option><option value="last_month">Last month</option><option value="year">This year</option><option value="all">All time</option><option value="custom">Custom range</option></select>
        <label class="date-label"><span>From</span><input id="range-start" name="start" type="date" required></label>
        <label class="date-label"><span>To</span><input id="range-end" name="end" type="date" required></label>
        <button class="button button-small" type="submit">Apply</button>
      </form>
      <span class="toolbar-divider" aria-hidden="true"></span>
      <label class="filter-label" for="type-filter">Type</label>
      <select id="type-filter"><option value="all">All types</option><option value="downpayment">Downpayment</option><option value="partial_payment">Partial payment</option><option value="final_payment">Final payment</option><option value="operation_expenses">Operation expenses</option></select>
      <span class="filter-note">Start and end dates included</span>
    </section>
    <div id="formula-bar" class="formula-bar" aria-label="Selected cell value">
      <span id="cell-address" class="cell-address" aria-label="Selected cell">A1</span>
      <span class="formula-symbol" aria-hidden="true">fx</span>
      <label class="sr-only" for="cell-value">Selected cell value</label><input id="cell-value" type="text" readonly value="Date" tabindex="0">
      <span class="formula-hint" id="grid-help">Double-click or press Enter to open an entry</span>
    </div>
    <section id="sheet-transactions" class="sheet-pane" role="tabpanel" aria-labelledby="nav-transactions">
      <div id="transactions-section" class="table-scroll">
        <table id="transaction-grid" role="grid" aria-colcount="7" aria-label="Transaction register" aria-describedby="grid-help">
          <colgroup><col class="gutter-col"><col class="date-col"><col class="type-col"><col class="description-col"><col class="amount-col"><col class="remarks-col"><col class="actions-col"></colgroup>
          <thead>
            <tr class="column-letters" aria-hidden="true"><th class="row-number corner-cell"></th><th data-column-index="0">A</th><th data-column-index="1">B</th><th data-column-index="2">C</th><th data-column-index="3">D</th><th data-column-index="4">E</th><th>F</th></tr>
            <tr class="field-headers"><th class="row-number" scope="row">1</th><th scope="col" data-column-index="0">Date</th><th scope="col" data-column-index="1">Transaction type</th><th scope="col" data-column-index="2">Description</th><th scope="col" data-column-index="3" class="amount-cell">Amount</th><th scope="col" data-column-index="4">Remarks</th><th scope="col">Actions</th></tr>
          </thead>
          <tbody id="transaction-rows"><tr><td colspan="7"><div class="empty-state"><div class="loading-spinner"></div><strong>Loading transactions…</strong></div></td></tr></tbody>
        </table>
      </div>
    </section>
    <section id="sheet-overview" class="sheet-pane dashboard-sheet hidden" role="tabpanel" aria-labelledby="nav-overview" tabindex="0">
      <div class="dashboard-heading"><div><h2>Dashboard</h2><p id="sheet-range-label">Totals for the selected date range</p></div><button class="button button-secondary" data-open-report type="button"><svg><use href="#i-calc"/></svg>Compute income</button></div>
      <section class="summary-grid" aria-label="Financial totals">
        <article class="summary-card"><div class="summary-top"><span>Total payments received</span><span class="metric-icon income-icon"><svg><use href="#i-arrow"/></svg></span></div><strong id="total-received" class="metric">—</strong><div class="metric-foot"><span id="received-detail">All payment types combined</span></div></article>
        <article class="summary-card"><div class="summary-top"><span>Total expenses</span><span class="metric-icon expense-icon"><svg><use href="#i-down"/></svg></span></div><strong id="total-expenses" class="metric">—</strong><div class="metric-foot"><span id="expenses-detail">Operation expenses</span></div></article>
        <article class="summary-card net-card"><div class="summary-top"><span>Net income</span><span class="metric-icon net-icon"><svg><use href="#i-wallet"/></svg></span></div><strong id="net-income" class="metric">—</strong><div class="metric-foot"><span>Total received − total expenses</span><span id="net-margin" class="net-margin">—</span></div></article>
      </section>
      <section class="insights-grid" aria-label="Income charts">
        <article class="panel chart-panel"><div class="panel-heading"><div><h2>Cash flow</h2><p>Payments and expenses by date</p></div><div class="chart-legend"><span><i class="legend-income"></i>Received</span><span><i class="legend-expenses"></i>Expenses</span></div></div><div id="cash-chart" class="cash-chart" role="img" aria-label="Cash flow chart is loading"></div><div class="chart-footer"><span id="chart-period">Loading date range…</span><span id="chart-count">0 transactions</span></div></article>
        <article class="panel breakdown-panel"><div class="panel-heading"><div><h2>Payment breakdown</h2><p>Payments grouped by transaction type</p></div></div><div class="ring-wrap"><div id="payment-ring" class="payment-ring"><div class="ring-inner"><span>PAYMENTS</span><strong id="payment-count">0</strong><small>in this period</small></div></div></div><div id="payment-breakdown" class="payment-breakdown"></div></article>
      </section>
    </section>
    <div class="sheet-status-bar"><span class="record-count"><strong id="transaction-count">0</strong> records in date range</span><span id="pagination-label">Loading transactions…</span><div class="pagination-controls"><button class="pagination-button" id="previous-page" type="button" aria-label="Previous page"><svg class="rotate"><use href="#i-chevron"/></svg></button><span id="page-number">1</span><button class="pagination-button" id="next-page" type="button" aria-label="Next page"><svg><use href="#i-chevron"/></svg></button></div></div>
    <footer class="sheet-tabs-bar"><div class="sheet-tabs" role="tablist" aria-label="Workbook sheets"><button id="nav-transactions" class="sheet-tab active" role="tab" aria-selected="true" aria-controls="sheet-transactions" type="button"><svg><use href="#i-sheet"/></svg>Transactions</button><button id="nav-overview" class="sheet-tab" role="tab" aria-selected="false" aria-controls="sheet-overview" tabindex="-1" type="button"><svg><use href="#i-grid"/></svg>Dashboard</button></div><span class="sheet-tabs-note">Transaction tracker</span></footer>
  </main>
</div>
<dialog id="transaction-dialog" aria-labelledby="transaction-dialog-title"><form id="transaction-form" novalidate><div class="dialog-heading"><div><h2 id="transaction-dialog-title">Add transaction</h2><p id="transaction-dialog-subtitle">Enter the transaction details below.</p></div><button class="icon-button" data-close-dialog type="button" aria-label="Close transaction form"><svg><use href="#i-close"/></svg></button></div><div class="dialog-body"><div id="transaction-form-error" class="form-alert hidden" role="alert"></div><div class="form-row"><div class="form-field"><label for="entry-date">Date <span>*</span></label><input id="entry-date" name="date" type="date" required><small class="field-error" data-error-for="date"></small></div><div class="form-field"><label for="entry-type">Transaction type <span>*</span></label><select id="entry-type" name="type" required><option value="downpayment">Downpayment</option><option value="partial_payment">Partial payment</option><option value="final_payment">Final payment</option><option value="operation_expenses">Operation expenses</option></select><small class="field-error" data-error-for="type"></small></div></div><div class="form-field"><label for="entry-description">Description <span>*</span></label><input id="entry-description" name="description" type="text" placeholder="e.g. Downpayment for event booking" required><small class="field-error" data-error-for="description"></small></div><div class="form-field"><label for="entry-amount">Amount <span>*</span></label><div class="amount-input"><span id="amount-currency">₱</span><input id="entry-amount" name="amount" type="text" inputmode="decimal" placeholder="0.00" required autocomplete="off"></div><small class="field-hint">Enter a positive amount. The transaction type determines income or expense.</small><small class="field-error" data-error-for="amount"></small></div><div class="form-field"><label for="entry-remarks">Remarks <span class="optional">Optional</span></label><textarea id="entry-remarks" name="remarks" rows="3" placeholder="Add a reference number or a note…"></textarea><small class="field-error" data-error-for="remarks"></small></div></div><div class="dialog-footer"><button class="button button-secondary" data-close-dialog type="button">Cancel</button><button class="button button-primary" id="save-transaction" type="submit"><svg><use href="#i-check"/></svg><span>Save transaction</span></button></div></form></dialog>
<dialog id="delete-dialog" aria-labelledby="delete-title" aria-describedby="delete-message"><form id="delete-form"><div class="dialog-heading"><div><h2 id="delete-title">Delete transaction?</h2><p id="delete-message">This permanently removes the transaction and updates your totals. This action cannot be undone.</p></div><button class="icon-button" data-close-dialog type="button" aria-label="Close delete confirmation"><svg><use href="#i-close"/></svg></button></div><div class="dialog-body"><div class="delete-record"><strong id="delete-description"></strong><dl><div><dt>Date</dt><dd id="delete-date"></dd></div><div><dt>Type</dt><dd id="delete-type"></dd></div><div><dt>Amount</dt><dd id="delete-amount"></dd></div></dl></div><div id="delete-error" class="form-alert hidden" role="alert"></div></div><div class="dialog-footer"><button class="button button-secondary" id="delete-cancel" data-close-dialog type="button" autofocus>Cancel</button><button class="button button-danger" id="confirm-delete" type="submit"><svg><use href="#i-trash"/></svg><span>Delete transaction</span></button></div></form></dialog>
<dialog id="report-dialog" aria-labelledby="report-title"><div class="dialog-heading"><div><h2 id="report-title">Income calculator</h2><p>Calculate total payments minus operation expenses for a date range.</p></div><button class="icon-button" data-close-dialog type="button" aria-label="Close income calculator"><svg><use href="#i-close"/></svg></button></div><div class="dialog-body"><form id="report-form"><div class="form-row"><div class="form-field"><label for="report-start">Start date</label><input id="report-start" type="date" required></div><div class="form-field"><label for="report-end">End date</label><input id="report-end" type="date" required></div></div><p class="field-hint report-hint">Includes transactions on both the start and end dates.</p><button class="button button-primary compute-button" id="compute-button" type="submit"><svg><use href="#i-calc"/></svg>Calculate net income</button></form><div id="report-error" class="form-alert hidden" role="alert"></div><div class="report-result" id="report-result" aria-live="polite"><div class="report-result-placeholder"><span class="metric-icon income-icon"><svg><use href="#i-calc"/></svg></span><strong>No calculation yet</strong><span>Select a date range and calculate to see your results.</span></div></div><p class="report-footnote">Received includes downpayments, partial payments, and final payments. Expenses include operation expenses.</p></div></dialog>
<dialog id="login-dialog" aria-labelledby="login-title"><form id="login-form"><div class="dialog-heading"><div><h2 id="login-title">Sign in</h2><p>Enter your workspace password to continue.</p></div></div><div class="dialog-body"><div class="form-field"><label for="login-password">Password</label><input id="login-password" name="password" type="password" autocomplete="current-password" required></div><div id="login-error" class="form-alert hidden" role="alert"></div><button class="button button-primary compute-button" id="login-submit" type="submit">Sign in</button></div></form></dialog>
<dialog id="help-dialog" aria-labelledby="help-title"><div class="dialog-heading"><div><h2 id="help-title">Using the transaction tracker</h2></div><button class="icon-button" data-close-dialog type="button" aria-label="Close help"><svg><use href="#i-close"/></svg></button></div><div class="dialog-body help-content"><h3>1. Record a transaction</h3><p>Choose Add row, enter a date, type, description and positive amount, then save. Remarks are optional.</p><h3>2. Keep it accurate</h3><p>Select a cell to view its value in the formula bar. Double-click a transaction cell or use Edit to update the record. To remove a record, select Delete, review the details, and confirm. Cancel keeps your record.</p><h3>3. See the bigger picture</h3><p>Use the date range, type filter, or search field to find records. Open the Dashboard sheet at the bottom to view payment totals, expenses, and charts for the selected dates.</p><h3>4. Calculate your income</h3><p>Open Compute income and choose any inclusive date range. Net income is total payments received minus operation expenses.</p><p class="help-note" id="help-storage-note">Your records are stored according to your workspace configuration.</p></div></dialog>
<div id="toast" class="toast hidden" role="status" aria-live="polite"><svg><use href="#i-check"/></svg><span></span></div>
</body>
</html>
