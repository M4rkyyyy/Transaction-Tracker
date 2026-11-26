<?php
declare(strict_types=1);

namespace Tracker;

interface Repository
{
    public function all(): array;
    public function create(array $transaction): array;
    public function update(array $transaction): array;
    public function delete(array $identity): string;
}
