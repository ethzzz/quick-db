import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import {
  buildAlterTableSql,
  buildBatchUpdateColumnSql,
  buildCreateTableSql,
  buildDeleteRowsSql,
  buildUpdateRowSql,
  splitSqlStatements,
} from './sqlBuilder';
import { buildErGraph } from './erDiagram';
import { inferMockRule } from './mockGenerator';
import type { ConnectionProfile, TableSchema } from './types';
import { SqliteAdapter } from '../main/adapters/sqliteAdapter';

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'quickdb-sqlite-test-'));
const dbFile = path.join(tempDir, 'demo.db');

const profile: ConnectionProfile = {
  id: 'test-sqlite-1',
  name: 'demo.db',
  type: 'sqlite',
  env: 'local',
  host: 'local',
  port: 0,
  username: '',
  password: '',
  database: 'main',
  filePath: dbFile,
  createdAt: new Date().toISOString(),
  updatedAt: new Date().toISOString(),
};

const adapter = new SqliteAdapter();

afterAll(async () => {
  await adapter.disconnectAll();
  fs.rmSync(tempDir, { recursive: true, force: true });
});

describe('SQLite SQL dialect & SqliteAdapter end-to-end', () => {
  it('generates valid SQLite CREATE TABLE with inline INTEGER PRIMARY KEY AUTOINCREMENT and indexes', () => {
    const schema: TableSchema = {
      database: 'main',
      name: 'users',
      engine: 'SQLite',
      charset: 'UTF-8',
      comment: '',
      columns: [
        {
          key: 'c1',
          name: 'id',
          type: 'BIGINT',
          nullable: false,
          primaryKey: true,
          autoIncrement: true,
          unsigned: false,
        },
        {
          key: 'c2',
          name: 'username',
          type: 'VARCHAR',
          length: '64',
          nullable: false,
          primaryKey: false,
          autoIncrement: false,
          unsigned: false,
        },
        {
          key: 'c3',
          name: 'created_at',
          type: 'TEXT',
          nullable: false,
          primaryKey: false,
          autoIncrement: false,
          unsigned: false,
          defaultValue: 'CURRENT_TIMESTAMP',
          defaultExpression: true,
        },
      ],
      indexes: [
        { key: 'i1', name: 'uk_users_username', type: 'UNIQUE', columns: ['username'] },
      ],
    };

    const ddl = buildCreateTableSql(schema, 'sqlite');
    expect(ddl.hasChanges).toBe(true);
    expect(ddl.sql).toContain('"id" INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL');
    expect(ddl.sql).not.toContain('PRIMARY KEY ("id")');
    expect(ddl.sql).toContain('CREATE UNIQUE INDEX "uk_users_username" ON "users" ("username");');
  });

  it('uses rowid for PK-less SQLite UPDATE / DELETE / Batch Update and splits multi-statement scripts', () => {
    const cols = [
      {
        key: 'a',
        name: 'tag',
        type: 'TEXT',
        nullable: false,
        primaryKey: false,
        autoIncrement: false,
        unsigned: false,
      },
    ];
    const upd = buildUpdateRowSql('main', 'tags', { tag: 'old' }, { tag: 'new' }, cols, 'sqlite');
    expect(upd.sql).toContain('WHERE rowid = (SELECT rowid FROM "tags"');
    expect(upd.sql).not.toContain('LIMIT 1;');

    const del = buildDeleteRowsSql('main', 'tags', [{ tag: 'old' }], cols, 'sqlite');
    expect(del.sql).toContain('WHERE rowid = (SELECT rowid FROM "tags"');

    const batch = buildBatchUpdateColumnSql('main', 'tags', [{ tag: 'old' }], cols, 'tag', 'v2', 'sqlite');
    expect(batch.sql).toContain('WHERE rowid = (SELECT rowid FROM "tags"');

    const stmts = splitSqlStatements(`
      -- comment with ; semicolon
      INSERT INTO "t" VALUES ('hello;world');
      /* block ; comment */
      SELECT * FROM "t";
    `);
    expect(stmts).toHaveLength(2);
    expect(stmts[0]).toContain("'hello;world'");
  });

  it('executes real SQLite lifecycle: connect, DDL, real FKs, ER graph, mock insert, filter query, and transactional table rebuild', async () => {
    const testRes = await adapter.testConnection(profile);
    expect(testRes.ok).toBe(true);
    expect(testRes.serverVersion).toContain('SQLite');

    // Create parent + child tables with real foreign key & index
    await adapter.executeSql(
      profile,
      `
      CREATE TABLE "users" (
        "id" INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL,
        "username" TEXT NOT NULL,
        "status" INTEGER NOT NULL DEFAULT 1
      );
      CREATE UNIQUE INDEX "uk_users_username" ON "users" ("username");
      CREATE TABLE "orders" (
        "id" INTEGER PRIMARY KEY AUTOINCREMENT NOT NULL,
        "user_id" INTEGER NOT NULL REFERENCES "users"("id"),
        "amount" NUMERIC NOT NULL DEFAULT 0
      );
      `
    );

    const dbs = await adapter.listDatabases(profile);
    expect(dbs[0].name).toBe('main');
    expect(dbs[0].tableCount).toBe(2);

    const tables = await adapter.listTables(profile, 'main');
    expect(tables.map((t) => t.name)).toEqual(['orders', 'users']);

    // Verify real FK introspection + ER graph solid FK edge
    const userSchema = await adapter.getTableSchema(profile, 'main', 'users');
    const orderSchema = await adapter.getTableSchema(profile, 'main', 'orders');
    expect(userSchema.columns.find((c) => c.name === 'id')?.autoIncrement).toBe(true);
    expect(userSchema.indexes).toHaveLength(1);
    expect(orderSchema.foreignKeys).toHaveLength(1);
    expect(orderSchema.foreignKeys?.[0].referencedTable).toBe('users');

    const er = buildErGraph([userSchema, orderSchema], 'sqlite');
    expect(er.edges).toHaveLength(1);
    expect(er.edges[0].source).toBe('fk');

    // Batch mock insert into users
    const mockRules = userSchema.columns.map((c) => inferMockRule(c));
    const mockRes = await adapter.batchMockInsert(profile, {
      connectionId: profile.id,
      database: 'main',
      table: 'users',
      rowCount: 15,
      chunkSize: 5,
      rules: mockRules,
    });
    expect(mockRes.insertedRows).toBe(15);

    // Query rows with LIKE filter
    const qRes = await adapter.queryRows(profile, {
      connectionId: profile.id,
      database: 'main',
      table: 'users',
      page: 1,
      pageSize: 10,
      filters: [{ id: 'f1', column: 'status', operator: '>=', value: '0' }],
    });
    expect(qRes.total).toBe(15);
    expect(qRes.rows).toHaveLength(10);

    // Native ALTER TABLE (add column)
    const addColSchema: TableSchema = {
      ...userSchema,
      columns: [
        ...userSchema.columns,
        {
          key: 'new_bio',
          name: 'bio',
          type: 'TEXT',
          nullable: true,
          primaryKey: false,
          autoIncrement: false,
          unsigned: false,
        },
      ],
    };
    const addDdl = buildAlterTableSql(userSchema, addColSchema, 'sqlite');
    expect(addDdl.sql).toContain('ALTER TABLE "users" ADD COLUMN "bio" TEXT;');
    await adapter.executeSql(profile, addDdl.sql);

    // Transactional table-rebuild ALTER TABLE (change status type INTEGER -> TEXT)
    const afterAdd = await adapter.getTableSchema(profile, 'main', 'users');
    const rebuildTarget: TableSchema = {
      ...afterAdd,
      columns: afterAdd.columns.map((c) =>
        c.name === 'status' ? { ...c, type: 'TEXT', defaultValue: 'active' } : c
      ),
    };
    const rebuildDdl = buildAlterTableSql(afterAdd, rebuildTarget, 'sqlite');
    expect(rebuildDdl.sql).toContain('BEGIN TRANSACTION;');
    expect(rebuildDdl.sql).toContain('__quickdb_rebuild_users');
    await adapter.executeSql(profile, rebuildDdl.sql);

    const afterRebuild = await adapter.getTableSchema(profile, 'main', 'users');
    expect(afterRebuild.columns.find((c) => c.name === 'status')?.type).toBe('TEXT');
    const countAfter = await adapter.queryRows(profile, {
      connectionId: profile.id,
      database: 'main',
      table: 'users',
      page: 1,
      pageSize: 5,
    });
    expect(countAfter.total).toBe(15);
  });
});
