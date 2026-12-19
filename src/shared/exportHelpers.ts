import type { ColumnDef, RedisKeySummary, SqlDialect } from './types';
import { formatSqlLiteral, qualifyTable, quoteId } from './sqlBuilder';

function escapeCsvCell(value: unknown): string {
  if (value === null || value === undefined) return '';
  const str = typeof value === 'object' ? JSON.stringify(value) : String(value);
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

/**
 * Generates UTF-8 BOM CSV so Microsoft Excel opens Chinese characters cleanly.
 */
export function buildCsvExport(columns: string[], rows: Record<string, unknown>[]): string {
  const header = columns.map(escapeCsvCell).join(',');
  const lines = rows.map((row) => columns.map((c) => escapeCsvCell(row[c])).join(','));
  return `\uFEFF${[header, ...lines].join('\r\n')}`;
}

export function buildJsonExport(rows: Record<string, unknown>[]): string {
  return JSON.stringify(rows, null, 2);
}

export function buildInsertSqlExport(
  database: string,
  table: string,
  columns: ColumnDef[],
  rows: Record<string, unknown>[],
  dialect: SqlDialect = 'mysql'
): string {
  if (rows.length === 0) return `-- 表 ${database}.${table} 当前页无数据`;
  const fullTable = qualifyTable(database, table, dialect);
  const colNames = columns.map((c) => quoteId(c.name, dialect)).join(', ');
  const header = `-- QuickDB Data Export: ${database}.${table} (${rows.length} rows)\n`;
  const stmts = rows.map((row) => {
    const vals = columns.map((c) => formatSqlLiteral(row[c.name], c.type, dialect)).join(', ');
    return `INSERT INTO ${fullTable} (${colNames}) VALUES (${vals});`;
  });
  return `${header}${stmts.join('\n')}\n`;
}

export interface RedisTreeFolderNode {
  id: string;
  label: string;
  isFolder: true;
  keyCount: number;
  children: RedisTreeNode[];
}

export interface RedisTreeLeafNode {
  id: string;
  label: string;
  isFolder: false;
  item: RedisKeySummary;
}

export type RedisTreeNode = RedisTreeFolderNode | RedisTreeLeafNode;

/**
 * Groups Redis keys into a collapsible prefix tree using the configured separator (default ':').
 */
export function buildRedisPrefixTree(
  items: RedisKeySummary[],
  separator = ':'
): RedisTreeNode[] {
  const sep = separator || ':';

  interface MutableFolder {
    id: string;
    label: string;
    folders: Map<string, MutableFolder>;
    leaves: RedisTreeLeafNode[];
  }

  const root: MutableFolder = {
    id: '__root__',
    label: '',
    folders: new Map(),
    leaves: [],
  };

  for (const item of items) {
    const parts = item.key.split(sep);
    if (parts.length <= 1) {
      root.leaves.push({
        id: `leaf:${item.key}`,
        label: item.key,
        isFolder: false,
        item,
      });
      continue;
    }

    let cursor = root;
    const prefixParts: string[] = [];
    for (let i = 0; i < parts.length - 1; i++) {
      const seg = parts[i] || '(empty)';
      prefixParts.push(parts[i]);
      const folderId = `folder:${prefixParts.join(sep)}`;
      let next = cursor.folders.get(seg);
      if (!next) {
        next = {
          id: folderId,
          label: seg,
          folders: new Map(),
          leaves: [],
        };
        cursor.folders.set(seg, next);
      }
      cursor = next;
    }

    cursor.leaves.push({
      id: `leaf:${item.key}`,
      label: parts[parts.length - 1] || item.key,
      isFolder: false,
      item,
    });
  }

  function finalize(folder: MutableFolder): { nodes: RedisTreeNode[]; totalKeys: number } {
    const folderNodes: RedisTreeFolderNode[] = [];
    let totalKeys = folder.leaves.length;

    const sortedFolders = Array.from(folder.folders.values()).sort((a, b) =>
      a.label.localeCompare(b.label)
    );
    for (const sub of sortedFolders) {
      const subRes = finalize(sub);
      totalKeys += subRes.totalKeys;
      folderNodes.push({
        id: sub.id,
        label: sub.label,
        isFolder: true,
        keyCount: subRes.totalKeys,
        children: subRes.nodes,
      });
    }

    const sortedLeaves = [...folder.leaves].sort((a, b) => a.label.localeCompare(b.label));
    return {
      nodes: [...folderNodes, ...sortedLeaves],
      totalKeys,
    };
  }

  return finalize(root).nodes;
}
