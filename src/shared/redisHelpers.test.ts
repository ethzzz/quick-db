import { describe, expect, it } from 'vitest';
import {
  buildRedisSetCommandPreview,
  formatTtl,
  generateRedisMockEntries,
  parseRedisCommandLine,
} from './redisHelpers';

describe('redisHelpers', () => {
  it('parses Redis CLI command lines with quotes and escapes', () => {
    expect(parseRedisCommandLine('SET user:1 "hello world" EX 60')).toEqual([
      'SET',
      'user:1',
      'hello world',
      'EX',
      '60',
    ]);
    expect(parseRedisCommandLine("HSET 'profile:2' bio 'line 1'")).toEqual([
      'HSET',
      'profile:2',
      'bio',
      'line 1',
    ]);
  });

  it('builds readable command previews for string and hash keys', () => {
    const strCmd = buildRedisSetCommandPreview({
      db: 0,
      key: 'session:100',
      type: 'string',
      ttl: 300,
      stringValue: '{"ok":true}',
    });
    expect(strCmd).toContain('SELECT 0');
    expect(strCmd).toContain('SET session:100 "{\\"ok\\":true}" EX 300');

    const hashCmd = buildRedisSetCommandPreview({
      db: 2,
      key: 'user:1',
      type: 'hash',
      overwrite: true,
      ttl: 60,
      hashValue: { name: 'Alice', role: 'admin' },
    });
    expect(hashCmd).toContain('DEL user:1');
    expect(hashCmd).toContain('HSET user:1 name Alice role admin');
    expect(hashCmd).toContain('EXPIRE user:1 60');
  });

  it('generates batch mock entries for string, hash, and zset with TTL jitter', () => {
    const entries = generateRedisMockEntries({
      keyPrefix: 'cache:user:',
      keyPattern: 'seq',
      startSeq: 100,
      type: 'hash',
      count: 3,
      valueTemplate: 'json_user',
      ttlMode: 'random',
      ttlMin: 60,
      ttlMax: 120,
      hashFields: [
        { field: 'name', rule: 'cn_name' },
        { field: 'phone', rule: 'phone' },
      ],
    });
    expect(entries).toHaveLength(3);
    expect(entries[0].key).toBe('cache:user:100');
    expect(entries[0].ttl).toBeGreaterThanOrEqual(60);
    expect(entries[0].ttl).toBeLessThanOrEqual(120);
    expect(entries[0].hashValue?.phone).toMatch(/^1\d{10}$/);
  });

  it('formats TTL cleanly', () => {
    expect(formatTtl(-1)).toBe('永不过期');
    expect(formatTtl(45)).toBe('45s');
    expect(formatTtl(3660)).toBe('1h 1m');
  });
});
