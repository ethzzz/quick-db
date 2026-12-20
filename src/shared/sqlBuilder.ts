import type {
  ColumnDef,
  DataSourceType,
  FilterCondition,
  IndexDef,
  SqlDialect,
  TableSchema,
} from './types';

export function isRelationalType(type?: DataSourceType): boolean {
  return type === 'mysql' || type === 'postgres' || type === 'sqlite';
}

export function toSqlDialect(type?: DataSourceType): SqlDialect {
  if (type === 'postgres') return 'postgres';
  if (type === 'sqlite') return 'sqlite';
  return 'mysql';
}

/**
 * Splits a multi-statement SQL script into individual executable statements,
 * respecting single/double/backtick quotes and `--` / `/* *\/` comments.
 */
export function splitSqlStatements(sql: string): string[] {
  const statements: string[] = [];
  let buf = '';
  let inSingle = false;
  let inDouble = false;
  let inBacktick = false;
  let inLineComment = false;
  let inBlockComment = false;

  for (let i = 0; i < sql.length; i++) {
    const ch = sql[i];
    const next = sql[i + 1];

    if (inLineComment) {
      buf += ch;
      if (ch === '\n') inLineComment = false;
      continue;
    }
    if (inBlockComment) {
      buf += ch;
      if (ch === '*' && next === '/') {
        buf += next;
        i += 1;
        inBlockComment = false;
      }
      continue;
    }
    if (inSingle) {
      buf += ch;
      if (ch === "'" && next === "'") {
        buf += next;
        i += 1;
      } else if (ch === '\\' && next) {
        buf += next;
        i += 1;
      } else if (ch === "'") {
        inSingle = false;
      }
      continue;
    }
    if (inDouble) {
      buf += ch;
      if (ch === '"' && next === '"') {
        buf += next;
        i += 1;
      } else if (ch === '"') {
        inDouble = false;
      }
      continue;
    }
    if (inBacktick) {
      buf += ch;
      if (ch === '`' && next === '`') {
        buf += next;
        i += 1;
      } else if (ch === '`') {
        inBacktick = false;
      }
      continue;
    }

    if (ch === '-' && next === '-') {
      inLineComment = true;
      buf += ch + next;
      i += 1;
      continue;
    }
    if (ch === '/' && next === '*') {
      inBlockComment = true;
      buf += ch + next;
      i += 1;
      continue;
    }
    if (ch === "'") {
      inSingle = true;
      buf += ch;
      continue;
    }
    if (ch === '"') {
      inDouble = true;
      buf += ch;
      continue;
    }
    if (ch === '`') {
      inBacktick = true;
      buf += ch;
      continue;
    }
    if (ch === ';') {
      const trimmed = buf.trim();
      if (trimmed) statements.push(trimmed);
      buf = '';
      continue;
    }
    buf += ch;
  }

  const tail = buf.trim();
  if (tail) statements.push(tail);
  return statements.filter((s) => {
    const stripped = s
      .replace(/--[^\n]*/g, '')
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .trim();
    return stripped.length > 0;
  });
}

const NUMERIC_TYPES = new Set([
  'TINYINT',
  'SMALLINT',
  'MEDIUMINT',
  'INT',
  'INTEGER',
  'BIGINT',
  'SERIAL',
  'BIGSERIAL',
  'SMALLSERIAL',
  'DECIMAL',
  'NUMERIC',
  'FLOAT',
  'DOUBLE',
  'DOUBLE PRECISION',
  'REAL',
  'BIT',
]);

const BOOLEAN_TYPES = new Set(['BOOLEAN', 'BOOL']);

const EXPRESSION_DEFAULTS = new Set([
  'CURRENT_TIMESTAMP',
  'CURRENT_TIMESTAMP()',
  'NOW()',
  'CURRENT_DATE',
  'CURRENT_DATE()',
  'GEN_RANDOM_UUID()',
  'UUID_GENERATE_V4()',
]);

export function quoteId(identifier: string, dialect: SqlDialect = 'mysql'): string {
  if (dialect === 'postgres' || dialect === 'sqlite') {
    return `"${identifier.replace(/"/g, '""')}"`;
  }
  return `\`${identifier.replace(/`/g, '``')}\``;
}

export function qualifyTable(
  database: string,
  table: string,
  dialect: SqlDialect = 'mysql'
): string {
  if (dialect === 'sqlite') {
    if (database && database !== 'main') {
      return `${quoteId(database, 'sqlite')}.${quoteId(table, 'sqlite')}`;
    }
    return quoteId(table, 'sqlite');
  }
  if (dialect === 'postgres') {
    if (table.includes('.')) {
      const [schema, tbl] = table.split('.', 2);
      return `${quoteId(schema, 'postgres')}.${quoteId(tbl, 'postgres')}`;
    }
    return quoteId(table, 'postgres');
  }
  return `${quoteId(database, 'mysql')}.${quoteId(table, 'mysql')}`;
}

export function escapeSqlString(value: string, dialect: SqlDialect = 'mysql'): string {
  if (dialect === 'postgres' || dialect === 'sqlite') {
    return `'${value.replace(/'/g, "''")}'`;
  }
  return `'${value
    .replace(/\\/g, '\\\\')
    .replace(/'/g, "\\'")
    .replace(/\n/g, '\\n')
    .replace(/\r/g, '\\r')
    .replace(/\0/g, '\\0')}'`;
}

export function formatSqlLiteral(
  value: unknown,
  columnType?: string,
  dialect: SqlDialect = 'mysql'
): string {
  if (value === null || value === undefined) {
    return 'NULL';
  }
  const upperType = columnType?.toUpperCase().split('(')[0].trim();

  if (typeof value === 'boolean') {
    if (dialect === 'postgres' && (!upperType || BOOLEAN_TYPES.has(upperType))) {
      return value ? 'TRUE' : 'FALSE';
    }
    return value ? '1' : '0';
  }
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return 'NULL';
    if (dialect === 'postgres' && upperType && BOOLEAN_TYPES.has(upperType)) {
      return value ? 'TRUE' : 'FALSE';
    }
    return String(value);
  }
  if (typeof value === 'object') {
    return escapeSqlString(JSON.stringify(value), dialect);
  }

  const str = String(value);
  if (dialect === 'postgres' && upperType && BOOLEAN_TYPES.has(upperType)) {
    const low = str.trim().toLowerCase();
    if (low === 'true' || low === '1' || low === 't') return 'TRUE';
    if (low === 'false' || low === '0' || low === 'f') return 'FALSE';
  }
  if (upperType && NUMERIC_TYPES.has(upperType) && str !== '' && !Number.isNaN(Number(str))) {
    return str;
  }
  return escapeSqlString(str, dialect);
}

