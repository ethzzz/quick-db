import { describe, expect, it } from 'vitest';
import { diffDatabaseSchemas } from './schemaDiff';
import {
  buildHtmlDictionary,
  buildMarkdownDictionary,
  buildTableSqlDumpBlock,
} from './docExporter';
import { buildErGraph, exportErDiagramSvg } from './erDiagram';
import { buildBatchUpdateColumnSql } from './sqlBuilder';
import type { TableSchema } from './types';

const userSchema: TableSchema = {
  database: 'dev_db',
  name: 'sys_user',
  engine: 'InnoDB',
  charset: 'utf8mb4',
  comment: '系统用户表',
  columns: [
    {
      key: 'u1',
      name: 'id',
      type: 'BIGINT',
      nullable: false,
      primaryKey: true,
      autoIncrement: true,
      unsigned: true,
      comment: '用户ID',
    },
    {
      key: 'u2',
      name: 'username',
      type: 'VARCHAR',
      length: '64',
      nullable: false,
      primaryKey: false,
      autoIncrement: false,
      unsigned: false,
      comment: '用户名',
    },
    {
      key: 'u3',
      name: 'status',
      type: 'TINYINT',
      nullable: false,
      primaryKey: false,
      autoIncrement: false,
      unsigned: true,
      defaultValue: '1',
    },
  ],
  indexes: [
    { key: 'ui1', name: 'uk_username', type: 'UNIQUE', columns: ['username'] },
  ],
};

const orderSchema: TableSchema = {
  database: 'dev_db',
  name: 'biz_order',
  engine: 'InnoDB',
  charset: 'utf8mb4',
  comment: '业务订单表',
  columns: [
    {
      key: 'o1',
      name: 'id',
      type: 'BIGINT',
      nullable: false,
      primaryKey: true,
      autoIncrement: true,
      unsigned: true,
    },
    {
      key: 'o2',
      name: 'user_id',
      type: 'BIGINT',
      nullable: false,
      primaryKey: false,
      autoIncrement: false,
      unsigned: true,
    },
    {
      key: 'o3',
      name: 'amount',
      type: 'DECIMAL',
      length: '12,2',
      nullable: false,
      primaryKey: false,
      autoIncrement: false,
      unsigned: false,
    },
  ],
  indexes: [],
};

describe('v1.5.0 power suite engines', () => {
  it('computes cross-database schema diff and generates sync SQL', () => {
    const targetUser: TableSchema = {
      ...userSchema,
      database: 'prod_db',
      columns: [userSchema.columns[0], userSchema.columns[1]], // missing `status`
      indexes: [],
    };
    const report = diffDatabaseSchemas(
      [userSchema, orderSchema],
      [targetUser],
      'prod_db',
      'mysql'
    );

    expect(report.summary.createCount).toBe(1);
    expect(report.summary.alterCount).toBe(1);
    expect(report.combinedSyncSql).toContain('CREATE TABLE `prod_db`.`biz_order`');
    expect(report.combinedSyncSql).toContain('ADD COLUMN `status`');
    expect(report.combinedSyncSql).toContain('ADD UNIQUE KEY `uk_username`');
  });

  it('builds Markdown, interactive HTML dictionary, and SQL dump blocks', () => {
    const md = buildMarkdownDictionary('dev_db', [userSchema, orderSchema], 'mysql');
    expect(md).toContain('# 数据库数据字典：dev_db');
    expect(md).toContain('| `username` | `VARCHAR(64)` |');

    const html = buildHtmlDictionary('dev_db', [userSchema], 'mysql');
    expect(html).toContain('<!DOCTYPE html>');
    expect(html).toContain('sys_user');
    expect(html).toContain('id="search"');

    const dump = buildTableSqlDumpBlock(
      userSchema,
      [{ id: 1, username: 'alice', status: 1 }],
      { includeDrop: true, includeDdl: true, includeData: true, dialect: 'mysql' }
    );
    expect(dump).toContain('DROP TABLE IF EXISTS `dev_db`.`sys_user`;');
    expect(dump).toContain('CREATE TABLE `dev_db`.`sys_user`');
    expect(dump).toContain("VALUES\n  (1, 'alice', 1);");
  });

  it('infers ER diagram relations from *_id conventions and exports valid SVG', () => {
    const graph = buildErGraph([userSchema, orderSchema], 'mysql');
    expect(graph.nodes).toHaveLength(2);
    expect(graph.edges).toHaveLength(1);
    expect(graph.edges[0].fromTable).toBe('biz_order');
    expect(graph.edges[0].toTable).toBe('sys_user');
    expect(graph.edges[0].source).toBe('inferred');

    const svg = exportErDiagramSvg(graph.nodes, graph.edges, false);
    expect(svg).toContain('<svg');
    expect(svg).toContain('biz_order');
    expect(svg).toContain('sys_user');
    expect(svg).toContain('stroke-dasharray="5 3"');
  });

  it('prioritizes real FK constraints as solid lines and deduplicates against *_id inference', () => {
    const orderWithRealFk: TableSchema = {
      ...orderSchema,
      foreignKeys: [
        {
          constraintName: 'fk_order_user',
          columnName: 'user_id',
          referencedTable: 'sys_user',
          referencedColumn: 'id',
        },
      ],
    };

    const graph = buildErGraph([userSchema, orderWithRealFk], 'mysql');
    expect(graph.edges).toHaveLength(1);
    expect(graph.edges[0].source).toBe('fk');
    expect(graph.edges[0].constraintName).toBe('fk_order_user');
    expect(graph.edges[0].toTable).toBe('sys_user');

    const svg = exportErDiagramSvg(graph.nodes, graph.edges, true);
    expect(svg).toContain('marker-end="url(#arrow-fk)"');
    expect(svg).toContain('真实外键约束 (FK)');
  });

  it('generates batch column update SQL with rollback hints for MySQL and PostgreSQL', () => {
    const rows = [
      { id: 1, username: 'a', status: 0 },
      { id: 2, username: 'b', status: 0 },
    ];
    const mysqlRes = buildBatchUpdateColumnSql(
      'dev_db',
      'sys_user',
      rows,
      userSchema.columns,
      'status',
      1,
      'mysql'
    );
    expect(mysqlRes.sql).toBe(
      'UPDATE `dev_db`.`sys_user`\nSET `status` = 1\nWHERE `id` IN (1, 2);'
    );
    expect(mysqlRes.rollbackHint).toContain('SET `status` = 0');

    const pgRes = buildBatchUpdateColumnSql(
      'pg_db',
      'sys_user',
      rows,
      userSchema.columns,
      'status',
      1,
      'postgres'
    );
    expect(pgRes.sql).toBe('UPDATE "sys_user"\nSET "status" = 1\nWHERE "id" IN (1, 2);');
  });
});
