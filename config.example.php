<?php
declare(strict_types=1);

// Copy this file to config.php in the project root, outside public/.
// Environment variables with these names override the values below.
// The application does not load .env files automatically.
return [
    'STORAGE_DRIVER' => 'local', // local or google_sheets
    'APPS_SCRIPT_URL' => '', // https://script.google.com/macros/s/DEPLOYMENT_ID/exec
    'APPS_SCRIPT_API_KEY' => '', // Shared secret: at least 32 random characters.
    'APP_PASSWORD' => '', // At least 12 characters; required for google_sheets.
    'APP_TIMEZONE' => 'Asia/Manila',
    'APP_CURRENCY' => 'PHP',
    'LOCAL_DATA_FILE' => __DIR__ . '/storage/transactions.json',
];
