import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type {
  AdapterCapability,
  BatchImportRowsRequest,
  BatchImportRowsResult,
  BatchMockInsertRequest,
  BatchMockInsertResult,
  ColumnDef,
  ConnectionInput,
  ConnectionProfile,
  ConnectionTestResult,
  DatabaseInfo,
  ExecuteSqlResult,
  ForeignKeyDef,
  IndexDef,
  QueryRowsRequest,
  QueryRowsResult,
  TableSchema,
  TableSummary,
} from '@shared/types';
import {
  buildWhereClause,
  qualifyTable,
  quoteId,
  splitSqlStatements,
} from '@shared/sqlBuilder';
import { buildBatchInsertSqlChunks, generateMockRows } from '@shared/mockGenerator';
import type { DataSourceAdapter } from './types';

interface SqliteEntry {
  db: DatabaseSync;
  filePath: string;
}

function normalizeCell(val: unknown): unknown {
  if (val instanceof Uint8Array || Buffer.isBuffer(val)) {
    const buf = Buffer.from(val);
    return buf.toString('utf8');
  }
  if (typeof val === 'bigint') {
    return val.toString();
  }
  return val;
}

function normalizeRows(rows: Record<string, unknown>[]): Record<string, unknown>[] {
  return rows.map((row) => {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(row)) {
      out[k] = normalizeCell(v);
    }
    return out;
  });
}

function parseSqliteColumnType(rawType: string): { type: string; length: string } {
  const cleaned = (rawType || 'TEXT').trim();
  const match = cleaned.match(/^([a-zA-Z0-9_\s]+?)(?:\((.*)\))?$/);
  if (!match) {
    return { type: cleaned.toUpperCase() || 'TEXT', length: '' };
  }
  return {
    type: match[1].trim().toUpperCase() || 'TEXT',
    length: (match[2] ?? '').trim(),
  };
}

function parseSqliteDefault(raw: string | null): { value?: string; isExpression: boolean } {
  if (raw === null || raw === undefined) {
    return { value: undefined, isExpression: false };
  }
  const trimmed = String(raw).trim();
  if (trimmed.toUpperCase() === 'NULL') {
    return { value: undefined, isExpression: false };
  }
  if (
    (trimmed.startsWith("'") && trimmed.endsWith("'")) ||
    (trimmed.startsWith('"') && trimmed.endsWith('"'))
  ) {
    const unquoted = trimmed.slice(1, -1).replace(/''/g, "'");
    return { value: unquoted, isExpression: false };
  }
  const upper = trimmed.toUpperCase();
  const isExpr =
    upper === 'CURRENT_TIMESTAMP' ||
    upper === 'CURRENT_DATE' ||
    upper === 'CURRENT_TIME' ||
    (trimmed.startsWith('(') && trimmed.endsWith(')'));
  return { value: trimmed, isExpression: isExpr };
}

function looksLikeQueryStatement(sql: string): boolean {
  const cleaned = sql
    .replace(/--[^\n]*/g, '')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .trim();
  if (/^(SELECT|WITH|EXPLAIN|VALUES)\b/i.test(cleaned)) return true;
  if (/^PRAGMA\b/i.test(cleaned) && !cleaned.includes('=')) return true;
  if (/\bRETURNING\b/i.test(cleaned)) return true;
  return false;
}

export class SqliteAdapter implements DataSourceAdapter {
  readonly capability: AdapterCapability = {
    type: 'sqlite',
    label: 'SQLite',
    defaultPort: 0,
    implemented: true,
    description: '零配置直连本地 .db / .sqlite 文件，完整支持建表、造数、表单 CRUD、ER 图与数据字典',
    features: ['schema-designer', 'mock-data', 'form-crud', 'sql-console', 'audit-log', 'local-file'],
  };

  private readonly handles = new Map<string, SqliteEntry>();

