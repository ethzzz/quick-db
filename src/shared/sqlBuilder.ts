import type {
  ColumnDef,
  FilterCondition,
  IndexDef,
  TableSchema,
} from './types';

const NUMERIC_TYPES = new Set([
  'TINYINT',
  'SMALLINT',
  'MEDIUMINT',
  'INT',
  'INTEGER',
  'BIGINT',
  'DECIMAL',
  'NUMERIC',
  'FLOAT',
  'DOUBLE',
  'BIT',
]);

const EXPRESSION_DEFAULTS = new Set([
  'CURRENT_TIMESTAMP',
  'CURRENT_TIMESTAMP()',
  'NOW()',
  'CURRENT_DATE',
  'CURRENT_DATE()',
]);

export function quoteId(identifier: string): string {
  return `\`${identifier.replace(/`/g, '``')}\``;
}

export function qualifyTable(database: string, table: string): string {
  return `${quoteId(database)}.${quoteId(table)}`;
}

export function escapeSqlString(value: string): string {
  return `'${value
    .replace(/\\/g, '\\\\')
    .replace(/'/g, "\\'")
    .replace(/\n/g, '\\n')
    .replace(/\r/g, '\\r')
    .replace(/\0/g, '\\0')}'`;
}

export function formatSqlLiteral(value: unknown, columnType?: string): string {
  if (value === null || value === undefined) {
    return 'NULL';
  }
  if (typeof value === 'boolean') {
    return value ? '1' : '0';
  }
  if (typeof value === 'number') {
    return Number.isFinite(value) ? String(value) : 'NULL';
  }
  if (typeof value === 'object') {
    return escapeSqlString(JSON.stringify(value));
  }
  const str = String(value);
  const upperType = columnType?.toUpperCase().split('(')[0].trim();
  if (upperType && NUMERIC_TYPES.has(upperType) && str !== '' && !Number.isNaN(Number(str))) {
    return str;
  }
  return escapeSqlString(str);
}

export function formatColumnType(col: ColumnDef): string {
  const baseType = col.type.trim().toUpperCase();
  const len = col.length?.trim();
  let typePart = len ? `${baseType}(${len})` : baseType;
  if (col.unsigned && NUMERIC_TYPES.has(baseType)) {
    typePart += ' UNSIGNED';
  }
  return typePart;
}

export function formatColumnDefinition(col: ColumnDef): string {
  const parts: string[] = [quoteId(col.name.trim()), formatColumnType(col)];

  parts.push(col.nullable ? 'NULL' : 'NOT NULL');

  if (col.autoIncrement) {
    parts.push('AUTO_INCREMENT');
  } else if (col.defaultValue !== undefined && col.defaultValue !== '') {
    const trimmed = col.defaultValue.trim();
    const upper = trimmed.toUpperCase();
    if (upper === 'NULL') {
      if (col.nullable) {
        parts.push('DEFAULT NULL');
      }
    } else if (col.defaultExpression || EXPRESSION_DEFAULTS.has(upper)) {
      parts.push(`DEFAULT ${trimmed}`);
    } else {
      parts.push(`DEFAULT ${escapeSqlString(col.defaultValue)}`);
    }
  } else if (col.defaultValue === '' && col.type.toUpperCase().includes('CHAR')) {
    // Allow explicit empty string only if user intentionally passed '' on non-nullable or default
  }

  if (col.onUpdateCurrentTimestamp) {
    parts.push('ON UPDATE CURRENT_TIMESTAMP');
  }

  if (col.comment && col.comment.trim() !== '') {
    parts.push(`COMMENT ${escapeSqlString(col.comment.trim())}`);
  }

  return parts.join(' ');
}

function formatIndexClause(idx: IndexDef): string {
  const cols = idx.columns.map((c) => quoteId(c)).join(', ');
  const prefix =
    idx.type === 'UNIQUE'
      ? 'UNIQUE KEY'
      : idx.type === 'FULLTEXT'
        ? 'FULLTEXT KEY'
        : 'KEY';
  const commentPart = idx.comment?.trim()
    ? ` COMMENT ${escapeSqlString(idx.comment.trim())}`
    : '';
  return `${prefix} ${quoteId(idx.name.trim())} (${cols})${commentPart}`;
}