export function formatColumnType(col: ColumnDef, dialect: SqlDialect = 'mysql'): string {
  let baseType = col.type.trim().toUpperCase();
  const len = col.length?.trim();

  if (dialect === 'sqlite') {
    if (col.primaryKey && col.autoIncrement) {
      return 'INTEGER';
    }
    if (['BIGINT', 'INT', 'TINYINT', 'SMALLINT', 'MEDIUMINT', 'BIGSERIAL', 'SERIAL', 'SMALLSERIAL'].includes(baseType)) {
      return 'INTEGER';
    }
    if (['DOUBLE', 'DOUBLE PRECISION', 'FLOAT'].includes(baseType)) {
      return 'REAL';
    }
    if (baseType === 'DECIMAL') {
      return 'NUMERIC';
    }
    if (['MEDIUMTEXT', 'LONGTEXT', 'CHAR', 'VARCHAR', 'JSONB', 'UUID', 'TIMESTAMPTZ'].includes(baseType)) {
      return 'TEXT';
    }
    if (baseType === 'BYTEA' || baseType === 'VARBINARY') {
      return 'BLOB';
    }
    return baseType || 'TEXT';
  }

  if (dialect === 'postgres') {
    if (col.autoIncrement && !baseType.includes('SERIAL')) {
      if (baseType === 'BIGINT') baseType = 'BIGSERIAL';
      else if (baseType === 'INT' || baseType === 'INTEGER') baseType = 'SERIAL';
      else if (baseType === 'SMALLINT') baseType = 'SMALLSERIAL';
    } else if (baseType === 'DATETIME') {
      baseType = 'TIMESTAMP';
    } else if (baseType === 'TINYINT') {
      baseType = 'SMALLINT';
    } else if (baseType === 'DECIMAL') {
      baseType = 'NUMERIC';
    } else if (baseType === 'DOUBLE') {
      baseType = 'DOUBLE PRECISION';
    } else if (baseType === 'LONGTEXT' || baseType === 'MEDIUMTEXT') {
      baseType = 'TEXT';
    }
    const allowsLength = new Set(['VARCHAR', 'CHAR', 'NUMERIC', 'BIT', 'VARBIT']);
    return len && allowsLength.has(baseType) ? `${baseType}(${len})` : baseType;
  }

  let typePart = len ? `${baseType}(${len})` : baseType;
  if (col.unsigned && NUMERIC_TYPES.has(baseType)) {
    typePart += ' UNSIGNED';
  }
  return typePart;
}

export function formatColumnDefinition(
  col: ColumnDef,
  dialect: SqlDialect = 'mysql',
  opts?: { inlinePrimaryKey?: boolean }
): string {
  const parts: string[] = [quoteId(col.name.trim(), dialect), formatColumnType(col, dialect)];

  if (dialect === 'sqlite') {
    if (opts?.inlinePrimaryKey && col.primaryKey) {
      parts.push(col.autoIncrement ? 'PRIMARY KEY AUTOINCREMENT' : 'PRIMARY KEY');
    }
    if (!col.nullable) {
      parts.push('NOT NULL');
    }
    if (!col.autoIncrement && col.defaultValue !== undefined && col.defaultValue !== '') {
      const trimmed = col.defaultValue.trim();
      const upper = trimmed.toUpperCase();
      if (upper === 'NULL') {
        if (col.nullable) parts.push('DEFAULT NULL');
      } else if (col.defaultExpression || EXPRESSION_DEFAULTS.has(upper)) {
        if (upper === 'CURRENT_TIMESTAMP' || upper === 'CURRENT_DATE' || upper === 'CURRENT_TIME') {
          parts.push(`DEFAULT ${upper}`);
        } else if (trimmed.startsWith('(') && trimmed.endsWith(')')) {
          parts.push(`DEFAULT ${trimmed}`);
        } else {
          parts.push(`DEFAULT (${trimmed})`);
        }
      } else {
        parts.push(`DEFAULT ${formatSqlLiteral(col.defaultValue, col.type, 'sqlite')}`);
      }
    }
    return parts.join(' ');
  }

  parts.push(col.nullable ? 'NULL' : 'NOT NULL');

  if (dialect === 'mysql') {
    if (col.autoIncrement) {
      parts.push('AUTO_INCREMENT');
    } else if (col.defaultValue !== undefined && col.defaultValue !== '') {
      const trimmed = col.defaultValue.trim();
      const upper = trimmed.toUpperCase();
      if (upper === 'NULL') {
        if (col.nullable) parts.push('DEFAULT NULL');
      } else if (col.defaultExpression || EXPRESSION_DEFAULTS.has(upper)) {
        parts.push(`DEFAULT ${trimmed}`);
      } else {
        parts.push(`DEFAULT ${escapeSqlString(col.defaultValue, dialect)}`);
      }
    }
    if (col.onUpdateCurrentTimestamp) {
      parts.push('ON UPDATE CURRENT_TIMESTAMP');
    }
    if (col.comment && col.comment.trim() !== '') {
      parts.push(`COMMENT ${escapeSqlString(col.comment.trim(), dialect)}`);
    }
  } else {
    const isSerial = formatColumnType(col, 'postgres').includes('SERIAL');
    if (!isSerial && col.defaultValue !== undefined && col.defaultValue !== '') {
      const trimmed = col.defaultValue.trim();
      const upper = trimmed.toUpperCase();
      if (upper === 'NULL') {
        if (col.nullable) parts.push('DEFAULT NULL');
      } else if (
        col.defaultExpression ||
        EXPRESSION_DEFAULTS.has(upper) ||
        trimmed.includes('::') ||
        /^[a-z_]+\(.*\)$/i.test(trimmed)
      ) {
        parts.push(`DEFAULT ${trimmed}`);
      } else {
        parts.push(`DEFAULT ${formatSqlLiteral(col.defaultValue, col.type, 'postgres')}`);
      }
    }
  }

  return parts.join(' ');
}

function formatIndexClause(idx: IndexDef): string {
  const cols = idx.columns.map((c) => quoteId(c, 'mysql')).join(', ');
  const prefix =
    idx.type === 'UNIQUE'
      ? 'UNIQUE KEY'
      : idx.type === 'FULLTEXT'
        ? 'FULLTEXT KEY'
        : 'KEY';
  const commentPart = idx.comment?.trim()
    ? ` COMMENT ${escapeSqlString(idx.comment.trim(), 'mysql')}`
    : '';
  return `${prefix} ${quoteId(idx.name.trim(), 'mysql')} (${cols})${commentPart}`;
}