  private resolveFilePath(profile: { filePath?: string; database?: string }): string {
    const fp = (profile.filePath || profile.database || '').trim();
    if (!fp) {
      throw new Error('请先在连接配置中指定 SQLite 本地数据库文件路径（.db / .sqlite）');
    }
    return fp;
  }

  private getDb(profile: ConnectionProfile): DatabaseSync {
    const filePath = this.resolveFilePath(profile);
    const existing = this.handles.get(profile.id);
    if (existing && existing.filePath === filePath) {
      return existing.db;
    }
    if (existing) {
      this.handles.delete(profile.id);
      try {
        existing.db.close();
      } catch {
        // ignore close errors
      }
    }

    if (filePath !== ':memory:') {
      const parentDir = path.dirname(filePath);
      if (parentDir && !fs.existsSync(parentDir)) {
        fs.mkdirSync(parentDir, { recursive: true });
      }
    }

    const db = new DatabaseSync(filePath);
    db.exec('PRAGMA foreign_keys = ON;');
    db.exec('PRAGMA busy_timeout = 5000;');
    this.handles.set(profile.id, { db, filePath });
    return db;
  }

  async testConnection(input: ConnectionInput): Promise<ConnectionTestResult> {
    const started = Date.now();
    let db: DatabaseSync | undefined;
    try {
      const filePath = this.resolveFilePath(input);
      if (filePath !== ':memory:') {
        const parentDir = path.dirname(filePath);
        if (parentDir && !fs.existsSync(parentDir)) {
          fs.mkdirSync(parentDir, { recursive: true });
        }
      }
      db = new DatabaseSync(filePath);
      const row = db.prepare('SELECT sqlite_version() AS version').get() as
        | { version?: string }
        | undefined;
      const version = String(row?.version ?? '3');
      const existedSize =
        filePath !== ':memory:' && fs.existsSync(filePath)
          ? fs.statSync(filePath).size
          : 0;
      const sizeText =
        existedSize >= 1024 * 1024
          ? `${(existedSize / 1024 / 1024).toFixed(2)} MB`
          : `${(existedSize / 1024).toFixed(1)} KB`;
      return {
        ok: true,
        latencyMs: Date.now() - started,
        serverVersion: `SQLite ${version}`,
        message: `连接成功 (SQLite ${version} · ${path.basename(filePath)} · ${sizeText})`,
      };
    } catch (err) {
      return {
        ok: false,
        latencyMs: Date.now() - started,
        message: err instanceof Error ? err.message : String(err),
      };
    } finally {
      if (db) {
        try {
          db.close();
        } catch {
          // ignore
        }
      }
    }
  }

  async disconnect(connectionId: string): Promise<void> {
    const existing = this.handles.get(connectionId);
    if (existing) {
      this.handles.delete(connectionId);
      try {
        existing.db.close();
      } catch {
        // ignore
      }
    }
  }

  async disconnectAll(): Promise<void> {
    const entries = Array.from(this.handles.values());
    this.handles.clear();
    for (const entry of entries) {
      try {
        entry.db.close();
      } catch {
        // ignore
      }
    }
  }

  async listDatabases(profile: ConnectionProfile): Promise<DatabaseInfo[]> {
    const db = this.getDb(profile);
    const dbRows = db.prepare('PRAGMA database_list').all() as {
      seq: number;
      name: string;
      file: string;
    }[];

    return dbRows.map((d) => {
      let tableCount = 0;
      try {
        const masterTable =
          d.name === 'main' ? 'sqlite_master' : `${quoteId(d.name, 'sqlite')}.sqlite_master`;
        const cntRow = db
          .prepare(
            `SELECT COUNT(*) AS cnt FROM ${masterTable} WHERE type = 'table' AND name NOT LIKE 'sqlite_%'`
          )
          .get() as { cnt?: number } | undefined;
        tableCount = Number(cntRow?.cnt ?? 0);
      } catch {
        tableCount = 0;
      }
      return {
        name: d.name,
        charset: 'UTF-8',
        tableCount,
      };
    });
  }