export interface GeneratedDdl {
  sql: string;
  rollbackHint: string;
  hasChanges: boolean;
  warnings: string[];
}

export function buildCreateTableSql(schema: TableSchema): GeneratedDdl {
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

  const lines: string[] = validColumns.map((col) => `  ${formatColumnDefinition(col)}`);

  const pkCols = validColumns.filter((c) => c.primaryKey).map((c) => quoteId(c.name.trim()));
  if (pkCols.length > 0) {
    lines.push(`  PRIMARY KEY (${pkCols.join(', ')})`);
  } else {
    warnings.push('当前表未设置主键（建议设置自增主键 id 以方便后续行级编辑）');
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
  if (schema.comment?.trim()) tableOptions.push(`COMMENT=${escapeSqlString(schema.comment.trim())}`);

  const fullTable = qualifyTable(schema.database, schema.name.trim());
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

export function buildAlterTableSql(original: TableSchema, next: TableSchema): GeneratedDdl {
  const operations: string[] = [];
  const rollbackOps: string[] = [];
  const warnings: string[] = [];

  const origColsByName = new Map(original.columns.map((c) => [c.name, c]));
  const nextOrigNames = new Set(
    next.columns.filter((c) => c.originalName).map((c) => c.originalName as string)
  );

  // 1. Dropped columns
  for (const origCol of original.columns) {
    if (!nextOrigNames.has(origCol.name)) {
      operations.push(`DROP COLUMN ${quoteId(origCol.name)}`);
      rollbackOps.push(`ADD COLUMN ${formatColumnDefinition(origCol)}`);
      warnings.push(`将删除字段 \`${origCol.name}\`，该列现有数据将不可恢复`);
    }
  }

  // 2. Added or modified/renamed columns
  next.columns.forEach((col, index) => {
    if (!col.name.trim()) return;
    const prevCol = index > 0 ? next.columns[index - 1] : undefined;
    const positionClause = prevCol?.name.trim()
      ? ` AFTER ${quoteId(prevCol.name.trim())}`
      : ' FIRST';

    if (!col.originalName) {
      operations.push(`ADD COLUMN ${formatColumnDefinition(col)}${positionClause}`);
      rollbackOps.push(`DROP COLUMN ${quoteId(col.name.trim())}`);
      return;
    }

    const origCol = origColsByName.get(col.originalName);
    if (!origCol) {
      operations.push(`ADD COLUMN ${formatColumnDefinition(col)}${positionClause}`);
      rollbackOps.push(`DROP COLUMN ${quoteId(col.name.trim())}`);
      return;
    }

    if (!isColumnEqual(origCol, col)) {
      if (origCol.name !== col.name.trim()) {
        operations.push(`CHANGE COLUMN ${quoteId(origCol.name)} ${formatColumnDefinition(col)}`);
        rollbackOps.push(`CHANGE COLUMN ${quoteId(col.name.trim())} ${formatColumnDefinition(origCol)}`);
      } else {
        operations.push(`MODIFY COLUMN ${formatColumnDefinition(col)}`);
        rollbackOps.push(`MODIFY COLUMN ${formatColumnDefinition(origCol)}`);
      }
    }
  });

  // 3. Primary key changes
  const origPks = original.columns.filter((c) => c.primaryKey).map((c) => c.name);
  const nextPks = next.columns.filter((c) => c.primaryKey && c.name.trim()).map((c) => c.name.trim());
  if (origPks.join(',') !== nextPks.join(',')) {
    if (origPks.length > 0) {
      operations.push('DROP PRIMARY KEY');
    }
    if (nextPks.length > 0) {
      operations.push(`ADD PRIMARY KEY (${nextPks.map(quoteId).join(', ')})`);
    }
    if (nextPks.length > 0) {
      rollbackOps.push('DROP PRIMARY KEY');
    }
    if (origPks.length > 0) {
      rollbackOps.push(`ADD PRIMARY KEY (${origPks.map(quoteId).join(', ')})`);
    }
  }

  // 4. Index changes
  const origIndexesByName = new Map(original.indexes.map((i) => [i.name, i]));
  const nextOrigIdxNames = new Set(
    next.indexes.filter((i) => i.originalName).map((i) => i.originalName as string)
  );

  for (const origIdx of original.indexes) {
    if (!nextOrigIdxNames.has(origIdx.name)) {
      operations.push(`DROP INDEX ${quoteId(origIdx.name)}`);
      rollbackOps.push(`ADD ${formatIndexClause(origIdx)}`);
    }
  }

  for (const idx of next.indexes) {
    if (!idx.name.trim() || idx.columns.length === 0) continue;
    if (!idx.originalName) {
      operations.push(`ADD ${formatIndexClause(idx)}`);
      rollbackOps.push(`DROP INDEX ${quoteId(idx.name.trim())}`);
      continue;
    }
    const origIdx = origIndexesByName.get(idx.originalName);
    if (!origIdx) {
      operations.push(`ADD ${formatIndexClause(idx)}`);
      rollbackOps.push(`DROP INDEX ${quoteId(idx.name.trim())}`);
      continue;
    }
    if (!isIndexEqual(origIdx, idx)) {
      operations.push(`DROP INDEX ${quoteId(origIdx.name)}`);
      operations.push(`ADD ${formatIndexClause(idx)}`);
      rollbackOps.push(`DROP INDEX ${quoteId(idx.name.trim())}`);
      rollbackOps.push(`ADD ${formatIndexClause(origIdx)}`);
    }
  }

  // 5. Table options
  if (original.engine !== next.engine && next.engine) {
    operations.push(`ENGINE=${next.engine}`);
    rollbackOps.push(`ENGINE=${original.engine}`);
  }
  if ((original.comment || '') !== (next.comment || '')) {
    operations.push(`COMMENT=${escapeSqlString(next.comment || '')}`);
    rollbackOps.push(`COMMENT=${escapeSqlString(original.comment || '')}`);
  }
  if (original.name !== next.name.trim() && next.name.trim()) {
    operations.push(`RENAME TO ${qualifyTable(next.database, next.name.trim())}`);
    rollbackOps.push(`RENAME TO ${qualifyTable(original.database, original.name)}`);
  }

  if (operations.length === 0) {
    return {
      sql: '-- 表结构未发生变化',
      rollbackHint: '',
      hasChanges: false,
      warnings: [],
    };
  }

  const origTable = qualifyTable(original.database, original.name);
  const nextTable = qualifyTable(next.database, next.name.trim() || original.name);
  const sql = `ALTER TABLE ${origTable}\n  ${operations.join(',\n  ')};`;
  const rollbackHint =
    rollbackOps.length > 0
      ? `ALTER TABLE ${nextTable}\n  ${rollbackOps.join(',\n  ')};`
      : '';

  return {
    sql,
    rollbackHint,
    hasChanges: true,
    warnings,
  };
}

export function buildWhereClause(
  filters: FilterCondition[] | undefined,
  columnTypes?: Record<string, string>
): string {
  if (!filters || filters.length === 0) return '';
  const clauses: string[] = [];

  for (const f of filters) {
    if (!f.column) continue;
    const col = quoteId(f.column);
    const colType = columnTypes?.[f.column];
    if (f.operator === 'IS NULL' || f.operator === 'IS NOT NULL') {
      clauses.push(`${col} ${f.operator}`);
    } else if (f.operator === 'IN') {
      const items = f.value
        .split(/[,，\n]/)
        .map((v) => v.trim())
        .filter((v) => v !== '');
      if (items.length === 0) continue;
      clauses.push(`${col} IN (${items.map((v) => formatSqlLiteral(v, colType)).join(', ')})`);
    } else if (f.operator === 'LIKE' || f.operator === 'NOT LIKE') {
      const pattern = f.value.includes('%') ? f.value : `%${f.value}%`;
      clauses.push(`${col} ${f.operator} ${escapeSqlString(pattern)}`);
    } else {
      clauses.push(`${col} ${f.operator} ${formatSqlLiteral(f.value, colType)}`);
    }
  }

  return clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
}

export function buildInsertRowSql(
  database: string,
  table: string,
  values: Record<string, unknown>,
  columns: ColumnDef[]
): { sql: string; rollbackHint: string } {
  const typeMap = Object.fromEntries(columns.map((c) => [c.name, c.type]));
  const entries = Object.entries(values).filter(([, v]) => v !== undefined);
  const colNames = entries.map(([k]) => quoteId(k)).join(', ');
  const valLiterals = entries.map(([k, v]) => formatSqlLiteral(v, typeMap[k])).join(', ');
  const fullTable = qualifyTable(database, table);

  const sql = `INSERT INTO ${fullTable} (${colNames})\nVALUES (${valLiterals});`;
  const pkCol = columns.find((c) => c.primaryKey);
  const rollbackHint = pkCol
    ? `-- 插入后可根据主键删除：DELETE FROM ${fullTable} WHERE ${quoteId(pkCol.name)} = <LAST_INSERT_ID>;`
    : `-- 插入数据后请按唯一条件手动 DELETE`;

  return { sql, rollbackHint };
}

export function buildUpdateRowSql(
  database: string,
  table: string,
  originalRow: Record<string, unknown>,
  updatedValues: Record<string, unknown>,
  columns: ColumnDef[]
): { sql: string; rollbackHint: string; hasChanges: boolean } {
  const typeMap = Object.fromEntries(columns.map((c) => [c.name, c.type]));
  const fullTable = qualifyTable(database, table);

  const setParts: string[] = [];
  const rollbackSetParts: string[] = [];

  for (const [colName, nextVal] of Object.entries(updatedValues)) {
    if (nextVal === undefined) continue;
    const origVal = originalRow[colName];
    if (String(origVal ?? '__NULL__') !== String(nextVal ?? '__NULL__')) {
      setParts.push(`${quoteId(colName)} = ${formatSqlLiteral(nextVal, typeMap[colName])}`);
      rollbackSetParts.push(`${quoteId(colName)} = ${formatSqlLiteral(origVal, typeMap[colName])}`);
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
      ? `${quoteId(c.name)} IS NULL`
      : `${quoteId(c.name)} = ${formatSqlLiteral(val, c.type)}`;
  });

  const whereClause = `WHERE ${whereParts.join(' AND ')}`;
  const sql = `UPDATE ${fullTable}\nSET ${setParts.join(', ')}\n${whereClause}\nLIMIT 1;`;

  const rollbackWhereParts = keyCols.map((c) => {
    const val = updatedValues[c.name] !== undefined ? updatedValues[c.name] : originalRow[c.name];
    return val === null || val === undefined
      ? `${quoteId(c.name)} IS NULL`
      : `${quoteId(c.name)} = ${formatSqlLiteral(val, c.type)}`;
  });
  const rollbackHint = `UPDATE ${fullTable}\nSET ${rollbackSetParts.join(', ')}\nWHERE ${rollbackWhereParts.join(' AND ')}\nLIMIT 1;`;

  return { sql, rollbackHint, hasChanges: true };
}

export function buildDeleteRowsSql(
  database: string,
  table: string,
  rows: Record<string, unknown>[],
  columns: ColumnDef[]
): { sql: string; rollbackHint: string } {
  const fullTable = qualifyTable(database, table);
  const pkCols = columns.filter((c) => c.primaryKey);

  let sql: string;
  if (pkCols.length === 1) {
    const pk = pkCols[0];
    const ids = rows.map((r) => formatSqlLiteral(r[pk.name], pk.type)).join(', ');
    sql = `DELETE FROM ${fullTable} WHERE ${quoteId(pk.name)} IN (${ids});`;
  } else {
    const keyCols = pkCols.length > 0 ? pkCols : columns;
    const statements = rows.map((row) => {
      const conds = keyCols.map((c) => {
        const val = row[c.name];
        return val === null || val === undefined
          ? `${quoteId(c.name)} IS NULL`
          : `${quoteId(c.name)} = ${formatSqlLiteral(val, c.type)}`;
      });
      return `DELETE FROM ${fullTable} WHERE ${conds.join(' AND ')} LIMIT 1;`;
    });
    sql = statements.join('\n');
  }

  // Generate rollback INSERT statements for deleted rows
  const colNames = columns.map((c) => quoteId(c.name)).join(', ');
  const rollbackInserts = rows
    .slice(0, 20)
    .map((row) => {
      const vals = columns.map((c) => formatSqlLiteral(row[c.name], c.type)).join(', ');
      return `INSERT INTO ${fullTable} (${colNames}) VALUES (${vals});`;
    })
    .join('\n');

  const suffix = rows.length > 20 ? `\n-- 仅展示前 20 条回滚 INSERT，共删除 ${rows.length} 条` : '';
  return { sql, rollbackHint: `${rollbackInserts}${suffix}` };
}