function formatPgCreateIndex(fullTable: string, idx: IndexDef): string {
  const cols = idx.columns.map((c) => quoteId(c, 'postgres')).join(', ');
  const unique = idx.type === 'UNIQUE' ? 'UNIQUE ' : '';
  return `CREATE ${unique}INDEX ${quoteId(idx.name.trim(), 'postgres')} ON ${fullTable} (${cols});`;
}

export interface GeneratedDdl {
  sql: string;
  rollbackHint: string;
  hasChanges: boolean;
  warnings: string[];
}

export function buildCreateTableSql(
  schema: TableSchema,
  dialect: SqlDialect = 'mysql'
): GeneratedDdl {
  const warnings: string[] = [];
  const validColumns = schema.columns.filter((c) => c.name.trim() !== '');
  if (!schema.name.trim()) {
    return {
      sql: '-- 请先填写表名',
      rollbackHint: '',
      hasChanges: false,
      warnings: ['表名不能为空'],
    };
  }
  if (validColumns.length === 0) {
    return {
      sql: '-- 请至少添加一个字段',
      rollbackHint: '',
      hasChanges: false,
      warnings: ['表至少需要一个字段'],
    };
  }

  const pkColDefs = validColumns.filter((c) => c.primaryKey);
  const sqliteInlineAutoPk =
    dialect === 'sqlite' && pkColDefs.length === 1 && pkColDefs[0].autoIncrement;

  const lines: string[] = validColumns.map(
    (col) =>
      `  ${formatColumnDefinition(col, dialect, {
        inlinePrimaryKey: sqliteInlineAutoPk && col.primaryKey,
      })}`
  );
  const pkCols = pkColDefs.map((c) => quoteId(c.name.trim(), dialect));
  if (pkCols.length > 0 && !sqliteInlineAutoPk) {
    lines.push(`  PRIMARY KEY (${pkCols.join(', ')})`);
  } else if (pkCols.length === 0) {
    warnings.push('当前表未设置主键（建议设置自增主键 id 以方便后续行级编辑）');
  }

  const fullTable = qualifyTable(schema.database, schema.name.trim(), dialect);

  if (dialect === 'sqlite') {
    const statements: string[] = [`CREATE TABLE ${fullTable} (\n${lines.join(',\n')}\n);`];
    for (const idx of schema.indexes) {
      if (idx.name.trim() && idx.columns.length > 0) {
        const cols = idx.columns.map((c) => quoteId(c, 'sqlite')).join(', ');
        const unique = idx.type === 'UNIQUE' ? 'UNIQUE ' : '';
        statements.push(
          `CREATE ${unique}INDEX ${quoteId(idx.name.trim(), 'sqlite')} ON ${fullTable} (${cols});`
        );
      }
    }
    return {
      sql: statements.join('\n'),
      rollbackHint: `DROP TABLE IF EXISTS ${fullTable};`,
      hasChanges: true,
      warnings,
    };
  }

  if (dialect === 'postgres') {
    const statements: string[] = [`CREATE TABLE ${fullTable} (\n${lines.join(',\n')}\n);`];
    if (schema.comment?.trim()) {
      statements.push(
        `COMMENT ON TABLE ${fullTable} IS ${escapeSqlString(schema.comment.trim(), 'postgres')};`
      );
    }
    for (const col of validColumns) {
      if (col.comment?.trim()) {
        statements.push(
          `COMMENT ON COLUMN ${fullTable}.${quoteId(col.name.trim(), 'postgres')} IS ${escapeSqlString(col.comment.trim(), 'postgres')};`
        );
      }
    }
    for (const idx of schema.indexes) {
      if (idx.name.trim() && idx.columns.length > 0) {
        statements.push(formatPgCreateIndex(fullTable, idx));
      }
    }
    return {
      sql: statements.join('\n'),
      rollbackHint: `DROP TABLE IF EXISTS ${fullTable};`,
      hasChanges: true,
      warnings,
    };
  }

  for (const idx of schema.indexes) {
    if (idx.name.trim() && idx.columns.length > 0) {
      lines.push(`  ${formatIndexClause(idx)}`);
    }
  }

  const tableOptions: string[] = [];
  if (schema.engine) tableOptions.push(`ENGINE=${schema.engine}`);
  if (schema.charset) tableOptions.push(`DEFAULT CHARSET=${schema.charset}`);
  if (schema.collation) tableOptions.push(`COLLATE=${schema.collation}`);
  if (schema.comment?.trim()) {
    tableOptions.push(`COMMENT=${escapeSqlString(schema.comment.trim(), 'mysql')}`);
  }

  const sql = `CREATE TABLE ${fullTable} (\n${lines.join(',\n')}\n) ${tableOptions.join(' ')};`;
  const rollbackHint = `DROP TABLE IF EXISTS ${fullTable};`;

  return {
    sql,
    rollbackHint,
    hasChanges: true,
    warnings,
  };
}

function isColumnEqual(a: ColumnDef, b: ColumnDef): boolean {
  return (
    a.name.trim() === b.name.trim() &&
    a.type.trim().toUpperCase() === b.type.trim().toUpperCase() &&
    (a.length?.trim() || '') === (b.length?.trim() || '') &&
    a.nullable === b.nullable &&
    a.autoIncrement === b.autoIncrement &&
    a.unsigned === b.unsigned &&
    (a.defaultValue ?? '') === (b.defaultValue ?? '') &&
    Boolean(a.defaultExpression) === Boolean(b.defaultExpression) &&
    Boolean(a.onUpdateCurrentTimestamp) === Boolean(b.onUpdateCurrentTimestamp) &&
    (a.comment?.trim() || '') === (b.comment?.trim() || '')
  );
}

function isIndexEqual(a: IndexDef, b: IndexDef): boolean {
  return (
    a.name.trim() === b.name.trim() &&
    a.type === b.type &&
    a.columns.join(',') === b.columns.join(',') &&
    (a.comment?.trim() || '') === (b.comment?.trim() || '')
  );
}

