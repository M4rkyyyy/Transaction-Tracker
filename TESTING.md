# Validation and checks

Run commands from the `transaction-tracker` folder.

## JavaScript checks

```sh
node --test tests/apps-script.test.cjs tests/frontend.test.cjs tests/delete-ui.test.cjs tests/spreadsheet-ui.test.cjs
```

These use Node.js's built-in test runner; no packages need installing.

The Apps Script tests use mocked Google services. They verify API key checks, setup/schema protection, add/list/update/delete behavior, version conflicts, decimal precision, date boundaries, Unicode limits, and literal storage of formula-like user text. Deletion checks verify that the matching ID is removed even after row positions change, with headers and other records preserved. They do not make requests to Google.

The frontend tests verify money calculations, inclusive date filtering, transaction filters, and reporting helpers used by the dashboard and demo.

The delete UI tests run the actual browser client with a minimal simulated DOM. They check confirmation and cancel behavior, request payloads, pending-request guards, errors, dashboard refresh, stale report invalidation, and preview persistence. These do not verify browser rendering or layout.

The spreadsheet UI tests use the same client harness to check sheet tabs, cell addresses and value display, keyboard navigation, selected-record editing and deletion, filtering, and blank-cell entry. The PHP backend and Apps Script bridge were compared with the previous delete-enabled release and are unchanged by this redesign.

## PHP backend checks

```sh
php tests/php-backend.php
```

The PHP checks exercise exact cent arithmetic, input validation, date-range calculations, local persistence, updates, deletion, and stale-edit/delete conflicts. Deletion checks verify persisted removal, preservation of other records, and recalculated reports. They create and remove their own temporary directory and do not open the application's records.

To lint PHP source, run `php -l` on each PHP file, for example:

```sh
php -l public/api.php
php -l src/Domain.php
```

## Manual acceptance check on your PHP server

1. Start with an empty local ledger.
2. Add a downpayment of `100.10` on November 1 and a partial payment of `200.20` on November 15 of the same year.
3. Add a final payment of `300.30` on November 30 and operation expenses of `150.15` on November 30.
4. Add a payment of `999.99` on December 1.
5. Compute income from November 1 through November 30. Expect **received 600.60, expenses 150.15, net income 450.45**, with four transactions included.
6. Edit the partial payment to `250.20`. Compute again. Expect **received 650.60, expenses 150.15, net income 500.45**. The ledger should still contain five records.
7. Reload the page and confirm the edit persisted.
8. Try an end date before the start date, zero/negative amounts, and an impossible date. Expect validation feedback.
9. In two browser sessions, open the same transaction for editing. Save in the first, then save the old version in the second. Expect a conflict and a request to refresh.
10. Click the trash button beside the partial payment, then **Cancel**. Confirm the record and totals stay the same.
11. Delete the `150.15` expense and confirm. Expect November **received 650.60, expenses 0.00, net income 650.60**, with three November transactions and four records overall. Reload and confirm the expense is still gone.
12. Delete the `250.20` partial payment. Expect November **received 400.40, expenses 0.00, net income 400.40**, with two November transactions and three records overall.
13. Try deleting a record from a stale browser session after it was edited in another session. Expect a conflict; the current record and other records must remain.
14. Delete the remaining records one at a time. Confirm the table shows the empty state and all dashboard totals return to zero.
15. Repeat add/edit/delete/reload after enabling Google Sheets. Check that edit changes the same sheet row, deletion removes only the confirmed record, and headers remain. In password-protected mode, verify sign-in and sign-out.

## Build-environment limitations

All 52 JavaScript checks passed after the spreadsheet interface update. JavaScript syntax checks and static HTML/asset checks also passed. PHP CLI and a working browser executable were unavailable in the build environment, so the PHP checks, rendered browser interaction checks, and real Google Sheets integration were not run here. The live integration requires your own Google deployment and spreadsheet permissions.
