import { describe, expect, it } from 'vitest';
import {
  buildAlterTableSql,
  buildCreateTableSql,
  buildDeleteRowsSql,
  buildInsertRowSql,
  buildUpdateRowSql,
  buildWhereClause,
} from './sqlBuilder';
import {
  buildBatchInsertSqlChunks,
  generateMockRows,
  inferMockRule,
} from './mockGenerator';
import type { ColumnDef, TableSchema } from './types';

describe('sqlBuilder', () => {
  const baseSchema: TableSchema = {
    database: 'app_db',
    name: 'users',
    engine: 'InnoDB',
    charset: 'utf8mb4',
    collation: 'utf8mb4_unicode_ci',
    comment: '用户表',
    columns: [
      {
        key: 'c1',
        originalName: 'id',
        name: 'id',
        type: 'BIGINT',
        nullable: false,
        primaryKey: true,
        autoIncrement: true,
        unsigned: true,
        comment: '主键',
      },
      {
        key: 'c2',
        originalName: 'username',
        name: 'username',
        type: 'VARCHAR',
        length: '64',
        nullable: false,
        primaryKey: false,
        autoIncrement: false,
        unsigned: false,
        comment: '用户名',
      },
    ],
    indexes: [
      {
        key: 'i1',
        originalName: 'uk_username',
        name: 'uk_username',
        type: 'UNIQUE',
        columns: ['username'],
      },
    ],
  };

  it('generates CREATE TABLE DDL with primary key, indexes, and rollback hint', () => {
    const ddl = buildCreateTableSql(baseSchema);
    expect(ddl.hasChanges).toBe(true);
    expect(ddl.sql).toContain('CREATE TABLE `app_db`.`users`');
    expect(ddl.sql).toContain('`id` BIGINT UNSIGNED NOT NULL AUTO_INCREMENT COMMENT \'主键\'');
    expect(ddl.sql).toContain('PRIMARY KEY (`id`)');
    expect(ddl.sql).toContain('UNIQUE KEY `uk_username` (`username`)');
    expect(ddl.rollbackHint).toBe('DROP TABLE IF EXISTS `app_db`.`users`;');
  });

  it('computes ALTER TABLE diff for add, rename, drop column and index change', () => {
    const nextSchema: TableSchema = {
      ...baseSchema,
      comment: '系统用户表',
      columns: [
        baseSchema.columns[0],
        {
          ...baseSchema.columns[1],
          name: 'user_name',
          length: '128',
        },
        {
          key: 'c3',
          name: 'phone',
          type: 'VARCHAR',
          length: '20',
          nullable: true,
          primaryKey: false,
          autoIncrement: false,
          unsigned: false,
          comment: '手机号',
        },
      ],
      indexes: [
        ...baseSchema.indexes,
        {
          key: 'i2',
          name: 'idx_phone',
          type: 'INDEX',
          columns: ['phone'],
        },
      ],
    };

    const ddl = buildAlterTableSql(baseSchema, nextSchema);
    expect(ddl.hasChanges).toBe(true);
    expect(ddl.sql).toContain('CHANGE COLUMN `username` `user_name` VARCHAR(128)');
    expect(ddl.sql).toContain('ADD COLUMN `phone` VARCHAR(20) NULL COMMENT \'手机号\' AFTER `user_name`');
    expect(ddl.sql).toContain('ADD KEY `idx_phone` (`phone`)');
    expect(ddl.sql).toContain("COMMENT='系统用户表'");
    expect(ddl.rollbackHint).toContain('DROP COLUMN `phone`');
  });

  it('builds WHERE clause, UPDATE row and DELETE rows SQL with rollback hints', () => {
    const where = buildWhereClause(
      [
        { id: '1', column: 'username', operator: 'LIKE', value: 'alice' },
        { id: '2', column: 'id', operator: 'IN', value: '1, 2, 3' },
      ],
      { username: 'VARCHAR', id: 'BIGINT' }
    );
    expect(where).toBe("WHERE `username` LIKE '%alice%' AND `id` IN (1, 2, 3)");

    const updateRes = buildUpdateRowSql(
      'app_db',
      'users',
      { id: 10, username: 'old' },
      { id: 10, username: 'new_name' },
      baseSchema.columns
    );
    expect(updateRes.hasChanges).toBe(true);
    expect(updateRes.sql).toContain("SET `username` = 'new_name'");
    expect(updateRes.sql).toContain('WHERE `id` = 10');
    expect(updateRes.rollbackHint).toContain("SET `username` = 'old'");

    const delRes = buildDeleteRowsSql(
      'app_db',
      'users',
      [{ id: 10, username: 'old' }],
      baseSchema.columns
    );
    expect(delRes.sql).toBe('DELETE FROM `app_db`.`users` WHERE `id` IN (10);');
    expect(delRes.rollbackHint).toContain('INSERT INTO `app_db`.`users`');

    const insRes = buildInsertRowSql(
      'app_db',
      'users',
      { username: "o'reilly" },
      baseSchema.columns
    );
    expect(insRes.sql).toContain("VALUES ('o\\'reilly')");
  });
});

describe('mockGenerator', () => {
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
      name: 'phone',
      type: 'VARCHAR',
      length: '20',
      nullable: false,
      primaryKey: false,
      autoIncrement: false,
      unsigned: false,
    },
    {
      key: '3',
      name: 'email',
      type: 'VARCHAR',
      length: '128',
      nullable: false,
      primaryKey: false,
      autoIncrement: false,
      unsigned: false,
    },
    {
      key: '4',
      name: 'order_no',
      type: 'VARCHAR',
      length: '64',
      nullable: false,
      primaryKey: false,
      autoIncrement: false,
      unsigned: false,
    },
  ];

  it('infers sensible rules from column names and generates chunked batch INSERT SQL', () => {
    const rules = columns.map(inferMockRule);
    expect(rules[0].ruleType).toBe('skip');
    expect(rules[1].ruleType).toBe('phone');
    expect(rules[2].ruleType).toBe('email');
    expect(rules[3].ruleType).toBe('sequence');

    const rows = generateMockRows(columns, rules, 5);
    expect(rows).toHaveLength(5);
    expect(rows[0]).not.toHaveProperty('id');
    expect(String(rows[0].phone)).toMatch(/^1\d{10}$/);
    expect(String(rows[0].email)).toContain('@');

    const chunks = buildBatchInsertSqlChunks('app_db', 'orders', columns, rows, 2);
    expect(chunks).toHaveLength(3);
    expect(chunks[0]).toContain('INSERT INTO `app_db`.`orders`');
  });
});