  async listTables(profile: ConnectionProfile, database: string): Promise<TableSummary[]> {
    const db = this.getDb(profile);
    const masterTable =
      database && database !== 'main'
        ? `${quoteId(database, 'sqlite')}.sqlite_master`
        : 'sqlite_master';

    const rows = db
      .prepare(
        `SELECT name FROM ${masterTable} WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name ASC`
      )
      .all() as { name: string }[];

    return rows.map((r) => {
      let rowCount = 0;
      try {
        const fullTable = qualifyTable(database || 'main', r.name, 'sqlite');
        const cnt = db.prepare(`SELECT COUNT(*) AS cnt FROM ${fullTable}`).get() as
          | { cnt?: number }
          | undefined;
        rowCount = Number(cnt?.cnt ?? 0);
      } catch {
        rowCount = 0;
      }
      return {
        name: r.name,
        engine: 'SQLite',
        rows: rowCount,
        dataLength: 0,
        comment: '',
      };
    });
  }

  async getTableSchema(
    profile: ConnectionProfile,
    database: string,
    table: string
  ): Promise<TableSchema> {
    const db = this.getDb(profile);
    const schemaPrefix =
      database && database !== 'main' ? `${quoteId(database, 'sqlite')}.` : '';
    const masterTable = `${schemaPrefix}sqlite_master`;

    const ddlRow = db
      .prepare(`SELECT sql FROM ${masterTable} WHERE type = 'table' AND name = ?`)
      .get(table) as { sql?: string } | undefined;
    const tableSql = String(ddlRow?.sql ?? '');
    const hasExplicitAutoInc = /\bAUTOINCREMENT\b/i.test(tableSql);

    const colRows = db
      .prepare(`PRAGMA ${schemaPrefix}table_info(${quoteId(table, 'sqlite')})`)
      .all() as {
      cid: number;
      name: string;
      type: string;
      notnull: number;
      dflt_value: string | null;
      pk: number;
    }[];

    const pkCount = colRows.filter((r) => Number(r.pk) > 0).length;

    const columns: ColumnDef[] = colRows.map((row, idx) => {
      const parsed = parseSqliteColumnType(row.type);
      const isPk = Number(row.pk) > 0;
      const isSingleIntPk = pkCount === 1 && isPk && parsed.type === 'INTEGER';
      const def = parseSqliteDefault(row.dflt_value);
      return {
        key: `col_${idx}_${row.name}`,
        originalName: row.name,
        name: row.name,
        type: parsed.type,
        length: parsed.length,
        nullable: isPk ? false : Number(row.notnull) === 0,
        primaryKey: isPk,
        autoIncrement: isSingleIntPk && (hasExplicitAutoInc || !def.value),
        unsigned: false,
        defaultValue: def.value,
        defaultExpression: def.isExpression,
        comment: '',
      };
    });

    const indexes: IndexDef[] = [];
    try {
      const idxList = db
        .prepare(`PRAGMA ${schemaPrefix}index_list(${quoteId(table, 'sqlite')})`)
        .all() as {
        seq: number;
        name: string;
        unique: number;
        origin: string;
      }[];

      for (const idx of idxList) {
        if (idx.origin === 'pk' || idx.name.startsWith('sqlite_autoindex_')) continue;
        const idxCols = db
          .prepare(`PRAGMA ${schemaPrefix}index_info(${quoteId(idx.name, 'sqlite')})`)
          .all() as { seqno: number; cid: number; name: string }[];
        const colNames = idxCols
          .sort((a, b) => a.seqno - b.seqno)
          .map((c) => c.name)
          .filter(Boolean);
        if (colNames.length === 0) continue;
        indexes.push({
          key: `idx_${idx.name}`,
          originalName: idx.name,
          name: idx.name,
          type: Number(idx.unique) === 1 ? 'UNIQUE' : 'INDEX',
          columns: colNames,
          comment: '',
        });
      }
    } catch {
      // ignore index introspection errors
    }

    const foreignKeys: ForeignKeyDef[] = [];
    try {
      const fkRows = db
        .prepare(`PRAGMA ${schemaPrefix}foreign_key_list(${quoteId(table, 'sqlite')})`)
        .all() as {
        id: number;
        seq: number;
        table: string;
        from: string;
        to: string | null;
      }[];
      for (const fk of fkRows) {
        foreignKeys.push({
          constraintName: `fk_${table}_${fk.id}`,
          columnName: String(fk.from),
          referencedTable: String(fk.table),
          referencedColumn: String(fk.to || 'id'),
        });
      }
    } catch {
      // ignore FK introspection errors
    }

    return {
      database: database || 'main',
      name: table,
      engine: 'SQLite',
      charset: 'UTF-8',
      comment: '',
      columns,
      indexes,
      foreignKeys,
    };
  }

