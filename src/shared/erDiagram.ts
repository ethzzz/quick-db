import type { SqlDialect, TableSchema } from './types';
import { formatColumnType } from './sqlBuilder';

export interface ErNode {
  id: string;
  tableName: string;
  comment: string;
  x: number;
  y: number;
  width: number;
  height: number;
  columns: {
    name: string;
    typeLabel: string;
    primaryKey: boolean;
    nullable: boolean;
    isFk: boolean;
  }[];
}

export interface ErEdge {
  id: string;
  fromTable: string;
  fromColumn: string;
  toTable: string;
  toColumn: string;
  label: string;
}

export interface ErGraph {
  nodes: ErNode[];
  edges: ErEdge[];
}

function stripTablePrefix(tableName: string): string {
  const bare = tableName.includes('.') ? tableName.split('.').pop()! : tableName;
  return bare.replace(/^(t|tb|tbl|sys|biz|app|core)_/i, '').toLowerCase();
}

function singularize(word: string): string {
  if (word.endsWith('ies') && word.length > 4) return `${word.slice(0, -3)}y`;
  if (word.endsWith('ses') && word.length > 4) return word.slice(0, -2);
  if (word.endsWith('s') && !word.endsWith('ss') && word.length > 3) return word.slice(0, -1);
  return word;
}

/**
 * Infers table relationships from *_id foreign-key naming conventions and computes an initial grid layout.
 */
export function buildErGraph(
  schemas: TableSchema[],
  dialect: SqlDialect = 'mysql'
): ErGraph {
  // Map candidate entity names (e.g. "user", "sys_user", "users") -> target schema
  const entityMap = new Map<string, { tableName: string; pkColumn: string }>();
  for (const s of schemas) {
    const pkCol = s.columns.find((c) => c.primaryKey)?.name || 'id';
    const bare = (s.name.includes('.') ? s.name.split('.').pop()! : s.name).toLowerCase();
    const stripped = stripTablePrefix(bare);
    const candidates = new Set([bare, singularize(bare), stripped, singularize(stripped)]);
    for (const key of candidates) {
      if (key && !entityMap.has(key)) {
        entityMap.set(key, { tableName: s.name, pkColumn: pkCol });
      }
    }
  }

  const edges: ErEdge[] = [];
  const fkColsByTable = new Map<string, Set<string>>();

  for (const s of schemas) {
    for (const col of s.columns) {
      const lower = col.name.toLowerCase();
      if (col.primaryKey || !lower.endsWith('_id') || lower === 'tenant_id') continue;
      const stem = lower.slice(0, -3);
      if (!stem) continue;

      const target =
        entityMap.get(stem) ??
        entityMap.get(singularize(stem)) ??
        entityMap.get(`${stem}s`);

      if (target && target.tableName !== s.name) {
        const edgeId = `${s.name}.${col.name}->${target.tableName}.${target.pkColumn}`;
        edges.push({
          id: edgeId,
          fromTable: s.name,
          fromColumn: col.name,
          toTable: target.tableName,
          toColumn: target.pkColumn,
          label: `${col.name} → ${target.pkColumn}`,
        });
        const set = fkColsByTable.get(s.name) ?? new Set<string>();
        set.add(col.name);
        fkColsByTable.set(s.name, set);
      }
    }
  }

  // Compute balanced multi-column grid positions
  const colsPerRow = Math.max(2, Math.min(4, Math.ceil(Math.sqrt(schemas.length || 1))));
  const nodeWidth = 264;
  const colGap = 86;
  const rowGap = 64;
  const headerH = 44;
  const rowH = 24;

  const rowHeights: number[] = [];
  schemas.forEach((s, idx) => {
    const r = Math.floor(idx / colsPerRow);
    const visibleCols = Math.min(s.columns.length, 16);
    const h = headerH + visibleCols * rowH + (s.columns.length > 16 ? 22 : 12);
    rowHeights[r] = Math.max(rowHeights[r] ?? 0, h);
  });

  const nodes: ErNode[] = schemas.map((s, idx) => {
    const r = Math.floor(idx / colsPerRow);
    const c = idx % colsPerRow;
    const x = 40 + c * (nodeWidth + colGap);
    let y = 40;
    for (let i = 0; i < r; i++) {
      y += (rowHeights[i] ?? 200) + rowGap;
    }
    const visibleCols = s.columns.slice(0, 16);
    const height = headerH + visibleCols.length * rowH + (s.columns.length > 16 ? 22 : 12);
    const fkSet = fkColsByTable.get(s.name) ?? new Set<string>();

    return {
      id: s.name,
      tableName: s.name,
      comment: s.comment,
      x,
      y,
      width: nodeWidth,
      height,
      columns: visibleCols.map((col) => ({
        name: col.name,
        typeLabel: formatColumnType(col, dialect),
        primaryKey: col.primaryKey,
        nullable: col.nullable,
        isFk: fkSet.has(col.name),
      })),
    };
  });

  return { nodes, edges };
}

