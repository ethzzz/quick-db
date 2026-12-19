import mysql from 'mysql2/promise';
import type { Pool, ResultSetHeader, RowDataPacket } from 'mysql2/promise';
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
  IndexType,
  QueryRowsRequest,
  QueryRowsResult,
  TableSchema,
  TableSummary,
} from '@shared/types';
import { buildWhereClause, qualifyTable, quoteId } from '@shared/sqlBuilder';
import { buildBatchInsertSqlChunks, generateMockRows } from '@shared/mockGenerator';
import { sshTunnelManager } from '@main/ssh/tunnelManager';
import type { DataSourceAdapter } from './types';

interface PoolEntry {
  pool: Pool;
  fingerprint: string;
}

function buildFingerprint(profile: ConnectionProfile): string {
  return JSON.stringify([
    profile.host,
    profile.port,
    profile.username,
    profile.password,
    profile.database ?? '',
    profile.charset ?? 'utf8mb4',
    Boolean(profile.ssl),
    Boolean(profile.allowPublicKeyRetrieval),
    profile.ssh ?? null,
  ]);
}

function parseColumnType(rawColumnType: string): {
  type: string;
  length: string;
  unsigned: boolean;
} {
  const unsigned = /\bunsigned\b/i.test(rawColumnType);
  const cleaned = rawColumnType.replace(/\bunsigned\b/i, '').replace(/\bzerofill\b/i, '').trim();
  const match = cleaned.match(/^([a-zA-Z0-9_]+)(?:\((.*)\))?/);
  if (!match) {
    return { type: cleaned.toUpperCase(), length: '', unsigned };
  }
  return {
    type: match[1].toUpperCase(),
    length: match[2] ?? '',
    unsigned,
  };
}