function buildPgAlterTableSql(original: TableSchema, next: TableSchema): GeneratedDdl {
  const stmts: string[] = [];
  const rollbackStmts: string[] = [];
  const warnings: string[] = [];
  const origTable = qualifyTable(original.database, original.name, 'postgres');
  const nextTable = qualifyTable(next.database, next.name.trim() || original.name, 'postgres');

  const origColsByName = new Map(original.columns.map((c) => [c.name, c]));
  const nextOrigNames = new Set(
    next.columns.filter((c) => c.originalName).map((c) => c.originalName as string)
  );

  // 1. Dropped columns
  for (const origCol of original.columns) {
    if (!nextOrigNames.has(origCol.name)) {
      stmts.push(`ALTER TABLE ${origTable} DROP COLUMN ${quoteId(origCol.name, 'postgres')};`);
      rollbackStmts.push(
        `ALTER TABLE ${nextTable} ADD COLUMN ${formatColumnDefinition(origCol, 'postgres')};`
      );
      warnings.push(`将删除字段 "${origCol.name}"，该列现有数据将不可恢复`);
    }
  }

  // 2. Added / renamed / modified columns
  for (const col of next.columns) {
    if (!col.name.trim()) continue;
    const origCol = col.originalName ? origColsByName.get(col.originalName) : undefined;
    if (!origCol) {
      stmts.push(`ALTER TABLE ${origTable} ADD COLUMN ${formatColumnDefinition(col, 'postgres')};`);
      rollbackStmts.push(`ALTER TABLE ${nextTable} DROP COLUMN ${quoteId(col.name.trim(), 'postgres')};`);
      if (col.comment?.trim()) {
        stmts.push(
          `COMMENT ON COLUMN ${origTable}.${quoteId(col.name.trim(), 'postgres')} IS ${escapeSqlString(col.comment.trim(), 'postgres')};`
        );
      }
      continue;
    }

    if (origCol.name !== col.name.trim()) {
      stmts.push(
        `ALTER TABLE ${origTable} RENAME COLUMN ${quoteId(origCol.name, 'postgres')} TO ${quoteId(col.name.trim(), 'postgres')};`
      );
      rollbackStmts.push(
        `ALTER TABLE ${nextTable} RENAME COLUMN ${quoteId(col.name.trim(), 'postgres')} TO ${quoteId(origCol.name, 'postgres')};`
      );
    }

    const colId = quoteId(col.name.trim(), 'postgres');
    const origType = formatColumnType(origCol, 'postgres');
    const nextType = formatColumnType(col, 'postgres');
    if (origType !== nextType) {
      stmts.push(`ALTER TABLE ${origTable} ALTER COLUMN ${colId} TYPE ${nextType};`);
      rollbackStmts.push(`ALTER TABLE ${nextTable} ALTER COLUMN ${colId} TYPE ${origType};`);
    }
    if (origCol.nullable !== col.nullable) {
      stmts.push(
        `ALTER TABLE ${origTable} ALTER COLUMN ${colId} ${col.nullable ? 'DROP NOT NULL' : 'SET NOT NULL'};`
      );
      rollbackStmts.push(
        `ALTER TABLE ${nextTable} ALTER COLUMN ${colId} ${origCol.nullable ? 'DROP NOT NULL' : 'SET NOT NULL'};`
      );
    }
    if ((origCol.defaultValue ?? '') !== (col.defaultValue ?? '')) {
      if (col.defaultValue && col.defaultValue.trim() !== '') {
        const trimmed = col.defaultValue.trim();
        const defExpr =
          col.defaultExpression || EXPRESSION_DEFAULTS.has(trimmed.toUpperCase())
            ? trimmed
            : formatSqlLiteral(col.defaultValue, col.type, 'postgres');
        stmts.push(`ALTER TABLE ${origTable} ALTER COLUMN ${colId} SET DEFAULT ${defExpr};`);
      } else {
        stmts.push(`ALTER TABLE ${origTable} ALTER COLUMN ${colId} DROP DEFAULT;`);
      }
    }
    if ((origCol.comment?.trim() || '') !== (col.comment?.trim() || '')) {
      stmts.push(
        `COMMENT ON COLUMN ${origTable}.${colId} IS ${escapeSqlString(col.comment?.trim() || '', 'postgres')};`
      );
    }
  }

  // 3. Indexes
  const origIdxMap = new Map(original.indexes.map((i) => [i.name, i]));
  const nextOrigIdxNames = new Set(
    next.indexes.filter((i) => i.originalName).map((i) => i.originalName as string)
  );
  for (const origIdx of original.indexes) {
    if (!nextOrigIdxNames.has(origIdx.name)) {
      stmts.push(`DROP INDEX IF EXISTS ${quoteId(origIdx.name, 'postgres')};`);
      rollbackStmts.push(formatPgCreateIndex(nextTable, origIdx));
    }
  }
  for (const idx of next.indexes) {
    if (!idx.name.trim() || idx.columns.length === 0) continue;
    const origIdx = idx.originalName ? origIdxMap.get(idx.originalName) : undefined;
    if (!origIdx) {
      stmts.push(formatPgCreateIndex(origTable, idx));
      rollbackStmts.push(`DROP INDEX IF EXISTS ${quoteId(idx.name.trim(), 'postgres')};`);
    } else if (!isIndexEqual(origIdx, idx)) {
      stmts.push(`DROP INDEX IF EXISTS ${quoteId(origIdx.name, 'postgres')};`);
      stmts.push(formatPgCreateIndex(origTable, idx));
    }
  }

  // 4. Table comment & rename
  if ((original.comment || '') !== (next.comment || '')) {
    stmts.push(
      `COMMENT ON TABLE ${origTable} IS ${escapeSqlString(next.comment || '', 'postgres')};`
    );
  }
  if (original.name !== next.name.trim() && next.name.trim()) {
    const bareNewName = next.name.includes('.') ? next.name.split('.').pop()! : next.name.trim();
    const bareOldName = original.name.includes('.') ? original.name.split('.').pop()! : original.name;
    stmts.push(`ALTER TABLE ${origTable} RENAME TO ${quoteId(bareNewName, 'postgres')};`);
    rollbackStmts.push(`ALTER TABLE ${nextTable} RENAME TO ${quoteId(bareOldName, 'postgres')};`);
  }

  if (stmts.length === 0) {
    return {
      sql: '-- 表结构未发生变化',
      rollbackHint: '',
      hasChanges: false,
      warnings: [],
    };
  }

  return {
    sql: stmts.join('\n'),
    rollbackHint: rollbackStmts.join('\n'),
    hasChanges: true,
    warnings,
  };
}

