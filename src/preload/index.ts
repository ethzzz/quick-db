import { contextBridge, ipcRenderer } from 'electron';
import type { QuickDbApi, UpdaterStatus } from '@shared/types';

const api: QuickDbApi = {
  adapters: {
    list: () => ipcRenderer.invoke('adapters:list'),
  },
  connections: {
    list: () => ipcRenderer.invoke('connections:list'),
    save: (input) => ipcRenderer.invoke('connections:save', input),
    delete: (id) => ipcRenderer.invoke('connections:delete', id),
    clone: (id) => ipcRenderer.invoke('connections:clone', id),
    test: (input) => ipcRenderer.invoke('connections:test', input),
    exportJson: (includePasswords) =>
      ipcRenderer.invoke('connections:exportJson', includePasswords),
    importJson: () => ipcRenderer.invoke('connections:importJson'),
  },
  settings: {
    get: () => ipcRenderer.invoke('settings:get'),
    save: (patch) => ipcRenderer.invoke('settings:save', patch),
  },
  system: {
    getAppInfo: () => ipcRenderer.invoke('system:getAppInfo'),
    openDataDir: () => ipcRenderer.invoke('system:openDataDir'),
    pickPrivateKeyFile: () => ipcRenderer.invoke('system:pickPrivateKeyFile'),
    pickSqliteFile: (mode) => ipcRenderer.invoke('system:pickSqliteFile', mode),
    saveTextFile: (req) => ipcRenderer.invoke('system:saveTextFile', req),
    pickSqlFile: () => ipcRenderer.invoke('system:pickSqlFile'),
  },
  updater: {
    check: () => ipcRenderer.invoke('updater:check'),
    download: () => ipcRenderer.invoke('updater:download'),
    install: () => ipcRenderer.invoke('updater:install'),
    onStatus: (cb) => {
      const handler = (_e: Electron.IpcRendererEvent, status: UpdaterStatus) => cb(status);
      ipcRenderer.on('updater:status', handler);
      return () => {
        ipcRenderer.removeListener('updater:status', handler);
      };
    },
  },
  mysql: {
    listDatabases: (connectionId) => ipcRenderer.invoke('mysql:listDatabases', connectionId),
    createDatabase: (payload) => ipcRenderer.invoke('mysql:createDatabase', payload),
    listTables: (connectionId, database) =>
      ipcRenderer.invoke('mysql:listTables', connectionId, database),
    getTableSchema: (connectionId, database, table) =>
      ipcRenderer.invoke('mysql:getTableSchema', connectionId, database, table),
    getDatabaseSchemas: (connectionId, database, tables) =>
      ipcRenderer.invoke('mysql:getDatabaseSchemas', connectionId, database, tables),
    exportSqlDump: (req) => ipcRenderer.invoke('mysql:exportSqlDump', req),
    queryRows: (req) => ipcRenderer.invoke('mysql:queryRows', req),
    executeSql: (req) => ipcRenderer.invoke('mysql:executeSql', req),
    batchMockInsert: (req) => ipcRenderer.invoke('mysql:batchMockInsert', req),
    batchImportRows: (req) => ipcRenderer.invoke('mysql:batchImportRows', req),
  },
  redis: {
    listDbs: (connectionId) => ipcRenderer.invoke('redis:listDbs', connectionId),
    getServerStats: (connectionId) => ipcRenderer.invoke('redis:getServerStats', connectionId),
    scanKeys: (req) => ipcRenderer.invoke('redis:scanKeys', req),
    getKeyDetail: (connectionId, db, key) =>
      ipcRenderer.invoke('redis:getKeyDetail', connectionId, db, key),
    setKey: (req) => ipcRenderer.invoke('redis:setKey', req),
    updateTtl: (payload) => ipcRenderer.invoke('redis:updateTtl', payload),
    renameKey: (payload) => ipcRenderer.invoke('redis:renameKey', payload),
    deleteKeys: (payload) => ipcRenderer.invoke('redis:deleteKeys', payload),
    deleteByPrefix: (payload) => ipcRenderer.invoke('redis:deleteByPrefix', payload),
    expireByPrefix: (payload) => ipcRenderer.invoke('redis:expireByPrefix', payload),
    flushDb: (payload) => ipcRenderer.invoke('redis:flushDb', payload),
    batchMockKeys: (req) => ipcRenderer.invoke('redis:batchMockKeys', req),
    executeCommand: (payload) => ipcRenderer.invoke('redis:executeCommand', payload),
  },
  snippets: {
    list: () => ipcRenderer.invoke('snippets:list'),
    save: (input) => ipcRenderer.invoke('snippets:save', input),
    delete: (id) => ipcRenderer.invoke('snippets:delete', id),
  },
  history: {
    list: (limit) => ipcRenderer.invoke('history:list', limit),
    clear: () => ipcRenderer.invoke('history:clear'),
  },
};

contextBridge.exposeInMainWorld('quickDb', api);
