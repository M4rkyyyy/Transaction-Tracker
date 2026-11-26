<?php
declare(strict_types=1);

namespace Tracker;

final class LocalRepository implements Repository
{
    public function __construct(private readonly string $path)
    {
        $directory = dirname($path);
        if (!is_dir($directory) && !mkdir($directory, 0700, true) && !is_dir($directory)) {
            throw new \RuntimeException('The local storage directory could not be created.');
        }
    }

    public function all(): array
    {
        return $this->locked(false, static fn(array $transactions): array => Transactions::sort($transactions));
    }

    public function create(array $transaction): array
    {
        return $this->locked(true, static function (array &$transactions) use ($transaction): array {
            $timestamp = gmdate('Y-m-d\TH:i:s\Z');
            $transaction['id'] = bin2hex(random_bytes(16));
            $transaction['createdAt'] = $timestamp;
            $transaction['updatedAt'] = $timestamp;
            $transaction['version'] = 1;
            $transactions[] = $transaction;
            return $transaction;
        });
    }

    public function update(array $transaction): array
    {
        return $this->locked(true, static function (array &$transactions) use ($transaction): array {
            foreach ($transactions as $index => $existing) {
                if ($existing['id'] !== $transaction['id']) {
                    continue;
                }
                if (($existing['version'] ?? 1) !== $transaction['version']) {
                    throw new ApiException('This transaction changed in another session. Refresh and try again.', 409);
                }
                $transaction['createdAt'] = $existing['createdAt'];
                $transaction['updatedAt'] = gmdate('Y-m-d\TH:i:s\Z');
                $transaction['version'] = $existing['version'] + 1;
                $transactions[$index] = $transaction;
                return $transaction;
            }
            throw new ApiException('This transaction was not found. Refresh and try again.', 404);
        });
    }

    public function delete(array $identity): string
    {
        return $this->locked(true, static function (array &$transactions) use ($identity): string {
            foreach ($transactions as $index => $existing) {
                if ($existing['id'] !== $identity['id']) {
                    continue;
                }
                if (($existing['version'] ?? 1) !== $identity['version']) {
                    throw new ApiException('This transaction changed in another session. Refresh and try again.', 409);
                }
                unset($transactions[$index]);
                $transactions = array_values($transactions);
                return $identity['id'];
            }
            throw new ApiException('This transaction was not found. Refresh and try again.', 404);
        });
    }

    private function locked(bool $write, callable $callback): mixed
    {
        $lock = fopen($this->path . '.lock', 'c+');
        if ($lock === false || !flock($lock, $write ? LOCK_EX : LOCK_SH)) {
            throw new \RuntimeException('Local transaction storage could not be locked.');
        }
        @chmod($this->path . '.lock', 0600);
        try {
            $transactions = [];
            if (is_file($this->path)) {
                $json = file_get_contents($this->path);
                if ($json === false) {
                    throw new \RuntimeException('Local transactions could not be read.');
                }
                $document = json_decode($json, true, 512, JSON_THROW_ON_ERROR);
                if (!is_array($document) || ($document['schema'] ?? null) !== 1 || !is_array($document['transactions'] ?? null)) {
                    throw new \RuntimeException('The local transaction file has an invalid format.');
                }
                $transactions = $document['transactions'];
            }
            $result = $callback($transactions);
            if ($write) {
                $this->atomicWrite($transactions);
            }
            return $result;
        } finally {
            flock($lock, LOCK_UN);
            fclose($lock);
        }
    }

    private function atomicWrite(array $transactions): void
    {
        $temporary = tempnam(dirname($this->path), '.transactions-');
        if ($temporary === false) {
            throw new \RuntimeException('A temporary transaction file could not be created.');
        }
        try {
            $json = json_encode(['schema' => 1, 'transactions' => array_values($transactions)], JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR) . "\n";
            if (file_put_contents($temporary, $json) !== strlen($json)) {
                throw new \RuntimeException('Local transactions could not be written.');
            }
            @chmod($temporary, 0600);
            if (!rename($temporary, $this->path)) {
                throw new \RuntimeException('Local transactions could not be committed.');
            }
        } finally {
            if (is_file($temporary)) {
                unlink($temporary);
            }
        }
    }
}