function buildSqliteAlterTableSql(original: TableSchema, next: TableSchema): GeneratedDdl {
  const stmts: string[] = [];
  const rollbackStmts: string[] = [];
  const warnings: string[] = [];
  const origTable = qualifyTable(original.database, original.name, 'sqlite');
  const targetName = next.name.trim() || original.name;
  const nextTable = qualifyTable(next.database, targetName, 'sqlite');

  const origColsByName = new Map(original.columns.map((c) => [c.name, c]));
  const nextOrigNames = new Set(
    next.columns.filter((c) => c.originalName).map((c) => c.originalName as string)
  );

  // Check if any existing column changed type / nullability / default / PK (requires SQLite table rebuild)
  const origPks = original.columns.filter((c) => c.primaryKey).map((c) => c.name);
  const nextPks = next.columns.filter((c) => c.primaryKey && c.name.trim()).map((c) => c.name.trim());
  let needsTableRebuild = origPks.join(',') !== nextPks.join(',');

  if (!needsTableRebuild) {
    for (const col of next.columns) {
      if (!col.name.trim() || !col.originalName) continue;
      const origCol = origColsByName.get(col.originalName);
      if (!origCol) continue;
      const origType = formatColumnType(origCol, 'sqlite');
      const nextType = formatColumnType(col, 'sqlite');
      if (
        origType !== nextType ||
        origCol.nullable !== col.nullable ||
        origCol.autoIncrement !== col.autoIncrement ||
        (origCol.defaultValue ?? '') !== (col.defaultValue ?? '')
      ) {
        needsTableRebuild = true;
        break;
      }
    }
  }

  if (needsTableRebuild) {
    const tmpName = `__quickdb_rebuild_${targetName}`;
    const tmpSchema: TableSchema = {
      ...next,
      name: tmpName,
      indexes: [],
    };
    const tmpCreate = buildCreateTableSql(tmpSchema, 'sqlite');
    const tmpTable = qualifyTable(next.database, tmpName, 'sqlite');

    // Map columns that can be copied from original -> new table
    const dstCols: string[] = [];
    const srcExprs: string[] = [];
    for (const col of next.columns) {
      if (!col.name.trim()) continue;
      const origCol = col.originalName ? origColsByName.get(col.originalName) : undefined;
      if (origCol) {
        dstCols.push(quoteId(col.name.trim(), 'sqlite'));
        srcExprs.push(quoteId(origCol.name, 'sqlite'));
      }
    }

    const rebuildLines: string[] = [
      'PRAGMA foreign_keys = OFF;',
      'BEGIN TRANSACTION;',
      tmpCreate.sql,
    ];
    if (dstCols.length > 0) {
      rebuildLines.push(
        `INSERT INTO ${tmpTable} (${dstCols.join(', ')}) SELECT ${srcExprs.join(', ')} FROM ${origTable};`
      );
    }
    rebuildLines.push(`DROP TABLE ${origTable};`);
    rebuildLines.push(`ALTER TABLE ${tmpTable} RENAME TO ${quoteId(targetName, 'sqlite')};`);
    for (const idx of next.indexes) {
      if (idx.name.trim() && idx.columns.length > 0) {
        const cols = idx.columns.map((c) => quoteId(c, 'sqlite')).join(', ');
        const unique = idx.type === 'UNIQUE' ? 'UNIQUE ' : '';
        rebuildLines.push(
          `CREATE ${unique}INDEX ${quoteId(idx.name.trim(), 'sqlite')} ON ${nextTable} (${cols});`
        );
      }
    }
    rebuildLines.push('COMMIT;', 'PRAGMA foreign_keys = ON;');

    warnings.push(
      'SQLite 不支持直接修改已有列的类型/可空/默认值/主键，QuickDB 已自动生成安全的事务级重建迁移脚本。'
    );
    for (const origCol of original.columns) {
      if (!nextOrigNames.has(origCol.name)) {
        warnings.push(`将删除字段 "${origCol.name}"，该列现有数据将不可恢复`);
      }
    }
    return {
      sql: rebuildLines.join('\n'),
      rollbackHint: `-- 重建迁移在事务内原子执行；如需还原请使用执行前导出的 .sql 备份文件`,
      hasChanges: true,
      warnings,
    };
  }

  // Native SQLite ALTER TABLE operations (3.35+)
  for (const origCol of original.columns) {
    if (!nextOrigNames.has(origCol.name)) {
      stmts.push(`ALTER TABLE ${origTable} DROP COLUMN ${quoteId(origCol.name, 'sqlite')};`);
      rollbackStmts.push(
        `ALTER TABLE ${nextTable} ADD COLUMN ${formatColumnDefinition(origCol, 'sqlite')};`
      );
      warnings.push(`将删除字段 "${origCol.name}"，该列现有数据将不可恢复`);
    }
  }

  for (const col of next.columns) {
    if (!col.name.trim()) continue;
    const origCol = col.originalName ? origColsByName.get(col.originalName) : undefined;
    if (!origCol) {
      if (!col.nullable && (col.defaultValue === undefined || col.defaultValue === '')) {
        warnings.push(`SQLite 新增非空列 "${col.name}" 时，若表内已有数据需同时指定默认值`);
      }
      stmts.push(`ALTER TABLE ${origTable} ADD COLUMN ${formatColumnDefinition(col, 'sqlite')};`);
      rollbackStmts.push(`ALTER TABLE ${nextTable} DROP COLUMN ${quoteId(col.name.trim(), 'sqlite')};`);
      continue;
    }
    if (origCol.name !== col.name.trim()) {
      stmts.push(
        `ALTER TABLE ${origTable} RENAME COLUMN ${quoteId(origCol.name, 'sqlite')} TO ${quoteId(col.name.trim(), 'sqlite')};`
      );
      rollbackStmts.push(
        `ALTER TABLE ${nextTable} RENAME COLUMN ${quoteId(col.name.trim(), 'sqlite')} TO ${quoteId(origCol.name, 'sqlite')};`
      );
    }
  }

  // Indexes
  const origIdxMap = new Map(original.indexes.map((i) => [i.name, i]));
  const nextOrigIdxNames = new Set(
    next.indexes.filter((i) => i.originalName).map((i) => i.originalName as string)
  );
  const formatSqliteIdx = (tbl: string, idx: IndexDef) => {
    const cols = idx.columns.map((c) => quoteId(c, 'sqlite')).join(', ');
    const unique = idx.type === 'UNIQUE' ? 'UNIQUE ' : '';
    return `CREATE ${unique}INDEX ${quoteId(idx.name.trim(), 'sqlite')} ON ${tbl} (${cols});`;
  };

  for (const origIdx of original.indexes) {
    if (!nextOrigIdxNames.has(origIdx.name)) {
      stmts.push(`DROP INDEX IF EXISTS ${quoteId(origIdx.name, 'sqlite')};`);
      rollbackStmts.push(formatSqliteIdx(nextTable, origIdx));
    }
  }
  for (const idx of next.indexes) {
    if (!idx.name.trim() || idx.columns.length === 0) continue;
    const origIdx = idx.originalName ? origIdxMap.get(idx.originalName) : undefined;
    if (!origIdx) {
      stmts.push(formatSqliteIdx(origTable, idx));
      rollbackStmts.push(`DROP INDEX IF EXISTS ${quoteId(idx.name.trim(), 'sqlite')};`);
    } else if (!isIndexEqual(origIdx, idx)) {
      stmts.push(`DROP INDEX IF EXISTS ${quoteId(origIdx.name, 'sqlite')};`);
      stmts.push(formatSqliteIdx(origTable, idx));
    }
  }

  if (original.name !== targetName) {
    stmts.push(`ALTER TABLE ${origTable} RENAME TO ${quoteId(targetName, 'sqlite')};`);
    rollbackStmts.push(`ALTER TABLE ${nextTable} RENAME TO ${quoteId(original.name, 'sqlite')};`);
  }

  if (stmts.length === 0) {
    return {
      sql: '-- 表结构未发生变化',
      rollbackHint: '',
      hasChanges: false,
      warnings: [],
    };
  }

  return {
    sql: stmts.join('\n'),
    rollbackHint: rollbackStmts.join('\n'),
    hasChanges: true,
    warnings,
  };
}

