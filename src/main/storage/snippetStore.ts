import { app } from 'electron';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { SnippetInput, SnippetItem } from '@shared/types';

const SNIPPETS_FILE = 'snippets.json';

const STARTER_SNIPPETS: Omit<SnippetItem, 'id' | 'createdAt'>[] = [
  {
    title: '查看当前库表体积排行 Top 20',
    engine: 'mysql',
    description: '快速定位占用空间最大的数据表',
    content: `SELECT table_name, table_rows, ROUND((data_length + index_length) / 1024 / 1024, 2) AS size_mb\nFROM information_schema.tables\nWHERE table_schema = DATABASE()\nORDER BY (data_length + index_length) DESC\nLIMIT 20;`,
  },
  {
    title: '查看当前活跃连接与慢查询线程',
    engine: 'mysql',
    description: '排查锁等待或慢 SQL',
    content: 'SHOW FULL PROCESSLIST;',
  },
  {
    title: '查看 Redis 内存与碎片率详情',
    engine: 'redis',
    description: '排查内存占用与 mem_fragmentation_ratio',
    content: 'INFO memory',
  },
  {
    title: '查看 Redis 最近 10 条慢日志',
    engine: 'redis',
    description: '定位耗时命令',
    content: 'SLOWLOG GET 10',
  },
  {
    title: '查看 SQLite 所有表与建表 DDL',
    engine: 'sqlite',
    description: '列出 sqlite_master 中全部业务表定义',
    content: "SELECT name, sql FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name;",
  },
  {
    title: '检查 SQLite 数据库完整性',
    engine: 'sqlite',
    description: '执行 PRAGMA integrity_check 排查文件损坏',
    content: 'PRAGMA integrity_check;',
  },
];

function getSnippetsPath(): string {
  return path.join(app.getPath('userData'), SNIPPETS_FILE);
}

export class SnippetStore {
  private readAll(): SnippetItem[] {
    const filePath = getSnippetsPath();
    if (!fs.existsSync(filePath)) {
      const seeded: SnippetItem[] = STARTER_SNIPPETS.map((s) => ({
        id: crypto.randomUUID(),
        createdAt: new Date().toISOString(),
        ...s,
      }));
      this.writeAll(seeded);
      return seeded;
    }
    try {
      const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  private writeAll(items: SnippetItem[]): void {
    const filePath = getSnippetsPath();
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(filePath, JSON.stringify(items, null, 2), 'utf8');
  }

  list(): SnippetItem[] {
    return this.readAll();
  }

  save(input: SnippetInput): SnippetItem {
    const all = this.readAll();
    const now = new Date().toISOString();
    if (input.id) {
      const idx = all.findIndex((item) => item.id === input.id);
      if (idx >= 0) {
        const updated: SnippetItem = {
          ...all[idx],
          title: input.title.trim(),
          engine: input.engine,
          content: input.content,
          description: input.description?.trim() || '',
        };
        all[idx] = updated;
        this.writeAll(all);
        return updated;
      }
    }

    const created: SnippetItem = {
      id: crypto.randomUUID(),
      title: input.title.trim(),
      engine: input.engine,
      content: input.content,
      description: input.description?.trim() || '',
      createdAt: now,
    };
    all.unshift(created);
    this.writeAll(all);
    return created;
  }

  delete(id: string): void {
    this.writeAll(this.readAll().filter((item) => item.id !== id));
  }
}

export const snippetStore = new SnippetStore();
