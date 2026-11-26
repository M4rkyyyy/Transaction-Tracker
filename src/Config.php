<?php
declare(strict_types=1);

namespace Tracker;

final class Config
{
    public readonly string $driver;
    public readonly string $appsScriptUrl;
    public readonly string $appsScriptApiKey;
    public readonly string $password;
    public readonly string $timezone;
    public readonly string $currency;
    public readonly string $localDataFile;

    public function __construct(string $root)
    {
        if (PHP_INT_SIZE < 8) {
            throw new \RuntimeException('This application requires a 64-bit PHP runtime for exact money calculations.');
        }
        $file = $root . '/config.php';
        $settings = is_file($file) ? require $file : [];
        if (!is_array($settings)) {
            throw new \RuntimeException('config.php must return an array.');
        }
        $read = static function (string $env, mixed $fallback) use ($settings): string {
            $value = getenv($env);
            return (string) ($value !== false ? $value : ($settings[$env] ?? $fallback));
        };
        $this->driver = $read('STORAGE_DRIVER', 'local');
        $this->appsScriptUrl = trim($read('APPS_SCRIPT_URL', ''));
        $this->appsScriptApiKey = $read('APPS_SCRIPT_API_KEY', '');
        $this->password = $read('APP_PASSWORD', '');
        $this->timezone = $read('APP_TIMEZONE', 'Asia/Manila');
        $this->currency = strtoupper($read('APP_CURRENCY', 'PHP'));
        $this->localDataFile = $read('LOCAL_DATA_FILE', $root . '/storage/transactions.json');
        if (!in_array($this->driver, ['local', 'google_sheets'], true)) {
            throw new \RuntimeException('STORAGE_DRIVER must be local or google_sheets.');
        }
        if (!in_array($this->timezone, \DateTimeZone::listIdentifiers(), true)) {
            throw new \RuntimeException('APP_TIMEZONE must be a valid IANA time zone.');
        }
        if (!preg_match('/^[A-Z]{3}$/D', $this->currency)) {
            throw new \RuntimeException('APP_CURRENCY must be a three-letter currency code.');
        }
        if ($this->driver === 'google_sheets') {
            if (!preg_match('~^https://script\.google\.com/macros/s/[a-zA-Z0-9_-]+/exec$~D', $this->appsScriptUrl)) {
                throw new \RuntimeException('Set APPS_SCRIPT_URL to the deployed Apps Script /exec URL.');
            }
            if (strlen($this->appsScriptApiKey) < 32) {
                throw new \RuntimeException('Set APPS_SCRIPT_API_KEY to a shared secret of at least 32 characters.');
            }
            if (strlen($this->password) < 12) {
                throw new \RuntimeException('Set APP_PASSWORD to at least 12 characters before enabling Google Sheets.');
            }
        }
    }
}
