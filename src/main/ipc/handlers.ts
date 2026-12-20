import { app, dialog, ipcMain, shell } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import type {
  AppSettings,
  BatchImportRowsRequest,
  BatchMockInsertRequest,
  ConnectionInput,
  ExecuteSqlRequest,
  IpcResponse,
  QueryRowsRequest,
  RedisBatchMockRequest,
  RedisScanKeysRequest,
  RedisSetKeyRequest,
  SaveTextFileRequest,
  SnippetInput,
  SqlDumpRequest,
  TableSchema,
} from '@shared/types';
import { buildTableSqlDumpBlock } from '@shared/docExporter';
import { quoteId, toSqlDialect } from '@shared/sqlBuilder';
import { adapterRegistry } from '@main/adapters';
import { connectionStore } from '@main/storage/connectionStore';
import { historyStore } from '@main/storage/historyStore';
import { settingsStore } from '@main/storage/settingsStore';
import { snippetStore } from '@main/storage/snippetStore';
import { updaterService } from '@main/updater';

function ok<T>(data: T): IpcResponse<T> {
  return { success: true, data };
}

function fail<T>(err: unknown): IpcResponse<T> {
  const message = err instanceof Error ? err.message : String(err);
  return { success: false, error: message };
}

function requireProfile(connectionId: string) {
  const profile = connectionStore.getById(connectionId);
  if (!profile) {
    throw new Error('找不到对应的数据库连接配置，请刷新连接列表');
  }
  return profile;
}

