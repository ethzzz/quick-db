import { describe, expect, it } from 'vitest';
import {
  buildCsvExport,
  buildInsertSqlExport,
  buildRedisPrefixTree,
} from './exportHelpers';
import type { ColumnDef, RedisKeySummary } from './types';

describe('exportHelpers', () => {
  const columns: ColumnDef[] = [
    {
      key: '1',
      name: 'id',
      type: 'BIGINT',
      nullable: false,
      primaryKey: true,
      autoIncrement: true,
      unsigned: true,
    },
    {
      key: '2',
      name: 'note',
      type: 'VARCHAR',
      length: '64',
      nullable: true,
      primaryKey: false,
      autoIncrement: false,
      unsigned: false,
    },
  ];

  it('builds UTF-8 BOM CSV with proper quote escaping', () => {
    const csv = buildCsvExport(['id', 'note'], [
      { id: 1, note: 'hello, "world"' },
      { id: 2, note: null },
    ]);
    expect(csv.startsWith('\uFEFF')).toBe(true);
    expect(csv).toContain('1,"hello, ""world"""');
    expect(csv).toContain('2,');
  });

  it('builds INSERT SQL export statements', () => {
    const sql = buildInsertSqlExport('app', 'users', columns, [
      { id: 1, note: '测试' },
    ]);
    expect(sql).toContain("INSERT INTO `app`.`users` (`id`, `note`) VALUES (1, '测试');");
  });

  it('builds hierarchical Redis prefix tree with folder key counts', () => {
    const keys: RedisKeySummary[] = [
      { key: 'test:user:1001', type: 'hash', ttl: 60, size: 4 },
      { key: 'test:user:1002', type: 'hash', ttl: -1, size: 4 },
      { key: 'test:order:1', type: 'string', ttl: 120, size: 20 },
      { key: 'plain_key', type: 'string', ttl: -1, size: 5 },
    ];
    const tree = buildRedisPrefixTree(keys, ':');
    expect(tree).toHaveLength(2);
    expect(tree[0].isFolder).toBe(true);
    if (tree[0].isFolder) {
      expect(tree[0].label).toBe('test');
      expect(tree[0].keyCount).toBe(3);
      expect(tree[0].children).toHaveLength(2);
    }
    expect(tree[1].isFolder).toBe(false);
  });
});
