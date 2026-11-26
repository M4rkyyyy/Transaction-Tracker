<?php
declare(strict_types=1);

use Tracker\ApiException;
use Tracker\Config;
use Tracker\GoogleSheetsRepository;
use Tracker\LocalRepository;
use Tracker\LoginThrottle;
use Tracker\Repository;
use Tracker\Transactions;

require_once dirname(__DIR__) . '/src/bootstrap.php';

ini_set('display_errors', '0');
header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store, private');
header('X-Content-Type-Options: nosniff');
header('Referrer-Policy: same-origin');

function respond(array $payload, int $status = 200): never
{
    http_response_code($status);
    echo json_encode($payload, JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR);
    exit;
}

function signedIn(Config $config): bool
{
    if ($config->password === '') {
        return true;
    }
    return isset($_SESSION['authSignature'], $_SESSION['signedInAt'])
        && is_string($_SESSION['authSignature'])
        && hash_equals(hash('sha256', $config->password), $_SESSION['authSignature'])
        && is_int($_SESSION['signedInAt'])
        && $_SESSION['signedInAt'] > time() - 28800;
}

function requireSignIn(Config $config): void
{
    if (!signedIn($config)) {
        throw new ApiException('Please sign in to continue.', 401);
    }
}

function repository(Config $config): Repository
{
    return $config->driver === 'google_sheets'
        ? new GoogleSheetsRepository($config)
        : new LocalRepository($config->localDataFile);
}

try {
    $config = new Config(dirname(__DIR__));
    date_default_timezone_set($config->timezone);
    $secure = (!empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off') || (int) ($_SERVER['SERVER_PORT'] ?? 0) === 443;
    ini_set('session.use_strict_mode', '1');
    ini_set('session.use_only_cookies', '1');
    session_name('ledger_tracker');
    session_set_cookie_params([
        'lifetime' => 0,
        'path' => '/',
        'secure' => $secure,
        'httponly' => true,
        'samesite' => 'Strict',
    ]);
    if (!session_start()) {
        throw new \RuntimeException('The PHP session could not be started.');
    }
    if (!isset($_SESSION['csrfToken']) || !is_string($_SESSION['csrfToken'])) {
        $_SESSION['csrfToken'] = bin2hex(random_bytes(32));
    }
    $method = $_SERVER['REQUEST_METHOD'] ?? 'GET';
    if ($method === 'GET') {
        $action = $_GET['action'] ?? 'bootstrap';
        if ($action === 'bootstrap') {
            $authenticated = signedIn($config);
            $data = [
                'csrfToken' => $_SESSION['csrfToken'],
                'authenticated' => $authenticated,
                'requiresLogin' => $config->password !== '',
                'storageMode' => $config->driver,
                'currency' => $config->currency,
                'today' => date('Y-m-d'),
                'transactions' => [],
            ];
            session_write_close();
            if ($authenticated) {
                $data['transactions'] = repository($config)->all();
            }
            respond(['ok' => true, 'data' => $data]);
        }
        if ($action === 'report') {
            requireSignIn($config);
            $start = is_string($_GET['start'] ?? null) ? $_GET['start'] : '';
            $end = is_string($_GET['end'] ?? null) ? $_GET['end'] : '';
            Transactions::report([], $start, $end); // Validate before contacting the sheet.
            session_write_close();
            respond(['ok' => true, 'data' => Transactions::report(repository($config)->all(), $start, $end)]);
        }
        throw new ApiException('Unknown API action.', 404);
    }
    if ($method !== 'POST') {
        header('Allow: GET, POST');
        throw new ApiException('Use GET or POST for this endpoint.', 405);
    }
    $contentType = explode(';', $_SERVER['CONTENT_TYPE'] ?? '')[0];
    if (strtolower(trim($contentType)) !== 'application/json') {
        throw new ApiException('Send requests as application/json.', 415);
    }
    if ((int) ($_SERVER['CONTENT_LENGTH'] ?? 0) > 65536) {
        throw new ApiException('This request is too large.', 413);
    }
    $body = file_get_contents('php://input', false, null, 0, 65537);
    if ($body === false || strlen($body) > 65536) {
        throw new ApiException('This request is too large.', 413);
    }
    try {
        $input = json_decode($body, true, 32, JSON_THROW_ON_ERROR);
    } catch (\JsonException $error) {
        throw new ApiException('The request contains invalid JSON.', 400);
    }
    if (!is_array($input) || !is_string($input['action'] ?? null)) {
        throw new ApiException('Choose an API action.', 400);
    }
    if (!is_string($input['csrfToken'] ?? null) || !hash_equals($_SESSION['csrfToken'], $input['csrfToken'])) {
        throw new ApiException('Your session expired. Refresh this page and try again.', 403);
    }
    $action = $input['action'];
    if ($action === 'login') {
        $password = is_string($input['password'] ?? null) ? $input['password'] : '';
        if ($config->password !== '' && !(new LoginThrottle(dirname(__DIR__) . '/storage/login-limits'))->authenticate($config->password, $password, $_SERVER['REMOTE_ADDR'] ?? 'unknown')) {
            throw new ApiException('That password is incorrect.', 401, ['password' => 'Check your password and try again.']);
        }
        session_regenerate_id(true);
        $_SESSION['authSignature'] = hash('sha256', $config->password);
        $_SESSION['signedInAt'] = time();
        $_SESSION['csrfToken'] = bin2hex(random_bytes(32));
        respond(['ok' => true, 'data' => ['authenticated' => true, 'csrfToken' => $_SESSION['csrfToken']]]);
    }
    if ($action === 'logout') {
        unset($_SESSION['authSignature'], $_SESSION['signedInAt']);
        session_regenerate_id(true);
        $_SESSION['csrfToken'] = bin2hex(random_bytes(32));
        respond(['ok' => true, 'data' => ['authenticated' => false, 'csrfToken' => $_SESSION['csrfToken']]]);
    }
    requireSignIn($config);
    if (!in_array($action, ['create', 'update', 'delete'], true)) {
        throw new ApiException('Unknown API action.', 404);
    }
    if (!is_array($input['transaction'] ?? null)) {
        throw new ApiException('Transaction details are required.', 422);
    }
    $transaction = $action === 'delete'
        ? Transactions::validateIdentity($input['transaction'])
        : Transactions::validate($input['transaction'], $action === 'update');
    session_write_close();
    $store = repository($config);
    if ($action === 'delete') {
        respond(['ok' => true, 'data' => ['deletedId' => $store->delete($transaction)]]);
    }
    $saved = $action === 'create' ? $store->create($transaction) : $store->update($transaction);
    respond(['ok' => true, 'data' => ['transaction' => $saved]], $action === 'create' ? 201 : 200);
} catch (ApiException $error) {
    respond(['ok' => false, 'error' => $error->getMessage(), 'errors' => (object) $error->errors], $error->status);
} catch (\Throwable $error) {
    error_log('Transaction tracker: ' . $error->getMessage());
    respond(['ok' => false, 'error' => 'The tracker could not complete this request. Check your server configuration and error log.'], 500);
}
