import { describe, expect, it } from 'vitest';
import {
  buildAlterTableSql,
  buildCreateTableSql,
  buildDeleteRowsSql,
  buildUpdateRowSql,
  buildWhereClause,
} from './sqlBuilder';
import type { TableSchema } from './types';

describe('PostgreSQL dialect SQL builder', () => {
  const baseSchema: TableSchema = {
    database: 'app_pg',
    name: 'public.users',
    engine: 'PostgreSQL',
    charset: 'UTF8',
    comment: '用户表',
    columns: [
      {
        key: 'c1',
        originalName: 'id',
        name: 'id',
        type: 'BIGSERIAL',
        nullable: false,
        primaryKey: true,
        autoIncrement: true,
        unsigned: false,
        comment: '主键ID',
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
      {
        key: 'c3',
        originalName: 'is_active',
        name: 'is_active',
        type: 'BOOLEAN',
        nullable: false,
        primaryKey: false,
        autoIncrement: false,
        unsigned: false,
        defaultValue: 'true',
      },
    ],
    indexes: [
      {
        key: 'i1',
        originalName: 'uk_users_username',
        name: 'uk_users_username',
        type: 'UNIQUE',
        columns: ['username'],
      },
    ],
  };

  it('builds valid PostgreSQL CREATE TABLE with COMMENT ON and CREATE INDEX', () => {
    const ddl = buildCreateTableSql(baseSchema, 'postgres');
    expect(ddl.hasChanges).toBe(true);
    expect(ddl.sql).toContain('CREATE TABLE "public"."users"');
    expect(ddl.sql).toContain('"id" BIGSERIAL NOT NULL');
    expect(ddl.sql).toContain(`COMMENT ON TABLE "public"."users" IS '用户表';`);
    expect(ddl.sql).toContain(`COMMENT ON COLUMN "public"."users"."id" IS '主键ID';`);
    expect(ddl.sql).toContain('CREATE UNIQUE INDEX "uk_users_username" ON "public"."users" ("username");');
  });

  it('builds valid PostgreSQL ALTER TABLE statements for add/rename/modify', () => {
    const nextSchema: TableSchema = {
      ...baseSchema,
      columns: [
        baseSchema.columns[0],
        { ...baseSchema.columns[1], name: 'user_name', length: '128' },
        baseSchema.columns[2],
        {
          key: 'c4',
          name: 'metadata',
          type: 'JSONB',
          nullable: true,
          primaryKey: false,
          autoIncrement: false,
          unsigned: false,
        },
      ],
    };

    const ddl = buildAlterTableSql(baseSchema, nextSchema, 'postgres');
    expect(ddl.hasChanges).toBe(true);
    expect(ddl.sql).toContain('RENAME COLUMN "username" TO "user_name"');
    expect(ddl.sql).toContain('ALTER COLUMN "user_name" TYPE VARCHAR(128)');
    expect(ddl.sql).toContain('ADD COLUMN "metadata" JSONB NULL');
  });

  it('builds valid PostgreSQL WHERE, UPDATE, and DELETE with boolean and quote escaping', () => {
    const where = buildWhereClause(
      [
        { id: '1', column: 'username', operator: 'LIKE', value: "o'reilly" },
        { id: '2', column: 'is_active', operator: '=', value: 'true' },
      ],
      { username: 'VARCHAR', is_active: 'BOOLEAN' },
      'postgres'
    );
    expect(where).toBe(`WHERE CAST("username" AS TEXT) LIKE '%o''reilly%' AND "is_active" = TRUE`);

    const upd = buildUpdateRowSql(
      'app_pg',
      'public.users',
      { id: 1, username: 'old', is_active: true },
      { id: 1, username: "o'neil", is_active: false },
      baseSchema.columns,
      'postgres'
    );
    expect(upd.sql).toContain(`SET "username" = 'o''neil', "is_active" = FALSE`);
    expect(upd.sql).not.toContain('LIMIT 1');

    const del = buildDeleteRowsSql(
      'app_pg',
      'public.users',
      [{ id: 1, username: 'old', is_active: true }],
      baseSchema.columns,
      'postgres'
    );
    expect(del.sql).toBe('DELETE FROM "public"."users" WHERE "id" IN (1);');
  });
});