export function buildAlterTableSql(
  original: TableSchema,
  next: TableSchema,
  dialect: SqlDialect = 'mysql'
): GeneratedDdl {
  if (dialect === 'postgres') {
    return buildPgAlterTableSql(original, next);
  }
  if (dialect === 'sqlite') {
    return buildSqliteAlterTableSql(original, next);
  }

  const operations: string[] = [];
  const rollbackOps: string[] = [];
  const warnings: string[] = [];

  const origColsByName = new Map(original.columns.map((c) => [c.name, c]));
  const nextOrigNames = new Set(
    next.columns.filter((c) => c.originalName).map((c) => c.originalName as string)
  );

  for (const origCol of original.columns) {
    if (!nextOrigNames.has(origCol.name)) {
      operations.push(`DROP COLUMN ${quoteId(origCol.name, 'mysql')}`);
      rollbackOps.push(`ADD COLUMN ${formatColumnDefinition(origCol, 'mysql')}`);
      warnings.push(`将删除字段 \`${origCol.name}\`，该列现有数据将不可恢复`);
    }
  }

  next.columns.forEach((col, index) => {
    if (!col.name.trim()) return;
    const prevCol = index > 0 ? next.columns[index - 1] : undefined;
    const positionClause = prevCol?.name.trim()
      ? ` AFTER ${quoteId(prevCol.name.trim(), 'mysql')}`
      : ' FIRST';

    if (!col.originalName) {
      operations.push(`ADD COLUMN ${formatColumnDefinition(col, 'mysql')}${positionClause}`);
      rollbackOps.push(`DROP COLUMN ${quoteId(col.name.trim(), 'mysql')}`);
      return;
    }

    const origCol = origColsByName.get(col.originalName);
    if (!origCol) {
      operations.push(`ADD COLUMN ${formatColumnDefinition(col, 'mysql')}${positionClause}`);
      rollbackOps.push(`DROP COLUMN ${quoteId(col.name.trim(), 'mysql')}`);
      return;
    }

    if (!isColumnEqual(origCol, col)) {
      if (origCol.name !== col.name.trim()) {
        operations.push(
          `CHANGE COLUMN ${quoteId(origCol.name, 'mysql')} ${formatColumnDefinition(col, 'mysql')}`
        );
        rollbackOps.push(
          `CHANGE COLUMN ${quoteId(col.name.trim(), 'mysql')} ${formatColumnDefinition(origCol, 'mysql')}`
        );
      } else {
        operations.push(`MODIFY COLUMN ${formatColumnDefinition(col, 'mysql')}`);
        rollbackOps.push(`MODIFY COLUMN ${formatColumnDefinition(origCol, 'mysql')}`);
      }
    }
  });

  const origPks = original.columns.filter((c) => c.primaryKey).map((c) => c.name);
  const nextPks = next.columns.filter((c) => c.primaryKey && c.name.trim()).map((c) => c.name.trim());
  if (origPks.join(',') !== nextPks.join(',')) {
    if (origPks.length > 0) operations.push('DROP PRIMARY KEY');
    if (nextPks.length > 0) {
      operations.push(`ADD PRIMARY KEY (${nextPks.map((c) => quoteId(c, 'mysql')).join(', ')})`);
    }
    if (nextPks.length > 0) rollbackOps.push('DROP PRIMARY KEY');
    if (origPks.length > 0) {
      rollbackOps.push(`ADD PRIMARY KEY (${origPks.map((c) => quoteId(c, 'mysql')).join(', ')})`);
    }
  }

  const origIndexesByName = new Map(original.indexes.map((i) => [i.name, i]));
  const nextOrigIdxNames = new Set(
    next.indexes.filter((i) => i.originalName).map((i) => i.originalName as string)
  );

  for (const origIdx of original.indexes) {
    if (!nextOrigIdxNames.has(origIdx.name)) {
      operations.push(`DROP INDEX ${quoteId(origIdx.name, 'mysql')}`);
      rollbackOps.push(`ADD ${formatIndexClause(origIdx)}`);
    }
  }

  for (const idx of next.indexes) {
    if (!idx.name.trim() || idx.columns.length === 0) continue;
    if (!idx.originalName) {
      operations.push(`ADD ${formatIndexClause(idx)}`);
      rollbackOps.push(`DROP INDEX ${quoteId(idx.name.trim(), 'mysql')}`);
      continue;
    }
    const origIdx = origIndexesByName.get(idx.originalName);
    if (!origIdx) {
      operations.push(`ADD ${formatIndexClause(idx)}`);
      rollbackOps.push(`DROP INDEX ${quoteId(idx.name.trim(), 'mysql')}`);
      continue;
    }
    if (!isIndexEqual(origIdx, idx)) {
      operations.push(`DROP INDEX ${quoteId(origIdx.name, 'mysql')}`);
      operations.push(`ADD ${formatIndexClause(idx)}`);
      rollbackOps.push(`DROP INDEX ${quoteId(idx.name.trim(), 'mysql')}`);
      rollbackOps.push(`ADD ${formatIndexClause(origIdx)}`);
    }
  }

  if (original.engine !== next.engine && next.engine) {
    operations.push(`ENGINE=${next.engine}`);
    rollbackOps.push(`ENGINE=${original.engine}`);
  }
  if ((original.comment || '') !== (next.comment || '')) {
    operations.push(`COMMENT=${escapeSqlString(next.comment || '', 'mysql')}`);
    rollbackOps.push(`COMMENT=${escapeSqlString(original.comment || '', 'mysql')}`);
  }
  if (original.name !== next.name.trim() && next.name.trim()) {
    operations.push(`RENAME TO ${qualifyTable(next.database, next.name.trim(), 'mysql')}`);
    rollbackOps.push(`RENAME TO ${qualifyTable(original.database, original.name, 'mysql')}`);
  }

  if (operations.length === 0) {
    return {
      sql: '-- 表结构未发生变化',
      rollbackHint: '',
      hasChanges: false,
      warnings: [],
    };
  }

  const origTable = qualifyTable(original.database, original.name, 'mysql');
  const nextTable = qualifyTable(next.database, next.name.trim() || original.name, 'mysql');
  const sql = `ALTER TABLE ${origTable}\n  ${operations.join(',\n  ')};`;
  const rollbackHint =
    rollbackOps.length > 0 ? `ALTER TABLE ${nextTable}\n  ${rollbackOps.join(',\n  ')};` : '';

  return {
    sql,
    rollbackHint,
    hasChanges: true,
    warnings,
  };
}

