import type { ColumnDef, IndexDef, SqlDialect, TableSchema } from './types';
import {
  buildAlterTableSql,
  buildCreateTableSql,
  formatColumnType,
  qualifyTable,
} from './sqlBuilder';

export type TableDiffStatus = 'create_table' | 'alter_table' | 'identical' | 'extra_in_target';

export interface ColumnChangeDetail {
  name: string;
  kind: 'added' | 'modified' | 'dropped';
  sourceSummary?: string;
  targetSummary?: string;
  differences?: string[];
}

export interface IndexChangeDetail {
  name: string;
  kind: 'added' | 'modified' | 'dropped';
  sourceSummary?: string;
  targetSummary?: string;
}

export interface TableDiffItem {
  tableName: string;
  status: TableDiffStatus;
  columnChanges: ColumnChangeDetail[];
  indexChanges: IndexChangeDetail[];
  commentChanged: boolean;
  sourceComment?: string;
  targetComment?: string;
  syncSql: string;
  rollbackSql: string;
  warnings: string[];
}

export interface DatabaseDiffReport {
  items: TableDiffItem[];
  summary: {
    total: number;
    createCount: number;
    alterCount: number;
    identicalCount: number;
    extraCount: number;
  };
  combinedSyncSql: string;
  combinedRollbackSql: string;
  warnings: string[];
}

function summarizeColumn(col: ColumnDef, dialect: SqlDialect): string {
  const parts = [formatColumnType(col, dialect), col.nullable ? 'NULL' : 'NOT NULL'];
  if (col.primaryKey) parts.push('PK');
  if (col.autoIncrement) parts.push('AI');
  if (col.defaultValue !== undefined && col.defaultValue !== '') {
    parts.push(`DEFAULT ${col.defaultValue}`);
  }
  if (col.comment?.trim()) parts.push(`// ${col.comment.trim()}`);
  return parts.join(' ');
}

function summarizeIndex(idx: IndexDef): string {
  return `${idx.type} (${idx.columns.join(', ')})`;
}

function describeColumnDifferences(
  src: ColumnDef,
  tgt: ColumnDef,
  dialect: SqlDialect
): string[] {
  const diffs: string[] = [];
  const srcType = formatColumnType(src, dialect);
  const tgtType = formatColumnType(tgt, dialect);
  if (srcType !== tgtType) diffs.push(`类型: ${tgtType} → ${srcType}`);
  if (src.nullable !== tgt.nullable) {
    diffs.push(`可空: ${tgt.nullable ? 'NULL' : 'NOT NULL'} → ${src.nullable ? 'NULL' : 'NOT NULL'}`);
  }
  if ((src.defaultValue ?? '') !== (tgt.defaultValue ?? '')) {
    diffs.push(`默认值: ${tgt.defaultValue ?? '无'} → ${src.defaultValue ?? '无'}`);
  }
  if ((src.comment?.trim() || '') !== (tgt.comment?.trim() || '')) {
    diffs.push(`注释: "${tgt.comment?.trim() || ''}" → "${src.comment?.trim() || ''}"`);
  }
  if (src.primaryKey !== tgt.primaryKey) {
    diffs.push(`主键: ${tgt.primaryKey ? '是' : '否'} → ${src.primaryKey ? '是' : '否'}`);
  }
  return diffs;
}

/**
 * Computes structured schema diff & executable sync SQL so Target matches Source.
 */
