<?php
declare(strict_types=1);

namespace Tracker;

final class GoogleSheetsRepository implements Repository
{
    public function __construct(private readonly Config $config) {}

    public function all(): array
    {
        $data = $this->request('list');
        if (!is_array($data['transactions'] ?? null)) {
            throw new ApiException('Google Sheets returned an unexpected response.', 502);
        }
        return Transactions::sort(array_map([$this, 'readTransaction'], $data['transactions']));
    }

    public function create(array $transaction): array
    {
        return $this->mutation('create', $transaction);
    }

    public function update(array $transaction): array
    {
        return $this->mutation('update', $transaction);
    }

    public function delete(array $identity): string
    {
        $data = $this->request('delete', $identity);
        if (!is_string($data['deletedId'] ?? null) || $data['deletedId'] !== $identity['id']) {
            throw new ApiException('Google Sheets returned an unexpected deletion result. Refresh your transactions before retrying.', 502);
        }
        return $data['deletedId'];
    }

    private function mutation(string $action, array $transaction): array
    {
        $data = $this->request($action, $transaction);
        return $this->readTransaction($data['transaction'] ?? null);
    }

    private function readTransaction(mixed $record): array
    {
        if (!is_array($record)) {
            throw new ApiException('Google Sheets returned an invalid transaction.', 502);
        }
        try {
            $validated = Transactions::validate($record, true);
        } catch (ApiException $error) {
            throw new ApiException('A Google Sheets row contains invalid transaction data. Check the sheet before continuing.', 502);
        }
        foreach (['createdAt', 'updatedAt'] as $field) {
            if (!is_string($record[$field] ?? null)) {
                throw new ApiException('A Google Sheets row contains invalid transaction metadata.', 502);
            }
            $validated[$field] = $record[$field];
        }
        return $validated;
    }

    private function request(string $action, ?array $transaction = null): array
    {
        if (!function_exists('curl_init')) {
            throw new ApiException('Google Sheets requires the PHP cURL extension. Enable it on your server.', 503);
        }
        $payload = ['action' => $action, 'apiKey' => $this->config->appsScriptApiKey];
        if ($transaction !== null) {
            $payload['transaction'] = $transaction;
        }
        $handle = curl_init($this->config->appsScriptUrl);
        curl_setopt_array($handle, [
            CURLOPT_POST => true,
            CURLOPT_POSTFIELDS => json_encode($payload, JSON_THROW_ON_ERROR),
            CURLOPT_HTTPHEADER => ['Content-Type: application/json', 'Accept: application/json'],
            CURLOPT_RETURNTRANSFER => true,
            CURLOPT_FOLLOWLOCATION => true,
            CURLOPT_MAXREDIRS => 3,
            CURLOPT_PROTOCOLS => CURLPROTO_HTTPS,
            CURLOPT_REDIR_PROTOCOLS => CURLPROTO_HTTPS,
            CURLOPT_CONNECTTIMEOUT => 10,
            CURLOPT_TIMEOUT => 45,
            CURLOPT_USERAGENT => 'LedgerTransactionTracker/1.0',
        ]);
        $body = curl_exec($handle);
        $status = (int) curl_getinfo($handle, CURLINFO_RESPONSE_CODE);
        $networkError = curl_error($handle);
        curl_close($handle);
        if ($body === false || $status < 200 || $status >= 300) {
            error_log('Google Sheets bridge request failed: HTTP ' . $status . '; ' . $networkError);
            throw new ApiException('Google Sheets could not be reached. Check the deployment and try again. If you were saving a transaction, refresh before retrying.', 502);
        }
        try {
            $response = json_decode($body, true, 512, JSON_THROW_ON_ERROR);
        } catch (\JsonException $error) {
            throw new ApiException('Google Sheets did not return JSON. Check that the Apps Script web app is deployed with the correct access.', 502);
        }
        if (!is_array($response)) {
            throw new ApiException('Google Sheets returned an unexpected response.', 502);
        }
        if (($response['ok'] ?? null) !== true) {
            $code = $response['code'] ?? '';
            $httpStatus = match ($code) {
                'validation' => 422,
                'conflict' => 409,
                'not_found' => 404,
                default => 502,
            };
            // A bridge-authentication failure is a server setup issue, not a browser login failure.
            $message = $code === 'unauthorized'
                ? 'The Google Sheets API key was rejected. Check your server and Apps Script configuration.'
                : (is_string($response['error'] ?? null) ? $response['error'] : 'Google Sheets could not complete this request.');
            throw new ApiException($message, $httpStatus, is_array($response['errors'] ?? null) ? $response['errors'] : []);
        }
        if (!is_array($response['data'] ?? null)) {
            throw new ApiException('Google Sheets returned an unexpected response.', 502);
        }
        return $response['data'];
    }
}