function escapeXml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function exportErDiagramSvg(nodes: ErNode[], edges: ErEdge[], dark = false): string {
  if (nodes.length === 0) {
    return '<svg xmlns="http://www.w3.org/2000/svg" width="400" height="120"></svg>';
  }
  const maxX = Math.max(...nodes.map((n) => n.x + n.width)) + 60;
  const maxY = Math.max(...nodes.map((n) => n.y + n.height)) + 60;
  const nodeMap = new Map(nodes.map((n) => [n.id, n]));

  const bg = dark ? '#0b1120' : '#f8fafc';
  const cardBg = dark ? '#111827' : '#ffffff';
  const cardStroke = dark ? '#334155' : '#cbd5e1';
  const headerBg = dark ? '#1e3a8a' : '#2563eb';
  const textMain = dark ? '#f1f5f9' : '#0f172a';
  const textMuted = dark ? '#94a3b8' : '#64748b';
  const edgeColor = dark ? '#60a5fa' : '#2563eb';

  const edgeSvg = edges
    .map((e) => {
      const from = nodeMap.get(e.fromTable);
      const to = nodeMap.get(e.toTable);
      if (!from || !to) return '';
      const fromRight = from.x + from.width / 2 <= to.x + to.width / 2;
      const x1 = fromRight ? from.x + from.width : from.x;
      const y1 = from.y + 44 + Math.max(0, from.columns.findIndex((c) => c.name === e.fromColumn)) * 24 + 12;
      const x2 = fromRight ? to.x : to.x + to.width;
      const y2 = to.y + 44 + Math.max(0, to.columns.findIndex((c) => c.name === e.toColumn)) * 24 + 12;
      const dx = Math.max(48, Math.abs(x2 - x1) * 0.45);
      const cx1 = fromRight ? x1 + dx : x1 - dx;
      const cx2 = fromRight ? x2 - dx : x2 + dx;
      return `<path d="M ${x1} ${y1} C ${cx1} ${y1}, ${cx2} ${y2}, ${x2} ${y2}" fill="none" stroke="${edgeColor}" stroke-width="1.8" stroke-dasharray="5 3" marker-end="url(#arrow)" />`;
    })
    .join('\n  ');

  const nodeSvg = nodes
    .map((n) => {
      const rows = n.columns
        .map((c, idx) => {
          const cy = n.y + 44 + idx * 24 + 16;
          const badge = c.primaryKey ? '🔑 ' : c.isFk ? '🔗 ' : '';
          return `<text x="${n.x + 12}" y="${cy}" font-size="12" fill="${textMain}" font-family="Consolas, monospace">${escapeXml(`${badge}${c.name}`)}</text>
    <text x="${n.x + n.width - 12}" y="${cy}" text-anchor="end" font-size="11" fill="${textMuted}" font-family="Consolas, monospace">${escapeXml(c.typeLabel)}</text>`;
        })
        .join('\n    ');

      return `<g>
    <rect x="${n.x}" y="${n.y}" width="${n.width}" height="${n.height}" rx="10" fill="${cardBg}" stroke="${cardStroke}" stroke-width="1.2" />
    <path d="M ${n.x + 10} ${n.y} H ${n.x + n.width - 10} Q ${n.x + n.width} ${n.y} ${n.x + n.width} ${n.y + 10} V ${n.y + 38} H ${n.x} V ${n.y + 10} Q ${n.x} ${n.y} ${n.x + 10} ${n.y} Z" fill="${headerBg}" />
    <text x="${n.x + 12}" y="${n.y + 24}" font-size="13" font-weight="700" fill="#ffffff" font-family="Consolas, sans-serif">${escapeXml(n.tableName)}</text>
    ${rows}
  </g>`;
    })
    .join('\n  ');

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${maxX}" height="${maxY}" viewBox="0 0 ${maxX} ${maxY}">
  <defs>
    <marker id="arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
      <path d="M 0 1 L 10 5 L 0 9 z" fill="${edgeColor}" />
    </marker>
  </defs>
  <rect width="100%" height="100%" fill="${bg}" />
  ${edgeSvg}
  ${nodeSvg}
</svg>`;
}