export function diffTableSchemas(
  source: TableSchema,
  target: TableSchema | null,
  targetDatabase: string,
  dialect: SqlDialect = 'mysql'
): TableDiffItem {
  if (!target) {
    const createSchema: TableSchema = { ...source, database: targetDatabase };
    const ddl = buildCreateTableSql(createSchema, dialect);
    return {
      tableName: source.name,
      status: 'create_table',
      columnChanges: source.columns.map((c) => ({
        name: c.name,
        kind: 'added',
        sourceSummary: summarizeColumn(c, dialect),
      })),
      indexChanges: source.indexes.map((i) => ({
        name: i.name,
        kind: 'added',
        sourceSummary: summarizeIndex(i),
      })),
      commentChanged: false,
      sourceComment: source.comment,
      syncSql: ddl.sql,
      rollbackSql: ddl.rollbackHint,
      warnings: ddl.warnings,
    };
  }

  const targetColsByName = new Map(target.columns.map((c) => [c.name, c]));
  const sourceColsByName = new Map(source.columns.map((c) => [c.name, c]));
  const columnChanges: ColumnChangeDetail[] = [];

  for (const srcCol of source.columns) {
    const tgtCol = targetColsByName.get(srcCol.name);
    if (!tgtCol) {
      columnChanges.push({
        name: srcCol.name,
        kind: 'added',
        sourceSummary: summarizeColumn(srcCol, dialect),
      });
    } else {
      const diffs = describeColumnDifferences(srcCol, tgtCol, dialect);
      if (diffs.length > 0) {
        columnChanges.push({
          name: srcCol.name,
          kind: 'modified',
          sourceSummary: summarizeColumn(srcCol, dialect),
          targetSummary: summarizeColumn(tgtCol, dialect),
          differences: diffs,
        });
      }
    }
  }

  for (const tgtCol of target.columns) {
    if (!sourceColsByName.has(tgtCol.name)) {
      columnChanges.push({
        name: tgtCol.name,
        kind: 'dropped',
        targetSummary: summarizeColumn(tgtCol, dialect),
      });
    }
  }

  const targetIdxByName = new Map(target.indexes.map((i) => [i.name, i]));
  const sourceIdxByName = new Map(source.indexes.map((i) => [i.name, i]));
  const indexChanges: IndexChangeDetail[] = [];

  for (const srcIdx of source.indexes) {
    const tgtIdx = targetIdxByName.get(srcIdx.name);
    if (!tgtIdx) {
      indexChanges.push({
        name: srcIdx.name,
        kind: 'added',
        sourceSummary: summarizeIndex(srcIdx),
      });
    } else if (srcIdx.type !== tgtIdx.type || srcIdx.columns.join(',') !== tgtIdx.columns.join(',')) {
      indexChanges.push({
        name: srcIdx.name,
        kind: 'modified',
        sourceSummary: summarizeIndex(srcIdx),
        targetSummary: summarizeIndex(tgtIdx),
      });
    }
  }

  for (const tgtIdx of target.indexes) {
    if (!sourceIdxByName.has(tgtIdx.name)) {
      indexChanges.push({
        name: tgtIdx.name,
        kind: 'dropped',
        targetSummary: summarizeIndex(tgtIdx),
      });
    }
  }

  // Align originalName markers so buildAlterTableSql knows which columns/indexes already exist in Target
  const alignedTarget: TableSchema = {
    ...target,
    database: targetDatabase,
    columns: target.columns.map((c) => ({ ...c, originalName: c.name })),
    indexes: target.indexes.map((i) => ({ ...i, originalName: i.name })),
  };
  const desiredNext: TableSchema = {
    ...source,
    database: targetDatabase,
    columns: source.columns.map((c) => ({
      ...c,
      originalName: targetColsByName.has(c.name) ? c.name : undefined,
    })),
    indexes: source.indexes.map((i) => ({
      ...i,
      originalName: targetIdxByName.has(i.name) ? i.name : undefined,
    })),
  };

  const alter = buildAlterTableSql(alignedTarget, desiredNext, dialect);
  const commentChanged = (source.comment || '') !== (target.comment || '');

  return {
    tableName: source.name,
    status: alter.hasChanges ? 'alter_table' : 'identical',
    columnChanges,
    indexChanges,
    commentChanged,
    sourceComment: source.comment,
    targetComment: target.comment,
    syncSql: alter.hasChanges ? alter.sql : '',
    rollbackSql: alter.rollbackHint,
    warnings: alter.warnings,
  };
}

export function diffDatabaseSchemas(
  sourceSchemas: TableSchema[],
  targetSchemas: TableSchema[],
  targetDatabase: string,
  dialect: SqlDialect = 'mysql',
  options: { includeDropExtraTables?: boolean } = {}
): DatabaseDiffReport {
  const targetByName = new Map(targetSchemas.map((t) => [t.name, t]));
  const sourceByName = new Map(sourceSchemas.map((s) => [s.name, s]));
  const items: TableDiffItem[] = [];

  for (const src of sourceSchemas) {
    const tgt = targetByName.get(src.name) ?? null;
    items.push(diffTableSchemas(src, tgt, targetDatabase, dialect));
  }

  for (const tgt of targetSchemas) {
    if (!sourceByName.has(tgt.name)) {
      const fullTable = qualifyTable(targetDatabase, tgt.name, dialect);
      const dropSql = options.includeDropExtraTables ? `DROP TABLE IF EXISTS ${fullTable};` : '';
      const createRollback = buildCreateTableSql({ ...tgt, database: targetDatabase }, dialect).sql;
      items.push({
        tableName: tgt.name,
        status: 'extra_in_target',
        columnChanges: [],
        indexChanges: [],
        commentChanged: false,
        targetComment: tgt.comment,
        syncSql: dropSql,
        rollbackSql: options.includeDropExtraTables ? createRollback : '',
        warnings: options.includeDropExtraTables
          ? [`将删除目标库多余表 ${tgt.name}，表内所有数据将丢失`]
          : [],
      });
    }
  }

  // Sort: create_table & alter_table first, extra_in_target next, identical last
  const order: Record<TableDiffStatus, number> = {
    create_table: 0,
    alter_table: 1,
    extra_in_target: 2,
    identical: 3,
  };
  items.sort((a, b) => order[a.status] - order[b.status] || a.tableName.localeCompare(b.tableName));

  const syncBlocks = items
    .filter((i) => i.syncSql.trim() !== '')
    .map((i) => `-- Table: ${i.tableName} (${i.status})\n${i.syncSql}`);
  const rollbackBlocks = items
    .filter((i) => i.rollbackSql.trim() !== '')
    .map((i) => `-- Rollback: ${i.tableName}\n${i.rollbackSql}`);
  const warnings = items.flatMap((i) => i.warnings);

  return {
    items,
    summary: {
      total: items.length,
      createCount: items.filter((i) => i.status === 'create_table').length,
      alterCount: items.filter((i) => i.status === 'alter_table').length,
      identicalCount: items.filter((i) => i.status === 'identical').length,
      extraCount: items.filter((i) => i.status === 'extra_in_target').length,
    },
    combinedSyncSql:
      syncBlocks.length > 0 ? syncBlocks.join('\n\n') : '-- 源库与目标库表结构完全一致，无需同步',
    combinedRollbackSql: rollbackBlocks.join('\n\n'),
    warnings,
  };
}