function normalizeRowValue(value: unknown): unknown {
  if (value instanceof Date) {
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${value.getFullYear()}-${pad(value.getMonth() + 1)}-${pad(value.getDate())} ${pad(value.getHours())}:${pad(value.getMinutes())}:${pad(value.getSeconds())}`;
  }
  if (Buffer.isBuffer(value)) {
    return value.toString('utf8');
  }
  return value;
}

function normalizeRows(rows: RowDataPacket[]): Record<string, unknown>[] {
  return rows.map((row) => {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(row)) {
      out[k] = normalizeRowValue(v);
    }
    return out;
  });
}

export class MySqlAdapter implements DataSourceAdapter {
  readonly capability: AdapterCapability = {
    type: 'mysql',
    label: 'MySQL',
    defaultPort: 3306,
    implemented: true,
    description: '支持可视化建表/改表、批量造测试数据、表单化增删改查与 SQL 预览执行',
    features: ['schema-designer', 'mock-data', 'form-crud', 'sql-console', 'audit-log'],
  };

  private readonly pools = new Map<string, PoolEntry>();

  private async getPool(profile: ConnectionProfile): Promise<Pool> {
    const fp = buildFingerprint(profile);
    const existing = this.pools.get(profile.id);
    if (existing && existing.fingerprint === fp) {
      return existing.pool;
    }
    if (existing) {
      void existing.pool.end().catch(() => {});
    }

    const endpoint = await sshTunnelManager.resolveEndpoint(
      profile.id,
      profile.host,
      profile.port,
      profile.ssh
    );

    const pool = mysql.createPool({
      host: endpoint.host,
      port: endpoint.port,
      user: profile.username,
      password: profile.password,
      database: profile.database || undefined,
      charset: profile.charset || 'utf8mb4',
      ssl: profile.ssl ? { rejectUnauthorized: false } : undefined,
      allowPublicKeyRetrieval: Boolean(profile.allowPublicKeyRetrieval),
      connectTimeout: profile.connectTimeout ?? 8000,
      waitForConnections: true,
      connectionLimit: 6,
      multipleStatements: true,
      dateStrings: true,
      supportBigNumbers: true,
      bigNumberStrings: true,
    });

    this.pools.set(profile.id, { pool, fingerprint: fp });
    return pool;
  }

  async testConnection(input: ConnectionInput): Promise<ConnectionTestResult> {
    const started = Date.now();
    let tempTunnel: Awaited<ReturnType<typeof sshTunnelManager.openTemporaryTunnel>> | undefined;
    let conn: mysql.Connection | undefined;
    try {
      let host = input.host;
      let port = input.port;
      if (input.ssh?.enabled) {
        tempTunnel = await sshTunnelManager.openTemporaryTunnel(input.ssh, input.host, input.port);
        host = tempTunnel.localHost;
        port = tempTunnel.localPort;
      }

      conn = await mysql.createConnection({
        host,
        port,
        user: input.username,
        password: input.password,
        database: input.database || undefined,
        charset: input.charset || 'utf8mb4',
        ssl: input.ssl ? { rejectUnauthorized: false } : undefined,
        allowPublicKeyRetrieval: Boolean(input.allowPublicKeyRetrieval),
        connectTimeout: input.connectTimeout ?? 8000,
      });
      const [rows] = await conn.query<RowDataPacket[]>('SELECT VERSION() AS version');
      const version = String(rows[0]?.version ?? 'Unknown');
      return {
        ok: true,
        latencyMs: Date.now() - started,
        serverVersion: version,
        message: `连接成功 (MySQL ${version}${input.ssh?.enabled ? ' · 经 SSH 隧道' : ''})`,
      };
    } catch (err) {
      return {
        ok: false,
        latencyMs: Date.now() - started,
        message: err instanceof Error ? err.message : String(err),
      };
    } finally {
      if (conn) {
        await conn.end().catch(() => {});
      }
      if (tempTunnel) {
        await tempTunnel.close().catch(() => {});
      }
    }
  }

  async disconnect(connectionId: string): Promise<void> {
    const existing = this.pools.get(connectionId);
    if (existing) {
      this.pools.delete(connectionId);
      await existing.pool.end().catch(() => {});
    }
    await sshTunnelManager.closeTunnel(connectionId);
  }

  async disconnectAll(): Promise<void> {
    const all = Array.from(this.pools.values());
    this.pools.clear();
    await Promise.all(all.map((e) => e.pool.end().catch(() => {})));
  }

  async listDatabases(profile: ConnectionProfile): Promise<DatabaseInfo[]> {
    const pool = await this.getPool(profile);
    const [rows] = await pool.query<RowDataPacket[]>(
      `SELECT
        s.SCHEMA_NAME AS name,
        s.DEFAULT_CHARACTER_SET_NAME AS charset,
        s.DEFAULT_COLLATION_NAME AS collation,
        COUNT(t.TABLE_NAME) AS tableCount
      FROM information_schema.SCHEMATA s
      LEFT JOIN information_schema.TABLES t
        ON s.SCHEMA_NAME = t.TABLE_SCHEMA AND t.TABLE_TYPE = 'BASE TABLE'
      GROUP BY s.SCHEMA_NAME, s.DEFAULT_CHARACTER_SET_NAME, s.DEFAULT_COLLATION_NAME
      ORDER BY s.SCHEMA_NAME ASC`
    );
    return rows.map((r) => ({
      name: String(r.name),
      charset: r.charset ? String(r.charset) : undefined,
      collation: r.collation ? String(r.collation) : undefined,
      tableCount: Number(r.tableCount ?? 0),
    }));
  }

  async createDatabase(
    profile: ConnectionProfile,
    name: string,
    charset = 'utf8mb4',
    collation = 'utf8mb4_unicode_ci'
  ): Promise<ExecuteSqlResult> {
    const sql = `CREATE DATABASE ${quoteId(name)} CHARACTER SET ${charset} COLLATE ${collation};`;
    return this.executeSql(profile, sql);
  }

  async listTables(profile: ConnectionProfile, database: string): Promise<TableSummary[]> {
    const pool = await this.getPool(profile);
    const [rows] = await pool.query<RowDataPacket[]>(
      `SELECT
        TABLE_NAME AS name,
        ENGINE AS engine,
        TABLE_ROWS AS rowCount,
        DATA_LENGTH AS dataLength,
        TABLE_COMMENT AS comment,
        CREATE_TIME AS createTime,
        UPDATE_TIME AS updateTime
      FROM information_schema.TABLES
      WHERE TABLE_SCHEMA = ? AND TABLE_TYPE = 'BASE TABLE'
      ORDER BY TABLE_NAME ASC`,
      [database]
    );
    return rows.map((r) => ({
      name: String(r.name),
      engine: String(r.engine ?? 'InnoDB'),
      rows: Number(r.rowCount ?? 0),
      dataLength: Number(r.dataLength ?? 0),
      comment: String(r.comment ?? ''),
      createTime: r.createTime ? String(r.createTime) : undefined,
      updateTime: r.updateTime ? String(r.updateTime) : undefined,
    }));
  }

  async getTableSchema(
    profile: ConnectionProfile,
    database: string,
    table: string
  ): Promise<TableSchema> {
    const pool = await this.getPool(profile);

    const [tableRows] = await pool.query<RowDataPacket[]>(
      `SELECT ENGINE, TABLE_COLLATION, TABLE_COMMENT
       FROM information_schema.TABLES
       WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ?`,
      [database, table]
    );

    const tableMeta = tableRows[0] ?? {};
    const collation = String(tableMeta.TABLE_COLLATION ?? 'utf8mb4_unicode_ci');
    const charset = collation.split('_')[0] || 'utf8mb4';

    const [colRows] = await pool.query<RowDataPacket[]>(
      `SELECT
        COLUMN_NAME,
        COLUMN_TYPE,
        IS_NULLABLE,
        COLUMN_KEY,
        COLUMN_DEFAULT,
        EXTRA,
        COLUMN_COMMENT
      FROM information_schema.COLUMNS
      WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ?
      ORDER BY ORDINAL_POSITION ASC`,
      [database, table]
    );

    const columns: ColumnDef[] = colRows.map((row, idx) => {
      const parsed = parseColumnType(String(row.COLUMN_TYPE ?? 'VARCHAR(64)'));
      const extra = String(row.EXTRA ?? '');
      const rawDefault = row.COLUMN_DEFAULT;
      const defaultStr = rawDefault === null || rawDefault === undefined ? undefined : String(rawDefault);
      const isExprDefault =
        /DEFAULT_GENERATED/i.test(extra) ||
        (defaultStr !== undefined && /^CURRENT_TIMESTAMP/i.test(defaultStr));

      return {
        key: `col_${idx}_${String(row.COLUMN_NAME)}`,
        originalName: String(row.COLUMN_NAME),
        name: String(row.COLUMN_NAME),
        type: parsed.type,
        length: parsed.length,
        nullable: String(row.IS_NULLABLE).toUpperCase() === 'YES',
        primaryKey: String(row.COLUMN_KEY).toUpperCase() === 'PRI',
        autoIncrement: /auto_increment/i.test(extra),
        unsigned: parsed.unsigned,
        defaultValue: defaultStr,
        defaultExpression: isExprDefault,
        onUpdateCurrentTimestamp: /on update CURRENT_TIMESTAMP/i.test(extra),
        comment: String(row.COLUMN_COMMENT ?? ''),
      };
    });

    const [idxRows] = await pool.query<RowDataPacket[]>(
      `SELECT
        INDEX_NAME,
        NON_UNIQUE,
        COLUMN_NAME,
        INDEX_TYPE,
        INDEX_COMMENT,
        SEQ_IN_INDEX
      FROM information_schema.STATISTICS
      WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ? AND INDEX_NAME <> 'PRIMARY'
      ORDER BY INDEX_NAME ASC, SEQ_IN_INDEX ASC`,
      [database, table]
    );

    const indexMap = new Map<string, IndexDef>();
    for (const row of idxRows) {
      const name = String(row.INDEX_NAME);
      const existing = indexMap.get(name);
      if (existing) {
        existing.columns.push(String(row.COLUMN_NAME));
      } else {
        const indexType: IndexType =
          String(row.INDEX_TYPE).toUpperCase() === 'FULLTEXT'
            ? 'FULLTEXT'
            : Number(row.NON_UNIQUE) === 0
              ? 'UNIQUE'
              : 'INDEX';
        indexMap.set(name, {
          key: `idx_${name}`,
          originalName: name,
          name,
          type: indexType,
          columns: [String(row.COLUMN_NAME)],
          comment: String(row.INDEX_COMMENT ?? ''),
        });
      }
    }

    let foreignKeys: ForeignKeyDef[] = [];
    try {
      const [fkRows] = await pool.query<RowDataPacket[]>(
        `SELECT
          CONSTRAINT_NAME,
          COLUMN_NAME,
          REFERENCED_TABLE_NAME,
          REFERENCED_COLUMN_NAME
        FROM information_schema.KEY_COLUMN_USAGE
        WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ? AND REFERENCED_TABLE_NAME IS NOT NULL
        ORDER BY CONSTRAINT_NAME ASC, ORDINAL_POSITION ASC`,
        [database, table]
      );
      foreignKeys = fkRows.map((row) => ({
        constraintName: String(row.CONSTRAINT_NAME),
        columnName: String(row.COLUMN_NAME),
        referencedTable: String(row.REFERENCED_TABLE_NAME),
        referencedColumn: String(row.REFERENCED_COLUMN_NAME),
      }));
    } catch {
      foreignKeys = [];
    }

    return {
      database,
      name: table,
      engine: String(tableMeta.ENGINE ?? 'InnoDB'),
      charset,
      collation,
      comment: String(tableMeta.TABLE_COMMENT ?? ''),
      columns,
      indexes: Array.from(indexMap.values()),
      foreignKeys,
    };
  }

  async queryRows(profile: ConnectionProfile, req: QueryRowsRequest): Promise<QueryRowsResult> {
    const pool = await this.getPool(profile);
    const started = Date.now();

    const schema = await this.getTableSchema(profile, req.database, req.table);
    const colTypes = Object.fromEntries(schema.columns.map((c) => [c.name, c.type]));
    const whereClause = buildWhereClause(req.filters, colTypes);
    const fullTable = qualifyTable(req.database, req.table);

    const orderClause = req.orderBy
      ? `ORDER BY ${quoteId(req.orderBy)} ${req.orderDir === 'DESC' ? 'DESC' : 'ASC'}`
      : '';
    const offset = Math.max(0, (req.page - 1) * req.pageSize);
    const limitClause = `LIMIT ${Math.max(1, Math.min(req.pageSize, 1000))} OFFSET ${offset}`;

    const countSql = `SELECT COUNT(*) AS total FROM ${fullTable} ${whereClause};`;
    const dataSql = `SELECT * FROM ${fullTable} ${whereClause} ${orderClause} ${limitClause};`.replace(
      /\s+/g,
      ' '
    );

    const [countRows] = await pool.query<RowDataPacket[]>(countSql);
    const total = Number(countRows[0]?.total ?? 0);

    const [rows, fields] = await pool.query<RowDataPacket[]>(dataSql);
    const columns =
      fields && fields.length > 0
        ? fields.map((f) => f.name)
        : schema.columns.map((c) => c.name);

    return {
      columns,
      rows: normalizeRows(rows),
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
    const pool = await this.getPool(profile);
    const started = Date.now();
    const conn = await pool.getConnection();
    try {
      if (database) {
        await conn.query(`USE ${quoteId(database)}`);
      }
      const [result, fields] = await conn.query(sql);
      const durationMs = Date.now() - started;

      if (Array.isArray(result)) {
        // Could be SELECT rows OR multipleStatements results
        const first = result[0];
        if (Array.isArray(first)) {
          const lastResultSet = [...result].reverse().find((r) => Array.isArray(r)) as
            | RowDataPacket[]
            | undefined;
          const rows = lastResultSet ? normalizeRows(lastResultSet) : [];
          const columns = rows.length > 0 ? Object.keys(rows[0]) : [];
          return {
            ok: true,
            durationMs,
            columns,
            rows,
            affectedRows: rows.length,
            message: `执行成功，返回 ${rows.length} 行`,
          };
        }
        if (first && typeof first === 'object' && 'affectedRows' in first) {
          const totalAffected = (result as ResultSetHeader[]).reduce(
            (sum, item) => sum + (Number(item?.affectedRows) || 0),
            0
          );
          return {
            ok: true,
            durationMs,
            affectedRows: totalAffected,
            message: `多语句执行成功，共影响 ${totalAffected} 行`,
          };
        }

        const rows = normalizeRows(result as RowDataPacket[]);
        const columns =
          Array.isArray(fields) && fields.length > 0
            ? (fields as { name: string }[]).map((f) => f.name)
            : rows.length > 0
              ? Object.keys(rows[0])
              : [];
        return {
          ok: true,
          durationMs,
          columns,
          rows,
          affectedRows: rows.length,
          message: `查询成功，返回 ${rows.length} 行`,
        };
      }

      const header = result as ResultSetHeader;
      return {
        ok: true,
        durationMs,
        affectedRows: header.affectedRows ?? 0,
        insertId: header.insertId,
        message: `执行成功，影响 ${header.affectedRows ?? 0} 行`,
      };
    } finally {
      conn.release();
    }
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
      chunkSize
    );

    if (sqlChunks.length === 0) {
      throw new Error('没有启用任何可生成的字段，请至少启用一个字段规则');
    }

    const pool = await this.getPool(profile);
    const conn = await pool.getConnection();
    let insertedRows = 0;

    try {
      await conn.beginTransaction();
      for (const chunkSql of sqlChunks) {
        const [res] = await conn.query<ResultSetHeader>(chunkSql);
        insertedRows += res.affectedRows ?? 0;
      }
      await conn.commit();
    } catch (err) {
      await conn.rollback().catch(() => {});
      throw err;
    } finally {
      conn.release();
    }

    const previewRows = generatedRows.slice(0, 3);
    const sampleSql = buildBatchInsertSqlChunks(
      req.database,
      req.table,
      schema.columns,
      previewRows,
      3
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
      chunkSize
    );
    if (sqlChunks.length === 0) {
      throw new Error('未能生成有效的 INSERT 语句，请检查列映射');
    }

    const pool = await this.getPool(profile);
    const conn = await pool.getConnection();
    let insertedRows = 0;

    try {
      await conn.beginTransaction();
      for (const chunkSql of sqlChunks) {
        const [res] = await conn.query<ResultSetHeader>(chunkSql);
        insertedRows += res.affectedRows ?? 0;
      }
      await conn.commit();
    } catch (err) {
      await conn.rollback().catch(() => {});
      throw err;
    } finally {
      conn.release();
    }

    return {
      insertedRows,
      chunkCount: sqlChunks.length,
      durationMs: Date.now() - started,
    };
  }
}
