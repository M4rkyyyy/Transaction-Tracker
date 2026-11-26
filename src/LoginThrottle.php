<?php
declare(strict_types=1);

namespace Tracker;

/** Per-server-IP throttling survives new browser sessions. */
final class LoginThrottle
{
    public function __construct(private readonly string $directory)
    {
        if (!is_dir($directory) && !mkdir($directory, 0700, true) && !is_dir($directory)) {
            throw new \RuntimeException('The sign-in limit directory could not be created.');
        }
    }

    public function authenticate(string $expected, string $candidate, string $address): bool
    {
        // Use REMOTE_ADDR, never an untrusted X-Forwarded-For request header.
        $file = $this->directory . '/' . hash('sha256', $address) . '.json';
        $handle = fopen($file, 'c+');
        if ($handle === false) {
            throw new \RuntimeException('Sign-in rate limits could not be opened.');
        }
        if (!flock($handle, LOCK_EX)) {
            fclose($handle);
            throw new \RuntimeException('Sign-in rate limits could not be locked.');
        }
        @chmod($file, 0600);
        try {
            $contents = stream_get_contents($handle, 16384);
            if ($contents === false) {
                throw new \RuntimeException('Sign-in rate limits could not be read.');
            }
            $record = $contents === '' ? [] : json_decode($contents, true, 16, JSON_THROW_ON_ERROR);
            $now = time();
            if (!is_array($record)) {
                throw new \RuntimeException('Sign-in rate limits have an invalid format.');
            }
            $blockedUntil = (int) ($record['blockedUntil'] ?? 0);
            if ($blockedUntil > $now) {
                throw new ApiException('Too many sign-in attempts. Wait fifteen minutes and try again.', 429);
            }
            $windowStart = (int) ($record['windowStart'] ?? $now);
            $attempts = $windowStart <= $now - 900 ? 0 : (int) ($record['attempts'] ?? 0);
            if ($windowStart <= $now - 900) {
                $windowStart = $now;
            }
            $matches = hash_equals($expected, $candidate);
            if ($matches) {
                $record = ['windowStart' => $now, 'attempts' => 0, 'blockedUntil' => 0];
            } else {
                ++$attempts;
                $record = ['windowStart' => $windowStart, 'attempts' => $attempts, 'blockedUntil' => $attempts >= 10 ? $now + 900 : 0];
            }
            $serialized = json_encode($record, JSON_THROW_ON_ERROR);
            rewind($handle);
            if (!ftruncate($handle, 0) || fwrite($handle, $serialized) !== strlen($serialized) || !fflush($handle)) {
                throw new \RuntimeException('Sign-in rate limits could not be written.');
            }
            return $matches;
        } finally {
            flock($handle, LOCK_UN);
            fclose($handle);
        }
    }
}
