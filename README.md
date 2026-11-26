# Ledgerly — PHP Transaction Tracker

A small PHP web app for recording payments and operating expenses, with a Google Sheets backend through Google Apps Script.

The interface opens as a spreadsheet-style register with column letters, numbered rows, a compact toolbar, and selectable cells. Use the **Transactions** and **Dashboard** tabs at the bottom to switch between records and income charts.

## Included features

- Add a transaction; edit an existing transaction and save the update.
- Select a cell to see its address and full value. Use arrow keys to move through the grid, or double-click / press Enter to open the transaction form at that field.
- Delete a transaction after confirming its description, date, and amount. This removes the record from the active storage and immediately refreshes dashboard totals.
- Date, transaction type, description, amount, and optional remarks.
- Four transaction types: **Downpayment**, **Partial payment**, **Final payment**, and **Operation expenses**.
- Dashboard for total payments received, expenses, and net income.
- Start/end date filters, transaction search, and transaction type filtering.
- A separate **Compute income** popup with an inclusive date range.
- Responsive layout for desktop and mobile.
- Local file storage for trying the PHP app before connecting your Google Sheet.
- Optional password sign-in in local mode; required in Google Sheets mode.

The calculation is:

```text
Payments received = Downpayment + Partial payment + Final payment
Net income        = Payments received − Operation expenses
```

Record each actual payment received, rather than the cumulative contract price. For example, a 2,000 downpayment plus a 3,000 final payment means 5,000 received. All amounts are entered as positive numbers; the transaction type determines whether they are income or expenses. This dashboard tracks cash received and spent.

## Update an existing installation

If your current version already has Delete, this spreadsheet interface update only requires replacing the app's `public/` folder, including its `assets/` folder. Reload the browser afterward; use Ctrl+F5 if it still shows the old design. Keep your existing `config.php` and `storage/` folder so your configuration and local transactions stay in place.

If upgrading from the first version without Delete, replace `src/` as well. For that upgrade in Google Sheets mode, also replace `Code.gs` in your existing Apps Script project, then choose **Deploy → Manage deployments → Edit → New version → Deploy**. Keep the same deployment URL, API key, spreadsheet, and script properties. The sheet columns have not changed. Existing delete-enabled Google Sheets deployments can keep their current script for this interface update.

To delete, use the trash button beside a transaction, review the confirmation, and choose **Delete transaction**. **Cancel** keeps the record. Deletion is permanent in the app; there is no undo button. If another session changed the record first, refresh and review its current details before trying again.

## 1. Run the PHP app locally

Requirements: **64-bit PHP 8.1 or newer**, JSON and sessions enabled, and writable `storage/` and PHP session directories. PHP's cURL extension is needed only for Google Sheets mode. No Composer, Node.js, database server, or build command is needed to run the app.

1. Extract the ZIP.
2. Open a terminal in the `transaction-tracker` folder.
3. Run:

   ```sh
   php -S 127.0.0.1:8000 -t public
   ```

4. Open <http://127.0.0.1:8000>.

The PHP app starts with an empty ledger. Add a transaction to begin. Local records are saved in `storage/transactions.json`, outside the web document root. PHP must have write permission to the storage folder.

On Windows, you can use the PHP executable from XAMPP, for example:

```powershell
C:\xampp\php\php.exe -S 127.0.0.1:8000 -t public
```

The included `Ledgerly_Preview.html` is a separate browser demo with clearly labeled example records. It can be opened directly, needs no PHP, and keeps demo changes only in that browser. It does not connect to Google Sheets or modify the PHP app's ledger.

### Use the spreadsheet interface

- **Add row** opens the transaction form. Double-clicking a blank cell also opens it.
- Click a transaction cell to select it. Its address (for example `C2`) and full value appear above the grid. The value bar is read-only; double-click the cell, press Enter/F2, or use **Edit** to make changes in the form.
- Arrow keys move the active cell. Home/End move to the first/last data column in the row.
- Use the row's pencil/trash buttons, or **Edit** / **Delete** in the toolbar, to act on the selected transaction. Delete/Backspace while focused in the grid opens the confirmation for the selected record.
- **Filters** shows or hides date and type controls. Search and type filtering narrow the grid; dashboard totals use all transaction types within the applied date range.
- The **Dashboard** tab contains payments received, expenses, net income, and charts. **Compute income** opens the independent date-range calculation popup.

Row numbers describe the current sorted and filtered view. Blank cells represent space for new entries; they are not saved transactions.

## 2. Connect your Google Sheet

### Prepare Google Apps Script

1. Create a new Google Sheet. Keep it private.
2. Copy the spreadsheet ID from its address:

   ```text
   https://docs.google.com/spreadsheets/d/SPREADSHEET_ID/edit
   ```

3. In the sheet, open **Extensions → Apps Script**.
4. Replace the contents of `Code.gs` with `apps-script/Code.gs` from this project.
5. In Apps Script, open **Project Settings → Script Properties** and add:

   | Property | Value |
   | --- | --- |
   | `SPREADSHEET_ID` | The spreadsheet ID from step 2 |
   | `API_KEY` | A random secret of at least 32 characters |
   | `SHEET_NAME` | `Transactions` |

   To generate a random secret locally:

   ```sh
   php -r "echo bin2hex(random_bytes(32)), PHP_EOL;"
   ```

