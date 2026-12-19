import { Client, Pool, type QueryResult } from 'pg';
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
import { buildWhereClause, qualifyTable, quoteId } from '@shared/sqlBuilder';
import { buildBatchInsertSqlChunks, generateMockRows } from '@shared/mockGenerator';
import { sshTunnelManager } from '@main/ssh/tunnelManager';
import type { DataSourceAdapter } from './types';

interface PgPoolEntry {
  pool: Pool;
  fingerprint: string;
}

function buildFingerprint(profile: ConnectionProfile, database: string): string {
  return JSON.stringify([
    profile.host,
    profile.port,
    profile.username,
    profile.password,
    database,
    Boolean(profile.ssl),
    profile.ssh ?? null,
  ]);
}

function splitSchemaTable(table: string): { schema: string; tableName: string } {
  if (table.includes('.')) {
    const [schema, tableName] = table.split('.', 2);
    return { schema, tableName };
  }
  return { schema: 'public', tableName: table };
}

function normalizePgType(udtName: string, dataType: string): string {
  const u = udtName.toLowerCase();
  if (u === 'int8') return 'BIGINT';
  if (u === 'int4') return 'INTEGER';
  if (u === 'int2') return 'SMALLINT';
  if (u === 'float8') return 'DOUBLE PRECISION';
  if (u === 'float4') return 'REAL';
  if (u === 'bool') return 'BOOLEAN';
  if (u === 'varchar') return 'VARCHAR';
  if (u === 'bpchar') return 'CHAR';
  if (u === 'timestamptz') return 'TIMESTAMPTZ';
  if (u === 'timestamp') return 'TIMESTAMP';
  if (u === 'numeric') return 'NUMERIC';
  if (u === 'jsonb') return 'JSONB';
  if (u === 'json') return 'JSON';
  if (u === 'uuid') return 'UUID';
  if (u === 'bytea') return 'BYTEA';
  if (u === 'text') return 'TEXT';
  if (u === 'date') return 'DATE';
  if (u === 'time') return 'TIME';
  return dataType.toUpperCase();
}