  async queryRows(profile: ConnectionProfile, req: QueryRowsRequest): Promise<QueryRowsResult> {
    const db = this.getDb(profile);
    const started = Date.now();
    const schema = await this.getTableSchema(profile, req.database, req.table);
    const colTypes = Object.fromEntries(schema.columns.map((c) => [c.name, c.type]));
    const whereClause = buildWhereClause(req.filters, colTypes, 'sqlite');
    const fullTable = qualifyTable(req.database, req.table, 'sqlite');

    const orderClause = req.orderBy
      ? `ORDER BY ${quoteId(req.orderBy, 'sqlite')} ${req.orderDir === 'DESC' ? 'DESC' : 'ASC'}`
      : '';
    const offset = Math.max(0, (req.page - 1) * req.pageSize);
    const limitClause = `LIMIT ${Math.max(1, Math.min(req.pageSize, 1000))} OFFSET ${offset}`;

    const countSql = `SELECT COUNT(*) AS total FROM ${fullTable} ${whereClause};`;
    const dataSql = `SELECT * FROM ${fullTable} ${whereClause} ${orderClause} ${limitClause};`.replace(
      /\s+/g,
      ' '
    );

    const countRow = db.prepare(countSql).get() as { total?: number } | undefined;
    const total = Number(countRow?.total ?? 0);

    const stmt = db.prepare(dataSql);
    const rawRows = stmt.all() as Record<string, unknown>[];
    const rows = normalizeRows(rawRows);
    const columns =
      rows.length > 0 ? Object.keys(rows[0]) : schema.columns.map((c) => c.name);

    return {
      columns,
      rows,
      total,
      sql: dataSql,
      durationMs: Date.now() - started,
    };
  }

  async executeSql(
    profile: ConnectionProfile,
    sql: string
  ): Promise<ExecuteSqlResult> {
    const db = this.getDb(profile);
    const started = Date.now();
    const statements = splitSqlStatements(sql);
    if (statements.length === 0) {
      return {
        ok: true,
        durationMs: Date.now() - started,
        affectedRows: 0,
        message: '无可执行语句',
      };
    }

    let lastRows: Record<string, unknown>[] | undefined;
    let lastColumns: string[] | undefined;
    let totalChanges = 0;
    let lastInsertId: number | string | undefined;

    try {
      for (const stmtSql of statements) {
        const stmt = db.prepare(stmtSql);
        const stmtAny = stmt as unknown as { columns?: () => { name: string }[] };
        const hasCols =
          typeof stmtAny.columns === 'function'
            ? stmtAny.columns().length > 0
            : looksLikeQueryStatement(stmtSql);

        if (hasCols) {
          const rawRows = stmt.all() as Record<string, unknown>[];
          lastRows = normalizeRows(rawRows);
          if (typeof stmtAny.columns === 'function') {
            lastColumns = stmtAny.columns().map((c) => c.name);
          } else {
            lastColumns = lastRows.length > 0 ? Object.keys(lastRows[0]) : [];
          }
        } else {
          const res = stmt.run();
          totalChanges += Number(res.changes ?? 0);
          if (res.lastInsertRowid !== undefined && res.lastInsertRowid !== 0) {
            lastInsertId =
              typeof res.lastInsertRowid === 'bigint'
                ? res.lastInsertRowid.toString()
                : Number(res.lastInsertRowid);
          }
        }
      }
    } catch (err) {
      try {
        db.exec('ROLLBACK;');
      } catch {
        // not inside a transaction
      }
      throw err;
    }

    const durationMs = Date.now() - started;
    if (lastRows !== undefined && lastColumns !== undefined) {
      return {
        ok: true,
        durationMs,
        columns: lastColumns,
        rows: lastRows,
        affectedRows: lastRows.length,
        message: `查询成功，返回 ${lastRows.length} 行`,
      };
    }

    return {
      ok: true,
      durationMs,
      affectedRows: totalChanges,
      insertId: lastInsertId,
      message:
        statements.length > 1
          ? `多语句执行成功（共 ${statements.length} 条），影响 ${totalChanges} 行`
          : `执行成功，影响 ${totalChanges} 行`,
    };
  }

