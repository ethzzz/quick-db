import type { SqlDialect, TableSchema } from './types';
import {
  buildCreateTableSql,
  formatColumnType,
  qualifyTable,
} from './sqlBuilder';
import { buildBatchInsertSqlChunks } from './mockGenerator';

function escapeMd(val?: string): string {
  if (!val) return '-';
  return val.replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');
}

function escapeHtml(val?: string): string {
  if (!val) return '';
  return val
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function buildMarkdownDictionary(
  database: string,
  schemas: TableSchema[],
  dialect: SqlDialect = 'mysql'
): string {
  const now = new Date().toISOString().slice(0, 19).replace('T', ' ');
  const engineLabel =
    dialect === 'postgres' ? 'PostgreSQL' : dialect === 'sqlite' ? 'SQLite' : 'MySQL';
  const lines: string[] = [
    `# 数据库数据字典：${database}`,
    '',
    `> 由 **QuickDB** 自动生成 · 数据源：\`${engineLabel}\` · 共 **${schemas.length}** 张表 · 生成时间：${now}`,
    '',
    '## 目录概览',
    '',
    '| # | 表名 | 字段数 | 索引数 | 引擎 / Schema | 表说明 |',
    '| --- | --- | ---: | ---: | --- | --- |',
  ];

  schemas.forEach((s, idx) => {
    const anchor = s.name.toLowerCase().replace(/[^a-z0-9_\u4e00-\u9fa5-]+/g, '-');
    lines.push(
      `| ${idx + 1} | [\`${s.name}\`](#${anchor}) | ${s.columns.length} | ${s.indexes.length} | ${escapeMd(s.engine)} | ${escapeMd(s.comment)} |`
    );
  });

  lines.push('');

  for (const schema of schemas) {
    lines.push(`## ${schema.name}`);
    lines.push('');
    if (schema.comment) {
      lines.push(`**表说明**：${schema.comment}`);
      lines.push('');
    }
    lines.push(
      `- **引擎 / Schema**：\`${schema.engine || '-'}\` · **字符集**：\`${schema.charset || '-'}\``
    );
    lines.push('');
    lines.push('| 字段名 | 类型 | 主键 | 自增 | 可空 | 默认值 | 说明 |');
    lines.push('| --- | --- | :---: | :---: | :---: | --- | --- |');

    for (const col of schema.columns) {
      lines.push(
        `| \`${col.name}\` | \`${formatColumnType(col, dialect)}\` | ${col.primaryKey ? 'PK' : ''} | ${col.autoIncrement ? 'AI' : ''} | ${col.nullable ? 'YES' : 'NO'} | ${escapeMd(col.defaultValue)} | ${escapeMd(col.comment)} |`
      );
    }

    if (schema.indexes.length > 0) {
      lines.push('');
      lines.push('**二级索引**：');
      lines.push('');
      lines.push('| 索引名 | 类型 | 包含字段 | 注释 |');
      lines.push('| --- | --- | --- | --- |');
      for (const idx of schema.indexes) {
        lines.push(
          `| \`${idx.name}\` | \`${idx.type}\` | \`${idx.columns.join(', ')}\` | ${escapeMd(idx.comment)} |`
        );
      }
    }

    lines.push('');
  }

  return lines.join('\n');
}

export function buildHtmlDictionary(
  database: string,
  schemas: TableSchema[],
  dialect: SqlDialect = 'mysql'
): string {
  const now = new Date().toISOString().slice(0, 19).replace('T', ' ');
  const engineLabel =
    dialect === 'postgres' ? 'PostgreSQL' : dialect === 'sqlite' ? 'SQLite' : 'MySQL';

  const navItems = schemas
    .map(
      (s) =>
        `<a class="nav-item" href="#tbl-${escapeHtml(s.name)}" data-search="${escapeHtml(`${s.name} ${s.comment}`.toLowerCase())}">
          <span class="nav-name">${escapeHtml(s.name)}</span>
          <span class="nav-meta">${s.columns.length} 列</span>
        </a>`
    )
    .join('\n');

  const sections = schemas
    .map((s) => {
      const colRows = s.columns
        .map(
          (c) => `<tr>
            <td class="mono bold">${escapeHtml(c.name)}</td>
            <td class="mono type">${escapeHtml(formatColumnType(c, dialect))}</td>
            <td>${c.primaryKey ? '<span class="badge pk">PK</span>' : ''}${c.autoIncrement ? '<span class="badge ai">AI</span>' : ''}</td>
            <td>${c.nullable ? '<span class="muted">YES</span>' : '<strong>NO</strong>'}</td>
            <td class="mono">${escapeHtml(c.defaultValue ?? '-')}</td>
            <td>${escapeHtml(c.comment || '-')}</td>
          </tr>`
        )
        .join('\n');

      const idxBlock =
        s.indexes.length > 0
          ? `<div class="idx-block">
              <h4>索引清单 (${s.indexes.length})</h4>
              <table>
                <thead><tr><th>索引名</th><th>类型</th><th>包含字段</th><th>说明</th></tr></thead>
                <tbody>
                  ${s.indexes
                    .map(
                      (i) =>
                        `<tr><td class="mono">${escapeHtml(i.name)}</td><td><span class="badge idx">${escapeHtml(i.type)}</span></td><td class="mono">${escapeHtml(i.columns.join(', '))}</td><td>${escapeHtml(i.comment || '-')}</td></tr>`
                    )
                    .join('')}
                </tbody>
              </table>
            </div>`
          : '';

      return `<section class="table-card" id="tbl-${escapeHtml(s.name)}" data-search="${escapeHtml(`${s.name} ${s.comment}`.toLowerCase())}">
        <div class="table-header">
          <div>
            <h2>${escapeHtml(s.name)}</h2>
            ${s.comment ? `<p class="table-comment">${escapeHtml(s.comment)}</p>` : ''}
          </div>
          <div class="table-meta">
            <span class="badge">${escapeHtml(s.engine || engineLabel)}</span>
            <span class="badge">${escapeHtml(s.charset || 'UTF8')}</span>
            <span class="badge">${s.columns.length} 字段</span>
          </div>
        </div>
        <table>
          <thead>
            <tr><th>字段名</th><th>数据类型</th><th>约束</th><th>可空</th><th>默认值</th><th>业务注释</th></tr>
          </thead>
          <tbody>${colRows}</tbody>
        </table>
        ${idxBlock}
      </section>`;
    })
    .join('\n');

  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(database)} — 数据字典 (QuickDB)</title>
  <style>
    * { box-sizing: border-box; }
    body { margin: 0; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif; background: #f4f6fa; color: #0f172a; display: flex; min-height: 100vh; }
    aside { width: 270px; background: #ffffff; border-right: 1px solid #e5eaf2; padding: 16px; position: sticky; top: 0; height: 100vh; overflow-y: auto; flex-shrink: 0; }
    main { flex: 1; padding: 24px 32px; max-width: 1120px; }
    h1 { margin: 0 0 6px; font-size: 20px; }
    .subtitle { font-size: 12px; color: #64748b; margin-bottom: 14px; }
    #search { width: 100%; padding: 8px 10px; border: 1px solid #cbd5e1; border-radius: 8px; font-size: 13px; margin-bottom: 12px; outline: none; }
    #search:focus { border-color: #2563eb; }
    .nav-item { display: flex; justify-content: space-between; align-items: center; padding: 7px 9px; border-radius: 7px; text-decoration: none; color: #334155; font-size: 13px; margin-bottom: 2px; }
    .nav-item:hover { background: #eff6ff; color: #1d4ed8; }
    .nav-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-family: Consolas, monospace; }
    .nav-meta { font-size: 11px; color: #94a3b8; flex-shrink: 0; margin-left: 8px; }
    .table-card { background: #fff; border: 1px solid #e5eaf2; border-radius: 12px; padding: 18px 20px; margin-bottom: 18px; box-shadow: 0 1px 2px rgba(15,23,42,0.03); }
    .table-header { display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; margin-bottom: 12px; }
    .table-header h2 { margin: 0; font-size: 17px; font-family: Consolas, monospace; color: #1d4ed8; }
    .table-comment { margin: 4px 0 0; font-size: 13px; color: #475569; }
    .table-meta { display: flex; gap: 6px; flex-wrap: wrap; }
    table { width: 100%; border-collapse: collapse; font-size: 13px; }
    th, td { text-align: left; padding: 8px 10px; border-bottom: 1px solid #eef2f6; }
    th { background: #f8fafc; color: #475569; font-weight: 600; font-size: 12px; }
    .mono { font-family: "Cascadia Code", Consolas, monospace; font-size: 12.5px; }
    .bold { font-weight: 600; }
    .type { color: #0369a1; }
    .muted { color: #94a3b8; }
    .badge { display: inline-block; padding: 1px 7px; border-radius: 5px; font-size: 11px; background: #f1f5f9; color: #475569; margin-right: 4px; }
    .badge.pk { background: #fef3c7; color: #b45309; font-weight: 600; }
    .badge.ai { background: #dbeafe; color: #1d4ed8; font-weight: 600; }
    .badge.idx { background: #ede9fe; color: #6d28d9; }
    .idx-block { margin-top: 14px; }
    .idx-block h4 { margin: 0 0 8px; font-size: 13px; color: #334155; }
    .hidden { display: none !important; }
    @media print { aside { display: none; } main { padding: 0; max-width: none; } }
  </style>
</head>
<body>
  <aside>
    <h1>${escapeHtml(database)}</h1>
    <div class="subtitle">${escapeHtml(engineLabel)} · ${schemas.length} 张表 · ${now}</div>
    <input id="search" type="search" placeholder="过滤表名或注释..." />
    <nav id="nav">${navItems}</nav>
  </aside>
  <main>
    ${sections}
  </main>
  <script>
    const input = document.getElementById('search');
    input.addEventListener('input', () => {
      const q = input.value.trim().toLowerCase();
      document.querySelectorAll('.nav-item, .table-card').forEach((el) => {
        const text = el.getAttribute('data-search') || '';
        el.classList.toggle('hidden', Boolean(q) && !text.includes(q));
      });
    });
  </script>
</body>
</html>`;
}

export function buildTableSqlDumpBlock(
  schema: TableSchema,
  rows: Record<string, unknown>[],
  options: {
    includeDrop: boolean;
    includeDdl: boolean;
    includeData: boolean;
    dialect: SqlDialect;
  }
): string {
  const parts: string[] = [
    `-- ------------------------------------------------------------`,
    `-- Table: ${schema.database}.${schema.name}${schema.comment ? ` (${schema.comment})` : ''}`,
    `-- ------------------------------------------------------------`,
  ];
  const fullTable = qualifyTable(schema.database, schema.name, options.dialect);

  if (options.includeDrop) {
    parts.push(`DROP TABLE IF EXISTS ${fullTable};`);
  }
  if (options.includeDdl) {
    parts.push(buildCreateTableSql(schema, options.dialect).sql);
  }
  if (options.includeData && rows.length > 0) {
    const chunks = buildBatchInsertSqlChunks(
      schema.database,
      schema.name,
      schema.columns,
      rows,
      200,
      options.dialect
    );
    parts.push(...chunks);
  }

  return parts.join('\n\n');
}