function normalizeCell(val: unknown): unknown {
  if (val instanceof Date) {
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${val.getFullYear()}-${pad(val.getMonth() + 1)}-${pad(val.getDate())} ${pad(val.getHours())}:${pad(val.getMinutes())}:${pad(val.getSeconds())}`;
  }
  if (Buffer.isBuffer(val)) {
    return val.toString('utf8');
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

export class PostgresAdapter implements DataSourceAdapter {
  readonly capability: AdapterCapability = {
    type: 'postgres',
    label: 'PostgreSQL',
    defaultPort: 5432,
    implemented: true,
    description: '支持可视化建表/改表、批量造测试数据、表单化增删改查、实体代码生成与 SSH 隧道连接',
    features: ['schema-designer', 'mock-data', 'form-crud', 'sql-console', 'audit-log', 'ssh-tunnel'],
  };

  private readonly pools = new Map<string, PgPoolEntry>();

  private async getPool(profile: ConnectionProfile, databaseOverride?: string): Promise<Pool> {
    const targetDb = databaseOverride || profile.database || 'postgres';
    const key = `${profile.id}::${targetDb}`;
    const fp = buildFingerprint(profile, targetDb);
    const existing = this.pools.get(key);
    if (existing && existing.fingerprint === fp) {
      return existing.pool;
    }
    if (existing) {
      this.pools.delete(key);
      void existing.pool.end().catch(() => {});
    }

    const endpoint = await sshTunnelManager.resolveEndpoint(
      profile.id,
      profile.host,
      profile.port,
      profile.ssh
    );

    const pool = new Pool({
      host: endpoint.host,
      port: endpoint.port,
      user: profile.username,
      password: profile.password,
      database: targetDb,
      ssl: profile.ssl ? { rejectUnauthorized: false } : undefined,
      connectionTimeoutMillis: profile.connectTimeout ?? 8000,
      max: 6,
    });
    pool.on('error', () => {});

    this.pools.set(key, { pool, fingerprint: fp });
    return pool;
  }

  async testConnection(input: ConnectionInput): Promise<ConnectionTestResult> {
    const started = Date.now();
    let tempTunnel: Awaited<ReturnType<typeof sshTunnelManager.openTemporaryTunnel>> | undefined;
    let client: Client | undefined;
    try {
      let host = input.host;
      let port = input.port;
      if (input.ssh?.enabled) {
        tempTunnel = await sshTunnelManager.openTemporaryTunnel(input.ssh, input.host, input.port);
        host = tempTunnel.localHost;
        port = tempTunnel.localPort;
      }

      client = new Client({
        host,
        port,
        user: input.username,
        password: input.password,
        database: input.database?.trim() || 'postgres',
        ssl: input.ssl ? { rejectUnauthorized: false } : undefined,
        connectionTimeoutMillis: input.connectTimeout ?? 8000,
      });
      await client.connect();
      const res = await client.query<{ version: string }>('SELECT version() AS version');
      const fullVer = res.rows[0]?.version ?? 'PostgreSQL';
      const shortVer = fullVer.match(/PostgreSQL\s+[^\s,]+/)?.[0] ?? fullVer;
      return {
        ok: true,
        latencyMs: Date.now() - started,
        serverVersion: shortVer,
        message: `连接成功 (${shortVer}${input.ssh?.enabled ? ' · 经 SSH 隧道' : ''})`,
      };
    } catch (err) {
      return {
        ok: false,
        latencyMs: Date.now() - started,
        message: err instanceof Error ? err.message : String(err),
      };
    } finally {
      if (client) await client.end().catch(() => {});
      if (tempTunnel) await tempTunnel.close().catch(() => {});
    }
  }

  async disconnect(connectionId: string): Promise<void> {
    const toClose: Pool[] = [];
    for (const [key, entry] of this.pools.entries()) {
      if (key.startsWith(`${connectionId}::`)) {
        this.pools.delete(key);
        toClose.push(entry.pool);
      }
    }
    await Promise.all(toClose.map((p) => p.end().catch(() => {})));
    await sshTunnelManager.closeTunnel(connectionId);
  }

  async disconnectAll(): Promise<void> {
    const all = Array.from(this.pools.values());
    this.pools.clear();
    await Promise.all(all.map((e) => e.pool.end().catch(() => {})));
  }

  async listDatabases(profile: ConnectionProfile): Promise<DatabaseInfo[]> {
    const pool = await this.getPool(profile);
    const res = await pool.query<{ name: string; encoding: string; collate: string }>(
      `SELECT
        datname AS name,
        pg_encoding_to_char(encoding) AS encoding,
        datcollate AS collate
      FROM pg_database
      WHERE datistemplate = false
      ORDER BY datname ASC`
    );
    return res.rows.map((r) => ({
      name: r.name,
      charset: r.encoding,
      collation: r.collate,
    }));
  }

  async createDatabase(
    profile: ConnectionProfile,
    name: string,
    charset = 'UTF8'
  ): Promise<ExecuteSqlResult> {
    const started = Date.now();
    const pool = await this.getPool(profile, 'postgres');
    const encoding = charset.toUpperCase() === 'UTF8MB4' ? 'UTF8' : charset;
    const sql = `CREATE DATABASE ${quoteId(name, 'postgres')} WITH ENCODING '${encoding}';`;
    await pool.query(sql);
    return {
      ok: true,
      durationMs: Date.now() - started,
      affectedRows: 0,
      message: `PostgreSQL 数据库 ${name} 创建成功`,
    };
  }

  async listTables(profile: ConnectionProfile, database: string): Promise<TableSummary[]> {
    const pool = await this.getPool(profile, database);
    const res = await pool.query<{
      schema_name: string;
      table_name: string;
      est_rows: string | number;
      total_bytes: string | number;
      comment: string | null;
    }>(
      `SELECT
        n.nspname AS schema_name,
        c.relname AS table_name,
        GREATEST(c.reltuples::bigint, 0) AS est_rows,
        pg_total_relation_size(c.oid) AS total_bytes,
        obj_description(c.oid, 'pg_class') AS comment
      FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE c.relkind IN ('r', 'p')
        AND n.nspname NOT IN ('pg_catalog', 'information_schema')
        AND n.nspname NOT LIKE 'pg_toast%'
      ORDER BY
        CASE WHEN n.nspname = 'public' THEN 0 ELSE 1 END,
        n.nspname ASC,
        c.relname ASC`
    );

    return res.rows.map((r) => ({
      name: r.schema_name === 'public' ? r.table_name : `${r.schema_name}.${r.table_name}`,
      engine: r.schema_name,
      rows: Number(r.est_rows ?? 0),
      dataLength: Number(r.total_bytes ?? 0),
      comment: r.comment ?? '',
    }));
  }

  async getTableSchema(
    profile: ConnectionProfile,
    database: string,
    table: string
  ): Promise<TableSchema> {
    const pool = await this.getPool(profile, database);
    const { schema, tableName } = splitSchemaTable(table);

    const metaRes = await pool.query<{ comment: string | null }>(
      `SELECT obj_description(c.oid, 'pg_class') AS comment
       FROM pg_class c
       JOIN pg_namespace n ON n.oid = c.relnamespace
       WHERE n.nspname = $1 AND c.relname = $2`,
      [schema, tableName]
    );

    const pkRes = await pool.query<{ column_name: string }>(
      `SELECT a.attname AS column_name
       FROM pg_index i
       JOIN pg_class c ON c.oid = i.indrelid
       JOIN pg_namespace n ON n.oid = c.relnamespace
       JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum = ANY(i.indkey)
       WHERE i.indisprimary AND n.nspname = $1 AND c.relname = $2`,
      [schema, tableName]
    );
    const pkSet = new Set(pkRes.rows.map((r) => r.column_name));

    const colRes = await pool.query<{
      column_name: string;
      data_type: string;
      udt_name: string;
      character_maximum_length: number | null;
      numeric_precision: number | null;
      numeric_scale: number | null;
      is_nullable: string;
      column_default: string | null;
      is_identity: string;
      comment: string | null;
    }>(
      `SELECT
        cols.column_name,
        cols.data_type,
        cols.udt_name,
        cols.character_maximum_length,
        cols.numeric_precision,
        cols.numeric_scale,
        cols.is_nullable,
        cols.column_default,
        cols.is_identity,
        pgd.description AS comment
      FROM information_schema.columns cols
      LEFT JOIN pg_catalog.pg_namespace n ON n.nspname = cols.table_schema
      LEFT JOIN pg_catalog.pg_class c ON c.relname = cols.table_name AND c.relnamespace = n.oid
      LEFT JOIN pg_catalog.pg_description pgd
        ON pgd.objoid = c.oid AND pgd.objsubid = cols.ordinal_position
      WHERE cols.table_schema = $1 AND cols.table_name = $2
      ORDER BY cols.ordinal_position ASC`,
      [schema, tableName]
    );

    const columns: ColumnDef[] = colRes.rows.map((r, idx) => {
      const normType = normalizePgType(r.udt_name, r.data_type);
      const rawDef = r.column_default ?? undefined;
      const isSerial =
        r.is_identity === 'YES' || (rawDef !== undefined && /^nextval\(/i.test(rawDef));
      let length = '';
      if (r.character_maximum_length) {
        length = String(r.character_maximum_length);
      } else if (normType === 'NUMERIC' && r.numeric_precision) {
        length = `${r.numeric_precision},${r.numeric_scale ?? 0}`;
      }

      const displayType = isSerial
        ? normType === 'BIGINT'
          ? 'BIGSERIAL'
          : normType === 'INTEGER'
            ? 'SERIAL'
            : normType
        : normType;

      const isExpr =
        rawDef !== undefined &&
        (/^(CURRENT_|now\(|gen_random_uuid|uuid_generate)/i.test(rawDef) || rawDef.includes('::'));

      return {
        key: `col_${idx}_${r.column_name}`,
        originalName: r.column_name,
        name: r.column_name,
        type: displayType,
        length,
        nullable: r.is_nullable === 'YES',
        primaryKey: pkSet.has(r.column_name),
        autoIncrement: isSerial,
        unsigned: false,
        defaultValue: isSerial ? undefined : rawDef,
        defaultExpression: isExpr,
        comment: r.comment ?? '',
      };
    });

    const idxRes = await pool.query<{
      index_name: string;
      is_unique: boolean;
      columns: string[];
    }>(
      `SELECT
        idx_cls.relname AS index_name,
        ix.indisunique AS is_unique,
        ARRAY(
          SELECT a.attname
          FROM unnest(ix.indkey) WITH ORDINALITY AS k(attnum, ord)
          JOIN pg_attribute a ON a.attrelid = t.oid AND a.attnum = k.attnum
          ORDER BY k.ord
        ) AS columns
      FROM pg_index ix
      JOIN pg_class t ON t.oid = ix.indrelid
      JOIN pg_namespace n ON n.oid = t.relnamespace
      JOIN pg_class idx_cls ON idx_cls.oid = ix.indexrelid
      WHERE n.nspname = $1 AND t.relname = $2 AND NOT ix.indisprimary
      ORDER BY idx_cls.relname ASC`,
      [schema, tableName]
    );

    const indexes: IndexDef[] = idxRes.rows.map((r) => ({
      key: `idx_${r.index_name}`,
      originalName: r.index_name,
      name: r.index_name,
      type: r.is_unique ? 'UNIQUE' : 'INDEX',
      columns: Array.isArray(r.columns) ? r.columns : [],
      comment: '',
    }));

    let foreignKeys: ForeignKeyDef[] = [];
    try {
      const fkRes = await pool.query<{
        constraint_name: string;
        column_name: string;
        ref_schema: string;
        ref_table: string;
        ref_column: string;
      }>(
        `SELECT
          con.conname AS constraint_name,
          a_src.attname AS column_name,
          n_ref.nspname AS ref_schema,
          c_ref.relname AS ref_table,
          a_ref.attname AS ref_column
        FROM pg_constraint con
        JOIN pg_class c_src ON c_src.oid = con.conrelid
        JOIN pg_namespace n_src ON n_src.oid = c_src.relnamespace
        JOIN pg_class c_ref ON c_ref.oid = con.confrelid
        JOIN pg_namespace n_ref ON n_ref.oid = c_ref.relnamespace
        JOIN LATERAL unnest(con.conkey, con.confkey) WITH ORDINALITY AS cols(src_attnum, ref_attnum, ord) ON true
        JOIN pg_attribute a_src ON a_src.attrelid = c_src.oid AND a_src.attnum = cols.src_attnum
        JOIN pg_attribute a_ref ON a_ref.attrelid = c_ref.oid AND a_ref.attnum = cols.ref_attnum
        WHERE con.contype = 'f' AND n_src.nspname = $1 AND c_src.relname = $2
        ORDER BY con.conname ASC, cols.ord ASC`,
        [schema, tableName]
      );
      foreignKeys = fkRes.rows.map((r) => ({
        constraintName: r.constraint_name,
        columnName: r.column_name,
        referencedTable: r.ref_schema === 'public' ? r.ref_table : `${r.ref_schema}.${r.ref_table}`,
        referencedColumn: r.ref_column,
      }));
    } catch {
      foreignKeys = [];
    }

    return {
      database,
      name: table,
      engine: schema,
      charset: 'UTF8',
      comment: metaRes.rows[0]?.comment ?? '',
      columns,
      indexes,
      foreignKeys,
    };
  }

  async queryRows(profile: ConnectionProfile, req: QueryRowsRequest): Promise<QueryRowsResult> {
    const pool = await this.getPool(profile, req.database);
    const started = Date.now();
    const schema = await this.getTableSchema(profile, req.database, req.table);
    const colTypes = Object.fromEntries(schema.columns.map((c) => [c.name, c.type]));
    const whereClause = buildWhereClause(req.filters, colTypes, 'postgres');
    const fullTable = qualifyTable(req.database, req.table, 'postgres');

    const orderClause = req.orderBy
      ? `ORDER BY ${quoteId(req.orderBy, 'postgres')} ${req.orderDir === 'DESC' ? 'DESC' : 'ASC'}`
      : '';
    const offset = Math.max(0, (req.page - 1) * req.pageSize);
    const limitClause = `LIMIT ${Math.max(1, Math.min(req.pageSize, 1000))} OFFSET ${offset}`;

    const countSql = `SELECT COUNT(*)::bigint AS total FROM ${fullTable} ${whereClause};`;
    const dataSql = `SELECT * FROM ${fullTable} ${whereClause} ${orderClause} ${limitClause};`.replace(
      /\s+/g,
      ' '
    );

    const countRes = await pool.query<{ total: string }>(countSql);
    const total = Number(countRes.rows[0]?.total ?? 0);

    const dataRes = await pool.query(dataSql);
    const columns =
      dataRes.fields.length > 0
        ? dataRes.fields.map((f) => f.name)
        : schema.columns.map((c) => c.name);

    return {
      columns,
      rows: normalizeRows(dataRes.rows),
      total,
      sql: dataSql,
      durationMs: Date.now() - started,
    };
  }

  async executeSql(
    profile: ConnectionProfile,
    sql: string,
    database?: string
  ): Promise<ExecuteSqlResult> {
    const pool = await this.getPool(profile, database);
    const started = Date.now();
    const raw = (await pool.query(sql)) as QueryResult | QueryResult[];
    const durationMs = Date.now() - started;

    const results = Array.isArray(raw) ? raw : [raw];
    const lastWithRows = [...results].reverse().find((r) => r.fields && r.fields.length > 0);
    if (lastWithRows) {
      const rows = normalizeRows(lastWithRows.rows);
      const columns = lastWithRows.fields.map((f) => f.name);
      return {
        ok: true,
        durationMs,
        columns,
        rows,
        affectedRows: rows.length,
        message: `查询成功，返回 ${rows.length} 行`,
      };
    }

    const totalAffected = results.reduce((sum, r) => sum + (Number(r.rowCount) || 0), 0);
    return {
      ok: true,
      durationMs,
      affectedRows: totalAffected,
      message: `执行成功，影响 ${totalAffected} 行`,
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
      'postgres'
    );
    if (sqlChunks.length === 0) {
      throw new Error('没有启用任何可生成的字段，请至少启用一个字段规则');
    }

    const pool = await this.getPool(profile, req.database);
    const client = await pool.connect();
    let insertedRows = 0;

    try {
      await client.query('BEGIN');
      for (const chunkSql of sqlChunks) {
        const res = await client.query(chunkSql);
        insertedRows += res.rowCount ?? 0;
      }
      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      throw err;
    } finally {
      client.release();
    }

    const sampleSql =
      buildBatchInsertSqlChunks(
        req.database,
        req.table,
        schema.columns,
        generatedRows.slice(0, 3),
        3,
        'postgres'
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
      'postgres'
    );
    if (sqlChunks.length === 0) {
      throw new Error('未能生成有效的 INSERT 语句，请检查列映射');
    }

    const pool = await this.getPool(profile, req.database);
    const client = await pool.connect();
    let insertedRows = 0;

    try {
      await client.query('BEGIN');
      for (const chunkSql of sqlChunks) {
        const res = await client.query(chunkSql);
        insertedRows += res.rowCount ?? 0;
      }
      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      throw err;
    } finally {
      client.release();
    }

    return {
      insertedRows,
      chunkCount: sqlChunks.length,
      durationMs: Date.now() - started,
    };
  }
}
