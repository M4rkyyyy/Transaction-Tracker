<?php
declare(strict_types=1);

require dirname(__DIR__) . '/src/bootstrap.php';

use Tracker\ApiException;
use Tracker\LocalRepository;
use Tracker\LoginThrottle;
use Tracker\Transactions;

// Run: php tests/php-backend.php
// Uses its own temporary directory; never opens real application records.
$directory = sys_get_temp_dir() . '/tracker-test-' . bin2hex(random_bytes(8));
mkdir($directory, 0700);
$checks = 0;

function check(bool $condition, string $message): void
{
    global $checks;
    ++$checks;
    if (!$condition) {
        throw new \RuntimeException($message);
    }
}

function rejected(callable $callback, int $status): void
{
    try {
        $callback();
    } catch (ApiException $error) {
        check($error->status === $status, 'Unexpected error status.');
        return;
    }
    throw new \RuntimeException('Expected a rejected request.');
}

try {
    $store = new LocalRepository($directory . '/transactions.json');
    check($store->all() === [], 'A fresh store must be empty.');
    check(Transactions::amountToCents('0.10') + Transactions::amountToCents('0.20') === 30, 'Money must sum exactly.');
    check(Transactions::amountToCents('0001.20') === 120, 'Leading-zero amount normalization failed.');
    check(Transactions::decimal(-123) === '-1.23', 'Negative net income formatting failed.');
    check(Transactions::validDate('2024-02-29'), 'Leap date must be accepted.');
    check(!Transactions::validDate('2025-02-29'), 'Invalid leap date must be rejected.');
    foreach (['0', '-1.00', '1.001', '1,000', '1000000000.00', '1e3'] as $amount) {
        rejected(static fn() => Transactions::amountToCents($amount), 422);
    }
    $input = ['date' => '2026-11-01', 'type' => 'downpayment', 'description' => 'Deposit', 'amount' => '100.10', 'remarks' => ''];
    $created = $store->create(Transactions::validate($input));
    check($created['version'] === 1 && $created['amount'] === '100.10', 'Create failed.');
    $expense = $input;
    $expense['date'] = '2026-11-30';
    $expense['type'] = 'operation_expenses';
    $expense['amount'] = '150.20';
    $expense['description'] = '=SUM(A1:A2)';
    $savedExpense = $store->create(Transactions::validate($expense));
    $outside = $input;
    $outside['date'] = '2026-12-01';
    $outside['amount'] = '999.99';
    $savedOutside = $store->create(Transactions::validate($outside));
    $report = Transactions::report($store->all(), '2026-11-01', '2026-11-30');
    check($report['summary'] === ['received' => '100.10', 'expenses' => '150.20', 'net' => '-50.10', 'count' => 2], 'Date bounds, expense subtraction, or money precision failed.');
    $empty = Transactions::report($store->all(), '2026-10-01', '2026-10-31');
    check($empty['summary']['net'] === '0.00' && $empty['summary']['count'] === 0, 'Empty report failed.');
    rejected(static fn() => Transactions::report([], '2026-12-02', '2026-12-01'), 422);
    $changed = $created;
    $changed['description'] = 'Updated deposit';
    $changed['amount'] = '200.00';
    $updated = $store->update(Transactions::validate($changed, true));
    check($updated['version'] === 2 && $updated['createdAt'] === $created['createdAt'], 'Update metadata failed.');
    rejected(static fn() => $store->update(Transactions::validate($created, true)), 409);
    $missing = $created;
    $missing['id'] = str_repeat('f', 32);
    rejected(static fn() => $store->update(Transactions::validate($missing, true)), 404);
    $unicode = $input;
    $unicode['description'] = str_repeat('é', 500);
    check(Transactions::validate($unicode)['description'] === $unicode['description'], 'Unicode length must use characters.');
    $unicode['description'] .= 'x';
    rejected(static fn() => Transactions::validate($unicode), 422);
    $reload = new LocalRepository($directory . '/transactions.json');
    check(count($reload->all()) === 3, 'Persistence failed.');
    $found = array_values(array_filter($reload->all(), static fn(array $row): bool => $row['id'] === $created['id']));
    check($found[0]['amount'] === '200.00', 'Saved update was lost.');

    check(Transactions::validateIdentity($updated) === ['id' => $updated['id'], 'version' => 2], 'Identity validation must return only ID and version.');
    foreach ([
        [],
        ['id' => 'short', 'version' => 1],
        ['id' => $updated['id'], 'version' => '2'],
        ['id' => $updated['id'], 'version' => 0],
        ['id' => $updated['id'], 'version' => -1],
        ['id' => $updated['id'], 'version' => []],
    ] as $invalidIdentity) {
        rejected(static fn() => Transactions::validateIdentity($invalidIdentity), 422);
    }
    $beforeRejectedDelete = file_get_contents($directory . '/transactions.json');
    rejected(static fn() => $store->delete(Transactions::validateIdentity($created)), 409);
    check(file_get_contents($directory . '/transactions.json') === $beforeRejectedDelete, 'A stale deletion must not alter any saved row.');
    rejected(static fn() => $store->delete(Transactions::validateIdentity($missing)), 404);
    check(file_get_contents($directory . '/transactions.json') === $beforeRejectedDelete, 'A missing deletion must not alter any saved row.');

    $otherRows = array_values(array_filter($store->all(), static fn(array $row): bool => $row['id'] !== $updated['id']));
    $deletedId = $store->delete(Transactions::validateIdentity($updated));
    check($deletedId === $updated['id'], 'Delete must return the matching ID.');
    check($store->all() === $otherRows, 'Deleting an income row must preserve every other row.');
    $afterIncomeDelete = Transactions::report($store->all(), '2026-11-01', '2026-11-30');
    check($afterIncomeDelete['summary'] === ['received' => '0.00', 'expenses' => '150.20', 'net' => '-150.20', 'count' => 1], 'Deleting income must update report totals.');
    $afterReload = new LocalRepository($directory . '/transactions.json');
    check($afterReload->all() === $otherRows, 'Income deletion must persist across reloads.');
    $beforeRepeatedDelete = file_get_contents($directory . '/transactions.json');
    rejected(static fn() => $afterReload->delete(Transactions::validateIdentity($updated)), 404);
    check(file_get_contents($directory . '/transactions.json') === $beforeRepeatedDelete, 'A repeated deletion must preserve remaining records.');

    check($afterReload->delete(Transactions::validateIdentity($savedExpense)) === $savedExpense['id'], 'Expense deletion failed.');
    $afterExpenseDelete = Transactions::report($afterReload->all(), '2026-11-01', '2026-11-30');
    check($afterExpenseDelete['summary'] === ['received' => '0.00', 'expenses' => '0.00', 'net' => '0.00', 'count' => 0], 'Deleting expenses must update report totals.');
    check($afterReload->all() === [$savedOutside], 'Deleting expenses must preserve income outside the selected dates.');
    check((new LocalRepository($directory . '/transactions.json'))->all() === [$savedOutside], 'Expense deletion must persist across reloads.');
    $afterReload->delete(Transactions::validateIdentity($savedOutside));
    check($afterReload->all() === [], 'Deleting the final transaction must leave an empty store.');
    check((new LocalRepository($directory . '/transactions.json'))->all() === [], 'An empty store must persist.');
    $emptyStoreBytes = file_get_contents($directory . '/transactions.json');
    rejected(static fn() => $afterReload->delete(Transactions::validateIdentity($savedOutside)), 404);
    check(file_get_contents($directory . '/transactions.json') === $emptyStoreBytes, 'Deleting from an empty store must preserve it.');

    $throttle = new LoginThrottle($directory . '/login-limits');
    for ($attempt = 0; $attempt < 10; ++$attempt) {
        check(!$throttle->authenticate('correct-password', 'wrong', '192.0.2.10'), 'Incorrect password must fail.');
    }
    $anotherSession = new LoginThrottle($directory . '/login-limits');
    rejected(static fn() => $anotherSession->authenticate('correct-password', 'correct-password', '192.0.2.10'), 429);
    check($anotherSession->authenticate('correct-password', 'correct-password', '192.0.2.11'), 'Independent addresses must not share rate limits.');
    echo "PASS: {$checks} backend checks.\n";
} finally {
    if (is_dir($directory . '/login-limits')) {
        foreach (glob($directory . '/login-limits/*') ?: [] as $file) {
            unlink($file);
        }
        rmdir($directory . '/login-limits');
    }
    foreach (glob($directory . '/*') ?: [] as $file) {
        unlink($file);
    }
    rmdir($directory);
}