export function registerIpcHandlers(): void {
  ipcMain.handle('adapters:list', async () => {
    try {
      return ok(adapterRegistry.listCapabilities());
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle('connections:list', async () => {
    try {
      return ok(connectionStore.list());
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle('connections:save', async (_e, input: ConnectionInput) => {
    try {
      const saved = connectionStore.save(input);
      const adapter = adapterRegistry.get(saved.type);
      await adapter.disconnect(saved.id);
      return ok(saved);
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle('connections:delete', async (_e, id: string) => {
    try {
      const existing = connectionStore.getById(id);
      if (existing) {
        await adapterRegistry.get(existing.type).disconnect(id);
      }
      connectionStore.delete(id);
      return ok({ id });
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle('connections:clone', async (_e, id: string) => {
    try {
      return ok(connectionStore.clone(id));
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle('connections:exportJson', async (_e, includePasswords: boolean) => {
    try {
      const list = connectionStore.list();
      const saveRes = await dialog.showSaveDialog({
        title: '导出 QuickDB 连接配置',
        defaultPath: `quickdb-connections-${new Date().toISOString().slice(0, 10)}.json`,
        filters: [{ name: 'JSON 配置文件', extensions: ['json'] }],
      });
      if (saveRes.canceled || !saveRes.filePath) {
        return ok({ canceled: true });
      }
      const payload = {
        app: 'QuickDB',
        schemaVersion: 1,
        exportedAt: new Date().toISOString(),
        includesPasswords: Boolean(includePasswords),
        connections: list.map(({ id: _id, createdAt: _c, updatedAt: _u, ...rest }) => ({
          ...rest,
          password: includePasswords ? rest.password : '',
          ssh: rest.ssh
            ? {
                ...rest.ssh,
                password: includePasswords ? rest.ssh.password : '',
                passphrase: includePasswords ? rest.ssh.passphrase : '',
              }
            : undefined,
        })),
      };
      fs.writeFileSync(saveRes.filePath, JSON.stringify(payload, null, 2), 'utf8');
      return ok({ canceled: false, filePath: saveRes.filePath, count: list.length });
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle('connections:importJson', async () => {
    try {
      const openRes = await dialog.showOpenDialog({
        title: '导入 QuickDB 连接配置',
        filters: [{ name: 'JSON 配置文件', extensions: ['json'] }],
        properties: ['openFile'],
      });
      if (openRes.canceled || openRes.filePaths.length === 0) {
        return ok({ canceled: true });
      }
      const raw = JSON.parse(fs.readFileSync(openRes.filePaths[0], 'utf8'));
      const items: unknown[] = Array.isArray(raw)
        ? raw
        : Array.isArray(raw?.connections)
          ? raw.connections
          : [];
      if (items.length === 0) {
        throw new Error('文件中未找到有效的连接配置列表');
      }

      const existingKeys = new Set(
        connectionStore
          .list()
          .map((c) =>
            c.type === 'sqlite'
              ? `${c.type}|${c.name}|${c.filePath ?? ''}`
              : `${c.type}|${c.name}|${c.host}|${c.port}`
          )
      );
      let imported = 0;
      let skipped = 0;
      for (const item of items) {
        if (!item || typeof item !== 'object') {
          skipped += 1;
          continue;
        }
        const rec = item as Partial<ConnectionInput>;
        const validType =
          rec.type === 'mysql' ||
          rec.type === 'redis' ||
          rec.type === 'postgres' ||
          rec.type === 'sqlite';
        if (
          !rec.name ||
          !validType ||
          (rec.type === 'sqlite' ? !rec.filePath : !rec.host || !rec.port)
        ) {
          skipped += 1;
          continue;
        }
        const sig =
          rec.type === 'sqlite'
            ? `${rec.type}|${rec.name}|${rec.filePath ?? ''}`
            : `${rec.type}|${rec.name}|${rec.host}|${rec.port}`;
        if (existingKeys.has(sig)) {
          skipped += 1;
          continue;
        }
        connectionStore.save({
          name: rec.name,
          type: rec.type!,
          env: rec.env ?? 'local',
          host: rec.host ?? (rec.type === 'sqlite' ? 'local' : ''),
          port: Number(rec.port ?? 0),
          username: rec.username ?? '',
          password: rec.password ?? '',
          database: rec.database,
          filePath: rec.filePath,
          charset: rec.charset ?? (rec.type === 'sqlite' ? 'UTF-8' : 'utf8mb4'),
          ssl: Boolean(rec.ssl),
          allowPublicKeyRetrieval: Boolean(rec.allowPublicKeyRetrieval),
          connectTimeout: rec.connectTimeout ?? 8000,
          redisDb: rec.redisDb ?? 0,
          ssh: rec.ssh,
        });
        existingKeys.add(sig);
        imported += 1;
      }

      return ok({ canceled: false, imported, skipped });
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle('settings:get', async () => {
    try {
      return ok(settingsStore.get());
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle('settings:save', async (_e, patch: Partial<AppSettings>) => {
    try {
      return ok(settingsStore.save(patch));
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle('system:getAppInfo', async () => {
    try {
      return ok({
        version: app.getVersion(),
        userDataPath: app.getPath('userData'),
        platform: process.platform,
        isPackaged: app.isPackaged,
      });
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle('system:openDataDir', async () => {
    try {
      await shell.openPath(app.getPath('userData'));
      return ok({ opened: true });
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle('system:pickPrivateKeyFile', async () => {
    try {
      const res = await dialog.showOpenDialog({
        title: '选择 SSH 私钥文件',
        properties: ['openFile', 'showHiddenFiles'],
        filters: [
          { name: 'SSH 私钥文件', extensions: ['pem', 'key', 'ppk', 'pub', '*'] },
          { name: '所有文件', extensions: ['*'] },
        ],
      });
      if (res.canceled || res.filePaths.length === 0) {
        return ok({ canceled: true });
      }
      return ok({ canceled: false, filePath: res.filePaths[0] });
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle('system:pickSqliteFile', async (_e, mode: 'open' | 'create') => {
    try {
      if (mode === 'create') {
        const res = await dialog.showSaveDialog({
          title: '新建 SQLite 数据库文件',
          defaultPath: 'quickdb-local.db',
          filters: [
            { name: 'SQLite 数据库文件', extensions: ['db', 'sqlite', 'sqlite3'] },
            { name: '所有文件', extensions: ['*'] },
          ],
        });
        if (res.canceled || !res.filePath) {
          return ok({ canceled: true });
        }
        return ok({ canceled: false, filePath: res.filePath });
      }
      const res = await dialog.showOpenDialog({
        title: '选择本地 SQLite 数据库文件',
        properties: ['openFile'],
        filters: [
          { name: 'SQLite 数据库文件', extensions: ['db', 'sqlite', 'sqlite3', 'db3', 's3db'] },
          { name: '所有文件', extensions: ['*'] },
        ],
      });
      if (res.canceled || res.filePaths.length === 0) {
        return ok({ canceled: true });
      }
      return ok({ canceled: false, filePath: res.filePaths[0] });
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle('system:saveTextFile', async (_e, req: SaveTextFileRequest) => {
    try {
      const saveRes = await dialog.showSaveDialog({
        title: req.title,
        defaultPath: req.defaultName,
        filters: [{ name: req.filterName, extensions: req.extensions }],
      });
      if (saveRes.canceled || !saveRes.filePath) {
        return ok({ canceled: true });
      }
      fs.writeFileSync(saveRes.filePath, req.content, 'utf8');
      return ok({ canceled: false, filePath: saveRes.filePath });
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle('system:pickSqlFile', async () => {
    try {
      const openRes = await dialog.showOpenDialog({
        title: '导入本地 SQL 脚本文件',
        properties: ['openFile'],
        filters: [
          { name: 'SQL 脚本文件', extensions: ['sql'] },
          { name: '文本文件', extensions: ['txt', '*'] },
        ],
      });
      if (openRes.canceled || openRes.filePaths.length === 0) {
        return ok({ canceled: true });
      }
      const filePath = openRes.filePaths[0];
      const stat = fs.statSync(filePath);
      const maxBytes = 10 * 1024 * 1024; // 10 MB safeguard
      if (stat.size > maxBytes) {
        throw new Error(
          `SQL 文件体积为 ${(stat.size / 1024 / 1024).toFixed(1)} MB，超过控制台 10 MB 安全上限，建议拆分后分批恢复`
        );
      }
      const content = fs.readFileSync(filePath, 'utf8').replace(/^\uFEFF/, '');
      return ok({
        canceled: false,
        filePath,
        fileName: path.basename(filePath),
        sizeBytes: stat.size,
        content,
      });
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle('updater:check', async () => {
    try {
      return ok(await updaterService.checkForUpdates());
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle('updater:download', async () => {
    try {
      await updaterService.downloadUpdate();
      return ok({ started: true });
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle('updater:install', async () => {
    try {
      updaterService.quitAndInstall();
      return ok({ installing: true });
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle('connections:test', async (_e, input: ConnectionInput) => {
    try {
      const adapter = adapterRegistry.get(input.type);
      const res = await adapter.testConnection(input);
      return ok(res);
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle('mysql:listDatabases', async (_e, connectionId: string) => {
    try {
      const profile = requireProfile(connectionId);
      const adapter = adapterRegistry.get(profile.type);
      if (!adapter.listDatabases) throw new Error(`${profile.type} 暂不支持列出数据库`);
      return ok(await adapter.listDatabases(profile));
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle(
    'mysql:createDatabase',
    async (
      _e,
      payload: { connectionId: string; name: string; charset: string; collation: string }
    ) => {
      const started = Date.now();
      const profile = connectionStore.getById(payload.connectionId);
      const dialect = profile?.type === 'postgres' ? 'postgres' : 'mysql';
      const sql =
        dialect === 'postgres'
          ? `CREATE DATABASE ${quoteId(payload.name, 'postgres')} WITH ENCODING '${payload.charset === 'utf8mb4' ? 'UTF8' : payload.charset}';`
          : `CREATE DATABASE ${quoteId(payload.name, 'mysql')} CHARACTER SET ${payload.charset} COLLATE ${payload.collation};`;
      try {
        if (!profile) throw new Error('找不到对应的数据库连接配置');
        const adapter = adapterRegistry.get(profile.type);
        if (!adapter.createDatabase) throw new Error(`${profile.type} 暂不支持新建数据库`);
        const res = await adapter.createDatabase(
          profile,
          payload.name,
          payload.charset,
          payload.collation
        );
        const log = historyStore.append({
          connectionId: profile.id,
          connectionName: profile.name,
          env: profile.env,
          database: payload.name,
          category: 'CREATE_DATABASE',
          summary: `新建数据库 ${payload.name}`,
          sql,
          rollbackHint: `DROP DATABASE IF EXISTS ${quoteId(payload.name, dialect)};`,
          status: 'success',
          affectedRows: res.affectedRows,
          durationMs: res.durationMs,
        });
        return ok({ ...res, logId: log.id });
      } catch (err) {
        if (profile) {
          historyStore.append({
            connectionId: profile.id,
            connectionName: profile.name,
            env: profile.env,
            database: payload.name,
            category: 'CREATE_DATABASE',
            summary: `新建数据库 ${payload.name}`,
            sql,
            status: 'error',
            durationMs: Date.now() - started,
            errorMessage: err instanceof Error ? err.message : String(err),
          });
        }
        return fail(err);
      }
    }
  );

  ipcMain.handle('mysql:listTables', async (_e, connectionId: string, database: string) => {
    try {
      const profile = requireProfile(connectionId);
      const adapter = adapterRegistry.get(profile.type);
      if (!adapter.listTables) throw new Error(`${profile.type} 暂不支持列出数据表`);
      return ok(await adapter.listTables(profile, database));
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle(
    'mysql:getTableSchema',
    async (_e, connectionId: string, database: string, table: string) => {
      try {
        const profile = requireProfile(connectionId);
        const adapter = adapterRegistry.get(profile.type);
        if (!adapter.getTableSchema) throw new Error(`${profile.type} 暂不支持读取表结构`);
        return ok(await adapter.getTableSchema(profile, database, table));
      } catch (err) {
        return fail(err);
      }
    }
  );

  ipcMain.handle(
    'mysql:getDatabaseSchemas',
    async (_e, connectionId: string, database: string, tables?: string[]) => {
      try {
        const profile = requireProfile(connectionId);
        const adapter = adapterRegistry.get(profile.type);
        if (!adapter.listTables || !adapter.getTableSchema) {
          throw new Error(`${profile.type} 暂不支持批量读取库结构`);
        }
        const targetNames =
          tables && tables.length > 0
            ? tables
            : (await adapter.listTables(profile, database)).map((t) => t.name);

        const schemas: TableSchema[] = [];
        const concurrency = 6;
        for (let i = 0; i < targetNames.length; i += concurrency) {
          const slice = targetNames.slice(i, i + concurrency);
          const batch = await Promise.all(
            slice.map((tbl) => adapter.getTableSchema!(profile, database, tbl))
          );
          schemas.push(...batch);
        }
        return ok(schemas);
      } catch (err) {
        return fail(err);
      }
    }
  );

  ipcMain.handle('mysql:exportSqlDump', async (_e, req: SqlDumpRequest) => {
    const started = Date.now();
    const profile = connectionStore.getById(req.connectionId);
    try {
      if (!profile) throw new Error('找不到对应的数据库连接配置');
      const adapter = adapterRegistry.get(profile.type);
      if (!adapter.listTables || !adapter.getTableSchema || !adapter.queryRows) {
        throw new Error(`${profile.type} 暂不支持 SQL 备份导出`);
      }

      const dialect = toSqlDialect(profile.type);
      const engineDisplay =
        dialect === 'postgres' ? 'PostgreSQL' : dialect === 'sqlite' ? 'SQLite' : 'MySQL';
      const targetNames =
        req.tables.length > 0
          ? req.tables
          : (await adapter.listTables(profile, req.database)).map((t) => t.name);

      if (targetNames.length === 0) {
        throw new Error('没有选择任何可导出的表');
      }

      const defaultFile =
        targetNames.length === 1
          ? `${req.database}_${targetNames[0]}_${new Date().toISOString().slice(0, 10)}.sql`
          : `${req.database}_backup_${new Date().toISOString().slice(0, 10)}.sql`;

      const saveRes = await dialog.showSaveDialog({
        title: `导出 SQL 备份脚本 (${req.database})`,
        defaultPath: defaultFile,
        filters: [{ name: 'SQL 脚本文件', extensions: ['sql'] }],
      });
      if (saveRes.canceled || !saveRes.filePath) {
        return ok({ canceled: true });
      }

      const maxRows = Math.max(1, Math.min(req.maxRowsPerTable ?? 2000, 20000));
      const header = [
        `-- ============================================================`,
        `-- QuickDB SQL Backup`,
        `-- Engine: ${engineDisplay}`,
        `-- Database: ${req.database}`,
        `-- Tables: ${targetNames.length}`,
        `-- Exported At: ${new Date().toISOString()}`,
        `-- ============================================================`,
        dialect === 'mysql'
          ? 'SET NAMES utf8mb4;\nSET FOREIGN_KEY_CHECKS = 0;'
          : dialect === 'sqlite'
            ? 'PRAGMA foreign_keys = OFF;'
            : '',
      ]
        .filter(Boolean)
        .join('\n');

      const blocks: string[] = [header];
      let totalRows = 0;

      for (const tbl of targetNames) {
        const schema = await adapter.getTableSchema(profile, req.database, tbl);
        let rows: Record<string, unknown>[] = [];
        if (req.includeData) {
          let page = 1;
          const pageSize = 500;
          while (rows.length < maxRows) {
            const qRes = await adapter.queryRows(profile, {
              connectionId: req.connectionId,
              database: req.database,
              table: tbl,
              page,
              pageSize: Math.min(pageSize, maxRows - rows.length),
            });
            rows.push(...qRes.rows);
            if (qRes.rows.length < pageSize || rows.length >= qRes.total) break;
            page += 1;
          }
          totalRows += rows.length;
        }
        blocks.push(
          buildTableSqlDumpBlock(schema, rows, {
            includeDrop: req.includeDrop,
            includeDdl: req.includeDdl,
            includeData: req.includeData,
            dialect,
          })
        );
      }

      if (dialect === 'mysql') {
        blocks.push('SET FOREIGN_KEY_CHECKS = 1;');
      } else if (dialect === 'sqlite') {
        blocks.push('PRAGMA foreign_keys = ON;');
      }

      fs.writeFileSync(saveRes.filePath, `${blocks.join('\n\n')}\n`, 'utf8');
      const durationMs = Date.now() - started;

      historyStore.append({
        connectionId: profile.id,
        connectionName: profile.name,
        env: profile.env,
        database: req.database,
        table: targetNames.length === 1 ? targetNames[0] : `${targetNames.length} 张表`,
        category: 'SQL_BACKUP',
        summary: `导出 SQL 备份（${targetNames.length} 表${req.includeData ? `，${totalRows} 行数据` : '，仅结构'}）`,
        sql: `-- Saved to ${saveRes.filePath}`,
        status: 'success',
        affectedRows: totalRows,
        durationMs,
      });

      return ok({
        canceled: false,
        filePath: saveRes.filePath,
        tableCount: targetNames.length,
        rowCount: totalRows,
        durationMs,
      });
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle('mysql:queryRows', async (_e, req: QueryRowsRequest) => {
    try {
      const profile = requireProfile(req.connectionId);
      const adapter = adapterRegistry.get(profile.type);
      if (!adapter.queryRows) throw new Error(`${profile.type} 暂不支持查询数据`);
      return ok(await adapter.queryRows(profile, req));
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle('mysql:executeSql', async (_e, req: ExecuteSqlRequest) => {
    const started = Date.now();
    const profile = connectionStore.getById(req.connectionId);
    try {
      if (!profile) throw new Error('找不到对应的数据库连接配置');
      const adapter = adapterRegistry.get(profile.type);
      if (!adapter.executeSql) throw new Error(`${profile.type} 暂不支持 SQL 执行`);
      const res = await adapter.executeSql(profile, req.sql, req.database);
      const log = historyStore.append({
        connectionId: profile.id,
        connectionName: profile.name,
        env: profile.env,
        database: req.database,
        table: req.table,
        category: req.category ?? 'RAW_SQL',
        summary: req.summary ?? '执行 SQL 语句',
        sql: req.sql,
        rollbackHint: req.rollbackHint,
        status: 'success',
        affectedRows: res.affectedRows,
        durationMs: res.durationMs,
      });
      return ok({ ...res, logId: log.id });
    } catch (err) {
      if (profile) {
        historyStore.append({
          connectionId: profile.id,
          connectionName: profile.name,
          env: profile.env,
          database: req.database,
          table: req.table,
          category: req.category ?? 'RAW_SQL',
          summary: req.summary ?? '执行 SQL 语句',
          sql: req.sql,
          rollbackHint: req.rollbackHint,
          status: 'error',
          durationMs: Date.now() - started,
          errorMessage: err instanceof Error ? err.message : String(err),
        });
      }
      return fail(err);
    }
  });

  ipcMain.handle('mysql:batchMockInsert', async (_e, req: BatchMockInsertRequest) => {
    const started = Date.now();
    const profile = connectionStore.getById(req.connectionId);
    try {
      if (!profile) throw new Error('找不到对应的数据库连接配置');
      const adapter = adapterRegistry.get(profile.type);
      if (!adapter.batchMockInsert) throw new Error(`${profile.type} 暂不支持批量造测试数据`);
      const res = await adapter.batchMockInsert(profile, req);
      historyStore.append({
        connectionId: profile.id,
        connectionName: profile.name,
        env: profile.env,
        database: req.database,
        table: req.table,
        category: 'BATCH_MOCK_INSERT',
        summary: `批量造数 ${res.insertedRows} 条（分 ${res.chunkCount} 批事务写入）`,
        sql: `${res.sampleSql}\n-- 共批量事务写入 ${res.insertedRows} 条测试数据`,
        rollbackHint: `-- 可根据自增主键区间或时间戳清理刚生成的 ${res.insertedRows} 条测试数据`,
        status: 'success',
        affectedRows: res.insertedRows,
        durationMs: res.durationMs,
      });
      return ok(res);
    } catch (err) {
      if (profile) {
        historyStore.append({
          connectionId: profile.id,
          connectionName: profile.name,
          env: profile.env,
          database: req.database,
          table: req.table,
          category: 'BATCH_MOCK_INSERT',
          summary: `批量造数 ${req.rowCount} 条失败（已事务回滚）`,
          sql: `-- Table: ${req.database}.${req.table}, RowCount: ${req.rowCount}`,
          status: 'error',
          durationMs: Date.now() - started,
          errorMessage: err instanceof Error ? err.message : String(err),
        });
      }
      return fail(err);
    }
  });

  ipcMain.handle('mysql:batchImportRows', async (_e, req: BatchImportRowsRequest) => {
    const started = Date.now();
    const profile = connectionStore.getById(req.connectionId);
    try {
      if (!profile) throw new Error('找不到对应的数据库连接配置');
      const adapter = adapterRegistry.get(profile.type);
      if (!adapter.batchImportRows) throw new Error(`${profile.type} 暂不支持批量导入`);
      const res = await adapter.batchImportRows(profile, req);
      historyStore.append({
        connectionId: profile.id,
        connectionName: profile.name,
        env: profile.env,
        database: req.database,
        table: req.table,
        category: 'BATCH_IMPORT',
        summary: `批量导入 ${res.insertedRows} 条数据（分 ${res.chunkCount} 批事务提交）`,
        sql: `-- Batch imported ${res.insertedRows} rows into ${req.database}.${req.table}`,
        status: 'success',
        affectedRows: res.insertedRows,
        durationMs: res.durationMs,
      });
      return ok(res);
    } catch (err) {
      if (profile) {
        historyStore.append({
          connectionId: profile.id,
          connectionName: profile.name,
          env: profile.env,
          database: req.database,
          table: req.table,
          category: 'BATCH_IMPORT',
          summary: `批量导入 ${req.rows.length} 条数据失败（已回滚）`,
          sql: `-- Failed batch import into ${req.database}.${req.table}`,
          status: 'error',
          durationMs: Date.now() - started,
          errorMessage: err instanceof Error ? err.message : String(err),
        });
      }
      return fail(err);
    }
  });

  ipcMain.handle('redis:listDbs', async (_e, connectionId: string) => {
    try {
      const profile = requireProfile(connectionId);
      const adapter = adapterRegistry.get(profile.type);
      if (!adapter.listRedisDbs) throw new Error(`${profile.type} 不支持 Redis 逻辑库查询`);
      return ok(await adapter.listRedisDbs(profile));
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle('redis:getServerStats', async (_e, connectionId: string) => {
    try {
      const profile = requireProfile(connectionId);
      const adapter = adapterRegistry.get(profile.type);
      if (!adapter.getRedisServerStats) throw new Error(`${profile.type} 不支持 Redis 监控指标`);
      return ok(await adapter.getRedisServerStats(profile));
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle(
    'redis:deleteByPrefix',
    async (_e, payload: { connectionId: string; db: number; prefix: string }) => {
      const profile = connectionStore.getById(payload.connectionId);
      try {
        if (!profile) throw new Error('找不到对应的连接配置');
        const adapter = adapterRegistry.get(profile.type);
        if (!adapter.deleteRedisByPrefix) throw new Error(`${profile.type} 不支持按前缀删除`);
        const res = await adapter.deleteRedisByPrefix(profile, payload.db, payload.prefix);
        historyStore.append({
          connectionId: profile.id,
          connectionName: profile.name,
          env: profile.env,
          database: `DB ${payload.db}`,
          table: `${payload.prefix}*`,
          category: 'REDIS_PREFIX_OP',
          summary: `按前缀 "${payload.prefix}*" 批量删除 ${res.deleted} 个 Key`,
          sql: res.command,
          status: 'success',
          affectedRows: res.deleted,
          durationMs: res.durationMs,
        });
        return ok(res);
      } catch (err) {
        return fail(err);
      }
    }
  );

  ipcMain.handle(
    'redis:expireByPrefix',
    async (_e, payload: { connectionId: string; db: number; prefix: string; ttl: number }) => {
      const profile = connectionStore.getById(payload.connectionId);
      try {
        if (!profile) throw new Error('找不到对应的连接配置');
        const adapter = adapterRegistry.get(profile.type);
        if (!adapter.expireRedisByPrefix) throw new Error(`${profile.type} 不支持按前缀设置 TTL`);
        const res = await adapter.expireRedisByPrefix(
          profile,
          payload.db,
          payload.prefix,
          payload.ttl
        );
        historyStore.append({
          connectionId: profile.id,
          connectionName: profile.name,
          env: profile.env,
          database: `DB ${payload.db}`,
          table: `${payload.prefix}*`,
          category: 'REDIS_PREFIX_OP',
          summary:
            payload.ttl < 0
              ? `按前缀 "${payload.prefix}*" 设 ${res.updated} 个 Key 为永不过期`
              : `按前缀 "${payload.prefix}*" 设 ${res.updated} 个 Key 过期时间 ${payload.ttl}s`,
          sql: res.command,
          status: 'success',
          affectedRows: res.updated,
          durationMs: res.durationMs,
        });
        return ok(res);
      } catch (err) {
        return fail(err);
      }
    }
  );

  ipcMain.handle('snippets:list', async () => {
    try {
      return ok(snippetStore.list());
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle('snippets:save', async (_e, input: SnippetInput) => {
    try {
      return ok(snippetStore.save(input));
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle('snippets:delete', async (_e, id: string) => {
    try {
      snippetStore.delete(id);
      return ok({ id });
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle('redis:scanKeys', async (_e, req: RedisScanKeysRequest) => {
    try {
      const profile = requireProfile(req.connectionId);
      const adapter = adapterRegistry.get(profile.type);
      if (!adapter.scanRedisKeys) throw new Error(`${profile.type} 不支持 Redis Key 扫描`);
      return ok(await adapter.scanRedisKeys(profile, req));
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle('redis:getKeyDetail', async (_e, connectionId: string, db: number, key: string) => {
    try {
      const profile = requireProfile(connectionId);
      const adapter = adapterRegistry.get(profile.type);
      if (!adapter.getRedisKeyDetail) throw new Error(`${profile.type} 不支持读取 Key 详情`);
      return ok(await adapter.getRedisKeyDetail(profile, db, key));
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle('redis:setKey', async (_e, req: RedisSetKeyRequest) => {
    const started = Date.now();
    const profile = connectionStore.getById(req.connectionId);
    try {
      if (!profile) throw new Error('找不到对应的连接配置');
      const adapter = adapterRegistry.get(profile.type);
      if (!adapter.setRedisKey) throw new Error(`${profile.type} 不支持写入 Key`);
      const res = await adapter.setRedisKey(profile, req);
      historyStore.append({
        connectionId: profile.id,
        connectionName: profile.name,
        env: profile.env,
        database: `DB ${req.db}`,
        table: req.key,
        category: 'REDIS_SET',
        summary: `${req.overwrite ? '更新' : '写入'} Redis ${req.type.toUpperCase()} Key: ${req.key}`,
        sql: res.command,
        rollbackHint: `SELECT ${req.db}\nDEL ${req.key}`,
        status: 'success',
        affectedRows: 1,
        durationMs: res.durationMs,
      });
      return ok(res);
    } catch (err) {
      if (profile) {
        historyStore.append({
          connectionId: profile.id,
          connectionName: profile.name,
          env: profile.env,
          database: `DB ${req.db}`,
          table: req.key,
          category: 'REDIS_SET',
          summary: `写入 Redis Key ${req.key} 失败`,
          sql: `SELECT ${req.db} -- ${req.type} ${req.key}`,
          status: 'error',
          durationMs: Date.now() - started,
          errorMessage: err instanceof Error ? err.message : String(err),
        });
      }
      return fail(err);
    }
  });

  ipcMain.handle(
    'redis:updateTtl',
    async (_e, payload: { connectionId: string; db: number; key: string; ttl: number }) => {
      const started = Date.now();
      const profile = connectionStore.getById(payload.connectionId);
      try {
        if (!profile) throw new Error('找不到对应的连接配置');
        const adapter = adapterRegistry.get(profile.type);
        if (!adapter.updateRedisTtl) throw new Error(`${profile.type} 不支持修改 TTL`);
        const res = await adapter.updateRedisTtl(profile, payload.db, payload.key, payload.ttl);
        historyStore.append({
          connectionId: profile.id,
          connectionName: profile.name,
          env: profile.env,
          database: `DB ${payload.db}`,
          table: payload.key,
          category: 'REDIS_TTL',
          summary:
            payload.ttl < 0
              ? `设置 Key ${payload.key} 为永不过期`
              : `设置 Key ${payload.key} 过期时间 ${payload.ttl}s`,
          sql: res.command,
          status: 'success',
          affectedRows: 1,
          durationMs: res.durationMs,
        });
        return ok(res);
      } catch (err) {
        if (profile) {
          historyStore.append({
            connectionId: profile.id,
            connectionName: profile.name,
            env: profile.env,
            database: `DB ${payload.db}`,
            table: payload.key,
            category: 'REDIS_TTL',
            summary: `修改 Key ${payload.key} TTL 失败`,
            sql: `EXPIRE ${payload.key} ${payload.ttl}`,
            status: 'error',
            durationMs: Date.now() - started,
            errorMessage: err instanceof Error ? err.message : String(err),
          });
        }
        return fail(err);
      }
    }
  );

  ipcMain.handle(
    'redis:renameKey',
    async (_e, payload: { connectionId: string; db: number; oldKey: string; newKey: string }) => {
      const profile = connectionStore.getById(payload.connectionId);
      try {
        if (!profile) throw new Error('找不到对应的连接配置');
        const adapter = adapterRegistry.get(profile.type);
        if (!adapter.renameRedisKey) throw new Error(`${profile.type} 不支持重命名 Key`);
        const res = await adapter.renameRedisKey(
          profile,
          payload.db,
          payload.oldKey,
          payload.newKey
        );
        historyStore.append({
          connectionId: profile.id,
          connectionName: profile.name,
          env: profile.env,
          database: `DB ${payload.db}`,
          table: payload.newKey,
          category: 'REDIS_RENAME',
          summary: `重命名 Key: ${payload.oldKey} → ${payload.newKey}`,
          sql: res.command,
          rollbackHint: `SELECT ${payload.db}\nRENAME ${payload.newKey} ${payload.oldKey}`,
          status: 'success',
          affectedRows: 1,
          durationMs: res.durationMs,
        });
        return ok(res);
      } catch (err) {
        return fail(err);
      }
    }
  );

  ipcMain.handle(
    'redis:deleteKeys',
    async (_e, payload: { connectionId: string; db: number; keys: string[] }) => {
      const profile = connectionStore.getById(payload.connectionId);
      try {
        if (!profile) throw new Error('找不到对应的连接配置');
        const adapter = adapterRegistry.get(profile.type);
        if (!adapter.deleteRedisKeys) throw new Error(`${profile.type} 不支持删除 Key`);
        const res = await adapter.deleteRedisKeys(profile, payload.db, payload.keys);
        historyStore.append({
          connectionId: profile.id,
          connectionName: profile.name,
          env: profile.env,
          database: `DB ${payload.db}`,
          table: payload.keys.length === 1 ? payload.keys[0] : `${payload.keys.length} 个 Key`,
          category: 'REDIS_DELETE',
          summary: `删除 ${res.deleted} 个 Redis Key`,
          sql: res.command,
          status: 'success',
          affectedRows: res.deleted,
          durationMs: res.durationMs,
        });
        return ok(res);
      } catch (err) {
        return fail(err);
      }
    }
  );

  ipcMain.handle('redis:flushDb', async (_e, payload: { connectionId: string; db: number }) => {
    const profile = connectionStore.getById(payload.connectionId);
    try {
      if (!profile) throw new Error('找不到对应的连接配置');
      const adapter = adapterRegistry.get(profile.type);
      if (!adapter.flushRedisDb) throw new Error(`${profile.type} 不支持清空 DB`);
      const res = await adapter.flushRedisDb(profile, payload.db);
      historyStore.append({
        connectionId: profile.id,
        connectionName: profile.name,
        env: profile.env,
        database: `DB ${payload.db}`,
        category: 'REDIS_FLUSHDB',
        summary: `清空 Redis DB ${payload.db}`,
        sql: `SELECT ${payload.db}\nFLUSHDB`,
        status: 'success',
        durationMs: res.durationMs,
      });
      return ok(res);
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle('redis:batchMockKeys', async (_e, req: RedisBatchMockRequest) => {
    const started = Date.now();
    const profile = connectionStore.getById(req.connectionId);
    try {
      if (!profile) throw new Error('找不到对应的连接配置');
      const adapter = adapterRegistry.get(profile.type);
      if (!adapter.batchMockRedisKeys) throw new Error(`${profile.type} 不支持批量造测试 Key`);
      const res = await adapter.batchMockRedisKeys(profile, req);
      historyStore.append({
        connectionId: profile.id,
        connectionName: profile.name,
        env: profile.env,
        database: `DB ${req.db}`,
        table: `${req.keyPrefix}*`,
        category: 'REDIS_BATCH_MOCK',
        summary: `批量造 Redis ${req.type.toUpperCase()} Key ${res.createdKeys} 个`,
        sql: `${res.sampleCommand}\n# 共通过 Pipeline 写入 ${res.createdKeys} 个测试 Key`,
        rollbackHint: `# 可在 Key 浏览页按前缀 "${req.keyPrefix}*" 筛选并批量删除`,
        status: 'success',
        affectedRows: res.createdKeys,
        durationMs: res.durationMs,
      });
      return ok(res);
    } catch (err) {
      if (profile) {
        historyStore.append({
          connectionId: profile.id,
          connectionName: profile.name,
          env: profile.env,
          database: `DB ${req.db}`,
          table: `${req.keyPrefix}*`,
          category: 'REDIS_BATCH_MOCK',
          summary: `批量造 Redis 测试 Key 失败`,
          sql: `# Prefix: ${req.keyPrefix}, Count: ${req.count}`,
          status: 'error',
          durationMs: Date.now() - started,
          errorMessage: err instanceof Error ? err.message : String(err),
        });
      }
      return fail(err);
    }
  });

  ipcMain.handle(
    'redis:executeCommand',
    async (_e, payload: { connectionId: string; db: number; commandLine: string }) => {
      const started = Date.now();
      const profile = connectionStore.getById(payload.connectionId);
      try {
        if (!profile) throw new Error('找不到对应的连接配置');
        const adapter = adapterRegistry.get(profile.type);
        if (!adapter.executeRedisCommand) throw new Error(`${profile.type} 不支持执行命令`);
        const res = await adapter.executeRedisCommand(profile, payload.db, payload.commandLine);
        historyStore.append({
          connectionId: profile.id,
          connectionName: profile.name,
          env: profile.env,
          database: `DB ${payload.db}`,
          category: 'REDIS_CMD',
          summary: `Redis 命令执行 (${payload.commandLine.slice(0, 48)})`,
          sql: `SELECT ${payload.db}\n${payload.commandLine}`,
          status: 'success',
          durationMs: res.durationMs,
        });
        return ok(res);
      } catch (err) {
        if (profile) {
          historyStore.append({
            connectionId: profile.id,
            connectionName: profile.name,
            env: profile.env,
            database: `DB ${payload.db}`,
            category: 'REDIS_CMD',
            summary: `Redis 命令执行失败`,
            sql: `SELECT ${payload.db}\n${payload.commandLine}`,
            status: 'error',
            durationMs: Date.now() - started,
            errorMessage: err instanceof Error ? err.message : String(err),
          });
        }
        return fail(err);
      }
    }
  );

  ipcMain.handle('history:list', async (_e, limit?: number) => {
    try {
      return ok(historyStore.list(limit));
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle('history:clear', async () => {
    try {
      historyStore.clear();
      return ok({ cleared: true });
    } catch (err) {
      return fail(err);
    }
  });
}
