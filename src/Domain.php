<?php
declare(strict_types=1);

namespace Tracker;

final class ApiException extends \RuntimeException
{
    public function __construct(string $message, public readonly int $status = 400, public readonly array $errors = [])
    {
        parent::__construct($message);
    }
}

final class Transactions
{
    public const TYPES = ['downpayment', 'partial_payment', 'final_payment', 'operation_expenses'];
    public const MAX_AMOUNT_CENTS = 99999999999;

    public static function validDate(mixed $value): bool
    {
        if (!is_string($value) || !preg_match('/^\d{4}-\d{2}-\d{2}$/D', $value)) {
            return false;
        }
        [$year, $month, $day] = array_map('intval', explode('-', $value));
        return $year >= 1900 && $year <= 9999 && checkdate($month, $day, $year);
    }

    public static function amountToCents(mixed $value): int
    {
        if (!is_string($value) && !is_int($value) && !is_float($value)) {
            throw new ApiException('Enter a valid amount.', 422, ['amount' => 'Enter a positive amount with up to two decimal places.']);
        }
        $amount = trim((string) $value);
        if (!preg_match('/^\d{1,9}(?:\.\d{1,2})?$/D', $amount)) {
            throw new ApiException('Enter a valid amount.', 422, ['amount' => 'Use a positive amount up to 999,999,999.99 with up to two decimal places.']);
        }
        $parts = explode('.', $amount, 2);
        $cents = ((int) $parts[0] * 100) + (int) str_pad($parts[1] ?? '', 2, '0');
        if ($cents <= 0 || $cents > self::MAX_AMOUNT_CENTS) {
            throw new ApiException('Enter a valid amount.', 422, ['amount' => 'Amount must be greater than zero and no more than 999,999,999.99.']);
        }
        return $cents;
    }

    public static function decimal(int $cents): string
    {
        $sign = $cents < 0 ? '-' : '';
        $absolute = abs($cents);
        return $sign . intdiv($absolute, 100) . '.' . str_pad((string) ($absolute % 100), 2, '0', STR_PAD_LEFT);
    }

    public static function validate(array $input, bool $updating = false): array
    {
        $errors = [];
        if (!self::validDate($input['date'] ?? null)) {
            $errors['date'] = 'Choose a valid date from 1900 onward.';
        }
        if (!is_string($input['type'] ?? null) || !in_array($input['type'], self::TYPES, true)) {
            $errors['type'] = 'Choose one of the four transaction types.';
        }
        $description = is_string($input['description'] ?? null) ? trim($input['description']) : '';
        if ($description === '' || self::textLength($description) > 500) {
            $errors['description'] = 'Enter a description of up to 500 characters.';
        }
        $remarks = is_string($input['remarks'] ?? '') ? trim($input['remarks'] ?? '') : '';
        if (isset($input['remarks']) && !is_string($input['remarks'])) {
            $errors['remarks'] = 'Remarks must be text.';
        } elseif (self::textLength($remarks) > 2000) {
            $errors['remarks'] = 'Keep remarks within 2,000 characters.';
        }
        try {
            $cents = self::amountToCents($input['amount'] ?? null);
        } catch (ApiException $error) {
            $errors = array_merge($errors, $error->errors);
        }
        $identity = [];
        if ($updating) {
            try {
                $identity = self::validateIdentity($input);
            } catch (ApiException $error) {
                $errors = array_merge($errors, $error->errors);
            }
        }
        if ($errors) {
            throw new ApiException('Please check the highlighted fields.', 422, $errors);
        }
        $transaction = [
            'date' => $input['date'],
            'type' => $input['type'],
            'description' => $description,
            'amount' => self::decimal($cents),
            'remarks' => $remarks,
        ];
        return array_merge($transaction, $identity);
    }

    public static function validateIdentity(array $input): array
    {
        $errors = [];
        if (!is_string($input['id'] ?? null) || !preg_match('/^[a-zA-Z0-9_-]{16,100}$/D', $input['id'])) {
            $errors['id'] = 'This transaction identifier is invalid.';
        }
        if (!is_int($input['version'] ?? null) || $input['version'] < 1) {
            $errors['version'] = 'Refresh the transaction before changing it.';
        }
        if ($errors) {
            throw new ApiException('Please check the transaction details.', 422, $errors);
        }
        return ['id' => $input['id'], 'version' => $input['version']];
    }

    private static function textLength(string $value): int
    {
        return preg_match_all('/./us', $value) ?: 0;
    }

    public static function sort(array $transactions): array
    {
        usort($transactions, static fn(array $a, array $b): int =>
            strcmp($b['date'], $a['date']) ?: strcmp($b['createdAt'] ?? '', $a['createdAt'] ?? '') ?: strcmp($b['id'], $a['id'])
        );
        return $transactions;
    }

    public static function report(array $transactions, string $start, string $end): array
    {
        $errors = [];
        if (!self::validDate($start)) {
            $errors['start'] = 'Choose a valid start date.';
        }
        if (!self::validDate($end)) {
            $errors['end'] = 'Choose a valid end date.';
        }
        if (!$errors && $start > $end) {
            $errors['end'] = 'End date must be on or after the start date.';
        }
        if ($errors) {
            throw new ApiException('Check your date range.', 422, $errors);
        }
        $selected = [];
        $received = 0;
        $expenses = 0;
        foreach ($transactions as $transaction) {
            if ($transaction['date'] < $start || $transaction['date'] > $end) {
                continue;
            }
            $selected[] = $transaction;
            $cents = self::amountToCents($transaction['amount']);
            if ($transaction['type'] === 'operation_expenses') {
                $expenses += $cents;
            } else {
                $received += $cents;
            }
        }
        return [
            'start' => $start,
            'end' => $end,
            'summary' => [
                'received' => self::decimal($received),
                'expenses' => self::decimal($expenses),
                'net' => self::decimal($received - $expenses),
                'count' => count($selected),
            ],
            'transactions' => self::sort($selected),
        ];
    }
}