  async batchMockInsert(
    profile: ConnectionProfile,
    req: BatchMockInsertRequest
  ): Promise<BatchMockInsertResult> {
    const started = Date.now();
    const schema = await this.getTableSchema(profile, req.database, req.table);
    const count = Math.max(1, Math.min(req.rowCount, 50000));
    const chunkSize = Math.max(1, Math.min(req.chunkSize ?? 200, 1000));

    const generatedRows = generateMockRows(schema.columns, req.rules, count);
    const sqlChunks = buildBatchInsertSqlChunks(
      req.database,
      req.table,
      schema.columns,
      generatedRows,
      chunkSize,
      'sqlite'
    );
    if (sqlChunks.length === 0) {
      throw new Error('没有启用任何可生成的字段，请至少启用一个字段规则');
    }

    const db = this.getDb(profile);
    let insertedRows = 0;
    db.exec('BEGIN TRANSACTION;');
    try {
      for (const chunkSql of sqlChunks) {
        const res = db.prepare(chunkSql).run();
        insertedRows += Number(res.changes ?? 0);
      }
      db.exec('COMMIT;');
    } catch (err) {
      try {
        db.exec('ROLLBACK;');
      } catch {
        // ignore
      }
      throw err;
    }

    const sampleSql =
      buildBatchInsertSqlChunks(
        req.database,
        req.table,
        schema.columns,
        generatedRows.slice(0, 3),
        3,
        'sqlite'
      )[0] ?? '';

    return {
      insertedRows,
      chunkCount: sqlChunks.length,
      durationMs: Date.now() - started,
      sampleSql,
    };
  }

  async batchImportRows(
    profile: ConnectionProfile,
    req: BatchImportRowsRequest
  ): Promise<BatchImportRowsResult> {
    const started = Date.now();
    if (!req.rows || req.rows.length === 0) {
      throw new Error('没有可导入的数据行');
    }
    const schema = await this.getTableSchema(profile, req.database, req.table);
    const chunkSize = Math.max(1, Math.min(req.chunkSize ?? 200, 1000));
    const sqlChunks = buildBatchInsertSqlChunks(
      req.database,
      req.table,
      schema.columns,
      req.rows,
      chunkSize,
      'sqlite'
    );
    if (sqlChunks.length === 0) {
      throw new Error('未能生成有效的 INSERT 语句，请检查列映射');
    }

    const db = this.getDb(profile);
    let insertedRows = 0;
    db.exec('BEGIN TRANSACTION;');
    try {
      for (const chunkSql of sqlChunks) {
        const res = db.prepare(chunkSql).run();
        insertedRows += Number(res.changes ?? 0);
      }
      db.exec('COMMIT;');
    } catch (err) {
      try {
        db.exec('ROLLBACK;');
      } catch {
        // ignore
      }
      throw err;
    }

    return {
      insertedRows,
      chunkCount: sqlChunks.length,
      durationMs: Date.now() - started,
    };
  }
}