export function buildWhereClause(
  filters: FilterCondition[] | undefined,
  columnTypes?: Record<string, string>,
  dialect: SqlDialect = 'mysql'
): string {
  if (!filters || filters.length === 0) return '';
  const clauses: string[] = [];

  for (const f of filters) {
    if (!f.column) continue;
    const col = quoteId(f.column, dialect);
    const colType = columnTypes?.[f.column];
    if (f.operator === 'IS NULL' || f.operator === 'IS NOT NULL') {
      clauses.push(`${col} ${f.operator}`);
    } else if (f.operator === 'IN') {
      const items = f.value
        .split(/[,，\n]/)
        .map((v) => v.trim())
        .filter((v) => v !== '');
      if (items.length === 0) continue;
      clauses.push(
        `${col} IN (${items.map((v) => formatSqlLiteral(v, colType, dialect)).join(', ')})`
      );
    } else if (f.operator === 'LIKE' || f.operator === 'NOT LIKE') {
      const pattern = f.value.includes('%') ? f.value : `%${f.value}%`;
      const lhs = dialect === 'postgres' || dialect === 'sqlite' ? `CAST(${col} AS TEXT)` : col;
      clauses.push(`${lhs} ${f.operator} ${escapeSqlString(pattern, dialect)}`);
    } else {
      clauses.push(`${col} ${f.operator} ${formatSqlLiteral(f.value, colType, dialect)}`);
    }
  }

  return clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
}

export function buildInsertRowSql(
  database: string,
  table: string,
  values: Record<string, unknown>,
  columns: ColumnDef[],
  dialect: SqlDialect = 'mysql'
): { sql: string; rollbackHint: string } {
  const typeMap = Object.fromEntries(columns.map((c) => [c.name, c.type]));
  const entries = Object.entries(values).filter(([, v]) => v !== undefined);
  const colNames = entries.map(([k]) => quoteId(k, dialect)).join(', ');
  const valLiterals = entries
    .map(([k, v]) => formatSqlLiteral(v, typeMap[k], dialect))
    .join(', ');
  const fullTable = qualifyTable(database, table, dialect);

  const sql = `INSERT INTO ${fullTable} (${colNames})\nVALUES (${valLiterals});`;
  const pkCol = columns.find((c) => c.primaryKey);
  const rollbackHint = pkCol
    ? `-- 插入后可根据主键删除：DELETE FROM ${fullTable} WHERE ${quoteId(pkCol.name, dialect)} = <INSERTED_ID>;`
    : `-- 插入数据后请按唯一条件手动 DELETE`;

  return { sql, rollbackHint };
}

export function buildUpdateRowSql(
  database: string,
  table: string,
  originalRow: Record<string, unknown>,
  updatedValues: Record<string, unknown>,
  columns: ColumnDef[],
  dialect: SqlDialect = 'mysql'
): { sql: string; rollbackHint: string; hasChanges: boolean } {
  const typeMap = Object.fromEntries(columns.map((c) => [c.name, c.type]));
  const fullTable = qualifyTable(database, table, dialect);

  const setParts: string[] = [];
  const rollbackSetParts: string[] = [];

  for (const [colName, nextVal] of Object.entries(updatedValues)) {
    if (nextVal === undefined) continue;
    const origVal = originalRow[colName];
    if (String(origVal ?? '__NULL__') !== String(nextVal ?? '__NULL__')) {
      setParts.push(
        `${quoteId(colName, dialect)} = ${formatSqlLiteral(nextVal, typeMap[colName], dialect)}`
      );
      rollbackSetParts.push(
        `${quoteId(colName, dialect)} = ${formatSqlLiteral(origVal, typeMap[colName], dialect)}`
      );
    }
  }

  if (setParts.length === 0) {
    return { sql: '-- 未修改任何字段', rollbackHint: '', hasChanges: false };
  }

  const pkCols = columns.filter((c) => c.primaryKey);
  const keyCols = pkCols.length > 0 ? pkCols : columns;
  const whereParts = keyCols.map((c) => {
    const val = originalRow[c.name];
    return val === null || val === undefined
      ? `${quoteId(c.name, dialect)} IS NULL`
      : `${quoteId(c.name, dialect)} = ${formatSqlLiteral(val, c.type, dialect)}`;
  });

  const whereClause =
    dialect === 'postgres' && pkCols.length === 0
      ? `WHERE ctid = (SELECT ctid FROM ${fullTable} WHERE ${whereParts.join(' AND ')} LIMIT 1)`
      : dialect === 'sqlite' && pkCols.length === 0
        ? `WHERE rowid = (SELECT rowid FROM ${fullTable} WHERE ${whereParts.join(' AND ')} LIMIT 1)`
        : `WHERE ${whereParts.join(' AND ')}`;

  const limitSuffix = dialect === 'mysql' ? '\nLIMIT 1;' : ';';
  const sql = `UPDATE ${fullTable}\nSET ${setParts.join(', ')}\n${whereClause}${limitSuffix}`;

  const rollbackWhereParts = keyCols.map((c) => {
    const val = updatedValues[c.name] !== undefined ? updatedValues[c.name] : originalRow[c.name];
    return val === null || val === undefined
      ? `${quoteId(c.name, dialect)} IS NULL`
      : `${quoteId(c.name, dialect)} = ${formatSqlLiteral(val, c.type, dialect)}`;
  });
  const rollbackHint = `UPDATE ${fullTable}\nSET ${rollbackSetParts.join(', ')}\nWHERE ${rollbackWhereParts.join(' AND ')}${limitSuffix}`;

  return { sql, rollbackHint, hasChanges: true };
}