6. Select `setupSheet` in the function selector and click **Run**. Authorize access to your sheet. This creates the headers and formatting in the managed `Transactions` tab. It refuses to overwrite a tab with unexpected headers.
7. Click **Deploy → New deployment**, choose **Web app**, then set:

   - **Execute as:** Me
   - **Who has access:** Anyone (including requests without Google sign-in)

   PHP authenticates its requests using your private API key. Financial data is never returned by the bridge without that key. The spreadsheet itself does not need public sharing. If your Workspace administrator disables anonymous web apps, this particular bridge needs an allowed Google account/deployment; local mode remains available.

8. Deploy and copy the web app URL ending in **`/exec`**. Do not use the `/dev` testing URL.

The optional `apps-script/appsscript.json` supplies the project timezone and spreadsheet scope. To use it, enable **Show "appsscript.json" manifest file in editor** in Project Settings, then paste its contents into the manifest.

### Configure PHP

Copy `config.example.php` to **`config.php`** in the project root, alongside this README. Set:

```php
'STORAGE_DRIVER' => 'google_sheets',
'APPS_SCRIPT_URL' => 'https://script.google.com/macros/s/YOUR_DEPLOYMENT_ID/exec',
'APPS_SCRIPT_API_KEY' => 'YOUR_SAME_RANDOM_SECRET_FROM_SCRIPT_PROPERTIES',
'APP_PASSWORD' => 'YOUR_OWN_PASSWORD_OF_AT_LEAST_12_CHARACTERS',
'APP_TIMEZONE' => 'Asia/Manila',
'APP_CURRENCY' => 'PHP',
```

Use the same key in PHP and Apps Script. Use a different secret for the sign-in password. Restart the PHP server if needed, then reload the page and sign in. The dashboard shows the active storage mode. Add one transaction and check that it appears in the sheet, then edit it in the app to confirm the update.

Switching the driver chooses a different ledger; it does **not** copy local records into Google Sheets. Avoid direct edits to IDs, timestamps, versions, headers, and formulas in the app-managed tab. Make changes through the app so validation and edit conflict checks apply. Refresh the app to see changes made in another browser.

Environment variables with the same names override values in `config.php`. A `.env` file is not loaded automatically.

## 3. Deploy to PHP hosting

Upload the project to PHP-capable hosting and set the website's **document root to `transaction-tracker/public`**. Keep `config.php`, `src`, `storage`, tests, and the Apps Script source outside the public web directory. Enable HTTPS and PHP sessions. Keep `storage/` writable even in Google Sheets mode, because it stores sign-in attempt limits. Set `APP_PASSWORD` before making either storage mode accessible to other people. The PHP built-in server command above is for local development.

Google Sheets mode requires outbound HTTPS access to `script.google.com` and `script.googleusercontent.com`, a functioning CA certificate bundle, and the PHP cURL extension. Do not turn off TLS certificate verification to resolve a hosting issue.

Back up your sheet, or the local `storage/transactions.json` file when using local mode. The app is designed as a small shared ledger with one shared sign-in password, rather than separate accounts and roles.

## Project files

```text
transaction-tracker/
  public/
    index.php          App interface
    api.php            PHP JSON endpoints
    assets/            Local CSS and JavaScript
  src/                 Configuration, validation, storage, and reporting
  apps-script/
    Code.gs            Authenticated Google Sheets bridge
    appsscript.json    Optional Apps Script manifest
  tests/               Calculation, persistence, and bridge checks
  config.example.php   Copy to config.php for custom settings
  Ledgerly_Preview.html  Standalone demo with example data
  README.md
```

Transactions have an ID, date, type, description, amount, remarks, creation/update timestamps, and an edit version. Amounts use two decimal places; totals are calculated in integer cents. Supported amounts are `0.01` to `999999999.99`, and supported dates start at `1900-01-01`. Date range boundaries are inclusive. Edit and delete operations use the record's ID and version; if another user updates the same transaction first, refresh before editing or deleting it.

## Troubleshooting

| Symptom | Check |
| --- | --- |
| `php` command not found | Install PHP or use your PHP executable's full path. |
| Page loads but transactions do not load | Serve the `public` folder through PHP; opening `index.php` as a local file cannot run the backend. |
| Local save fails | Give PHP write permission to the `storage` folder. |
| Google Sheets configuration error | Check `/exec` URL, API key, and password in `config.php`. |
| Bridge authentication error | Ensure `API_KEY` in Script Properties exactly matches `APPS_SCRIPT_API_KEY`. |
| Google sign-in page or non-JSON response | Deploy for **Anyone** and use the deployed `/exec` URL. |
| Sheet access error | Check `SPREADSHEET_ID`, authorize `setupSheet`, and confirm the deployment owner can edit the sheet. |
| New script changes do not appear | Use **Deploy → Manage deployments → Edit → New version → Deploy**. |
| Edit or delete conflict | Refresh the app and reopen the transaction to get its current version. |
| Delete works locally but fails with Google Sheets | Update `Code.gs` and deploy a new version of the existing Apps Script web app. |

## Checks

No testing tools are required to run the application. The included JavaScript checks use Node.js's built-in test runner; PHP checks run with PHP CLI. See `TESTING.md` for exact commands and what was verified in the build environment.

Official setup references: [Google Apps Script web apps](https://developers.google.com/apps-script/guides/web), [Apps Script deployments](https://developers.google.com/apps-script/concepts/deployments), and [PHP development server](https://www.php.net/manual/en/features.commandline.webserver.php).