export function buildDeleteRowsSql(
  database: string,
  table: string,
  rows: Record<string, unknown>[],
  columns: ColumnDef[],
  dialect: SqlDialect = 'mysql'
): { sql: string; rollbackHint: string } {
  const fullTable = qualifyTable(database, table, dialect);
  const pkCols = columns.filter((c) => c.primaryKey);

  let sql: string;
  if (pkCols.length === 1) {
    const pk = pkCols[0];
    const ids = rows.map((r) => formatSqlLiteral(r[pk.name], pk.type, dialect)).join(', ');
    sql = `DELETE FROM ${fullTable} WHERE ${quoteId(pk.name, dialect)} IN (${ids});`;
  } else {
    const keyCols = pkCols.length > 0 ? pkCols : columns;
    const statements = rows.map((row) => {
      const conds = keyCols.map((c) => {
        const val = row[c.name];
        return val === null || val === undefined
          ? `${quoteId(c.name, dialect)} IS NULL`
          : `${quoteId(c.name, dialect)} = ${formatSqlLiteral(val, c.type, dialect)}`;
      });
      if (dialect === 'postgres' && pkCols.length === 0) {
        return `DELETE FROM ${fullTable} WHERE ctid = (SELECT ctid FROM ${fullTable} WHERE ${conds.join(' AND ')} LIMIT 1);`;
      }
      if (dialect === 'sqlite' && pkCols.length === 0) {
        return `DELETE FROM ${fullTable} WHERE rowid = (SELECT rowid FROM ${fullTable} WHERE ${conds.join(' AND ')} LIMIT 1);`;
      }
      return dialect === 'mysql'
        ? `DELETE FROM ${fullTable} WHERE ${conds.join(' AND ')} LIMIT 1;`
        : `DELETE FROM ${fullTable} WHERE ${conds.join(' AND ')};`;
    });
    sql = statements.join('\n');
  }

  const colNames = columns.map((c) => quoteId(c.name, dialect)).join(', ');
  const rollbackInserts = rows
    .slice(0, 20)
    .map((row) => {
      const vals = columns.map((c) => formatSqlLiteral(row[c.name], c.type, dialect)).join(', ');
      return `INSERT INTO ${fullTable} (${colNames}) VALUES (${vals});`;
    })
    .join('\n');

  const suffix = rows.length > 20 ? `\n-- 仅展示前 20 条回滚 INSERT，共删除 ${rows.length} 条` : '';
  return { sql, rollbackHint: `${rollbackInserts}${suffix}` };
}

export function buildBatchUpdateColumnSql(
  database: string,
  table: string,
  rows: Record<string, unknown>[],
  columns: ColumnDef[],
  columnName: string,
  nextValue: unknown,
  dialect: SqlDialect = 'mysql'
): { sql: string; rollbackHint: string } {
  const fullTable = qualifyTable(database, table, dialect);
  const targetCol = columns.find((c) => c.name === columnName);
  const colType = targetCol?.type;
  const setLiteral = formatSqlLiteral(nextValue, colType, dialect);
  const pkCols = columns.filter((c) => c.primaryKey);

  let sql: string;
  if (pkCols.length === 1) {
    const pk = pkCols[0];
    const ids = rows.map((r) => formatSqlLiteral(r[pk.name], pk.type, dialect)).join(', ');
    sql = `UPDATE ${fullTable}\nSET ${quoteId(columnName, dialect)} = ${setLiteral}\nWHERE ${quoteId(pk.name, dialect)} IN (${ids});`;
  } else {
    const keyCols = pkCols.length > 0 ? pkCols : columns;
    const limitSuffix = dialect === 'mysql' ? ' LIMIT 1;' : ';';
    sql = rows
      .map((row) => {
        const conds = keyCols.map((c) => {
          const val = row[c.name];
          return val === null || val === undefined
            ? `${quoteId(c.name, dialect)} IS NULL`
            : `${quoteId(c.name, dialect)} = ${formatSqlLiteral(val, c.type, dialect)}`;
        });
        if (dialect === 'postgres' && pkCols.length === 0) {
          return `UPDATE ${fullTable} SET ${quoteId(columnName, dialect)} = ${setLiteral} WHERE ctid = (SELECT ctid FROM ${fullTable} WHERE ${conds.join(' AND ')} LIMIT 1);`;
        }
        if (dialect === 'sqlite' && pkCols.length === 0) {
          return `UPDATE ${fullTable} SET ${quoteId(columnName, dialect)} = ${setLiteral} WHERE rowid = (SELECT rowid FROM ${fullTable} WHERE ${conds.join(' AND ')} LIMIT 1);`;
        }
        return `UPDATE ${fullTable} SET ${quoteId(columnName, dialect)} = ${setLiteral} WHERE ${conds.join(' AND ')}${limitSuffix}`;
      })
      .join('\n');
  }

  const keyCols = pkCols.length > 0 ? pkCols : columns;
  const limitSuffix = dialect === 'mysql' ? ' LIMIT 1;' : ';';
  const rollbackLines = rows.slice(0, 20).map((row) => {
    const origLit = formatSqlLiteral(row[columnName], colType, dialect);
    const conds = keyCols.map((c) => {
      const val = c.name === columnName ? nextValue : row[c.name];
      return val === null || val === undefined
        ? `${quoteId(c.name, dialect)} IS NULL`
        : `${quoteId(c.name, dialect)} = ${formatSqlLiteral(val, c.type, dialect)}`;
    });
    return `UPDATE ${fullTable} SET ${quoteId(columnName, dialect)} = ${origLit} WHERE ${conds.join(' AND ')}${limitSuffix}`;
  });
  const suffix =
    rows.length > 20 ? `\n-- 仅展示前 20 条回滚 UPDATE，共批量更新 ${rows.length} 条` : '';
  return { sql, rollbackHint: `${rollbackLines.join('\n')}${suffix}` };
}
