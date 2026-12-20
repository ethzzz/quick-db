import { create } from 'zustand';
import type {
  AdapterCapability,
  AppInfo,
  AppSettings,
  ConnectionProfile,
  DatabaseInfo,
  OperationLog,
  RedisDbInfo,
  RedisKeyDetail,
  RedisKeySummary,
  RedisKeyType,
  SnippetInput,
  SnippetItem,
  TableSchema,
  TableSummary,
} from '@shared/types';
import { isRelationalType } from '@shared/sqlBuilder';
import { getApi, unwrap } from '@renderer/api/client';

export type WorkspaceTab =
  | 'data'
  | 'designer'
  | 'mock'
  | 'diff'
  | 'er'
  | 'sql'
  | 'history'
  | 'redis-keys'
  | 'redis-mock'
  | 'redis-dashboard'
  | 'redis-console';

export interface PinnedMySqlTab {
  database: string;
  table: string;
}

export interface PinnedRedisTab {
  db: number;
  key: string;
}

export type DesignerMode = 'create' | 'alter';

interface AppState {
  adapters: AdapterCapability[];
  connections: ConnectionProfile[];
  activeConnectionId: string | null;

  // MySQL state
  databases: DatabaseInfo[];
  activeDatabase: string | null;
  tables: TableSummary[];
  activeTable: string | null;
  activeTableSchema: TableSchema | null;

  // Redis state
  redisDbs: RedisDbInfo[];
  activeRedisDb: number;
  redisKeys: RedisKeySummary[];
  redisTotalDbSize: number;
  redisPattern: string;
  redisTypeFilter: RedisKeyType | 'all';
  activeRedisKey: string | null;
  activeRedisKeyDetail: RedisKeyDetail | null;
  redisNewKeyTrigger: number;

  historyLogs: OperationLog[];
  snippets: SnippetItem[];
  openMySqlTabs: PinnedMySqlTab[];
  openRedisTabs: PinnedRedisTab[];
  settings: AppSettings;
  appInfo: AppInfo | null;
  pendingConsoleSql: string | null;
  pendingRedisCommand: string | null;

  activeTab: WorkspaceTab;
  designerMode: DesignerMode;

  loadingConnections: boolean;
  loadingDatabases: boolean;
  loadingTables: boolean;
  loadingSchema: boolean;
  loadingRedisDbs: boolean;
  loadingRedisKeys: boolean;
  loadingRedisKeyDetail: boolean;
  dataRefreshTick: number;

  init: () => Promise<void>;
  refreshConnections: () => Promise<void>;
  selectConnection: (connectionId: string | null) => Promise<void>;

  // MySQL actions
  refreshDatabases: (connectionId?: string) => Promise<void>;
  selectDatabase: (database: string | null) => Promise<void>;
  refreshTables: (database?: string) => Promise<void>;
  selectTable: (table: string | null, preferredTab?: WorkspaceTab) => Promise<void>;
  refreshActiveSchema: () => Promise<void>;
  openCreateTableDesigner: () => void;
  openAlterTableDesigner: (table: string) => Promise<void>;

  // Redis actions
  refreshRedisDbs: (connectionId?: string) => Promise<void>;
  selectRedisDb: (db: number) => Promise<void>;
  setRedisPattern: (pattern: string) => void;
  setRedisTypeFilter: (typeFilter: RedisKeyType | 'all') => void;
  refreshRedisKeys: (opts?: { db?: number; pattern?: string; typeFilter?: RedisKeyType | 'all' }) => Promise<void>;
  selectRedisKey: (key: string | null) => Promise<void>;
  refreshActiveRedisKeyDetail: () => Promise<void>;
  triggerCreateRedisKey: () => void;

  setActiveTab: (tab: WorkspaceTab) => void;
  refreshHistory: () => Promise<void>;
  bumpDataRefresh: () => void;
  updateSettings: (patch: Partial<AppSettings>) => Promise<void>;
  replayInSqlConsole: (sql: string) => void;
  consumePendingConsoleSql: () => void;
  replayInRedisConsole: (cmd: string) => void;
  consumePendingRedisCommand: () => void;
  closeMySqlTab: (database: string, table: string) => Promise<void>;
  closeRedisTab: (db: number, key: string) => Promise<void>;
  clearPinnedTabs: () => void;
  refreshSnippets: () => Promise<void>;
  saveSnippet: (input: SnippetInput) => Promise<SnippetItem>;
  deleteSnippet: (id: string) => Promise<void>;
}

export const useAppStore = create<AppState>((set, get) => ({
  adapters: [],
  connections: [],
  activeConnectionId: null,

  databases: [],
  activeDatabase: null,
  tables: [],
  activeTable: null,
  activeTableSchema: null,

  redisDbs: [],
  activeRedisDb: 0,
  redisKeys: [],
  redisTotalDbSize: 0,
  redisPattern: '*',
  redisTypeFilter: 'all',
  activeRedisKey: null,
  activeRedisKeyDetail: null,
  redisNewKeyTrigger: 0,

  historyLogs: [],
  snippets: [],
  openMySqlTabs: [],
  openRedisTabs: [],
  settings: {
    themeMode: 'system',
    defaultPageSize: 20,
    redisKeySeparator: ':',
    redisTreeView: true,
  },
  appInfo: null,
  pendingConsoleSql: null,
  pendingRedisCommand: null,

  activeTab: 'data',
  designerMode: 'alter',

  loadingConnections: false,
  loadingDatabases: false,
  loadingTables: false,
  loadingSchema: false,
  loadingRedisDbs: false,
  loadingRedisKeys: false,
  loadingRedisKeyDetail: false,
  dataRefreshTick: 0,

  init: async () => {
    set({ loadingConnections: true });
    try {
      const api = getApi();
      const [adapters, connections, historyLogs, settings, appInfo, snippets] = await Promise.all([
        unwrap(api.adapters.list()),
        unwrap(api.connections.list()),
        unwrap(api.history.list(200)),
        unwrap(api.settings.get()),
        unwrap(api.system.getAppInfo()),
        unwrap(api.snippets.list()),
      ]);
      set({ adapters, connections, historyLogs, settings, appInfo, snippets });
    } finally {
      set({ loadingConnections: false });
    }
  },

  refreshConnections: async () => {
    set({ loadingConnections: true });
    try {
      const connections = await unwrap(getApi().connections.list());
      const { activeConnectionId } = get();
      const stillExists = connections.some((c) => c.id === activeConnectionId);
      set({
        connections,
        ...(stillExists
          ? {}
          : {
              activeConnectionId: null,
              databases: [],
              activeDatabase: null,
              tables: [],
              activeTable: null,
              activeTableSchema: null,
              redisDbs: [],
              redisKeys: [],
              activeRedisKey: null,
              activeRedisKeyDetail: null,
            }),
      });
    } finally {
      set({ loadingConnections: false });
    }
  },

  selectConnection: async (connectionId) => {
    if (!connectionId) {
      set({
        activeConnectionId: null,
        databases: [],
        activeDatabase: null,
        tables: [],
        activeTable: null,
        activeTableSchema: null,
        redisDbs: [],
        redisKeys: [],
        activeRedisKey: null,
        activeRedisKeyDetail: null,
      });
      return;
    }

    const conn = get().connections.find((c) => c.id === connectionId);
    set({
      activeConnectionId: connectionId,
      databases: [],
      activeDatabase: null,
      tables: [],
      activeTable: null,
      activeTableSchema: null,
      redisDbs: [],
      redisKeys: [],
      redisTotalDbSize: 0,
      redisPattern: '*',
      redisTypeFilter: 'all',
      activeRedisKey: null,
      activeRedisKeyDetail: null,
      openMySqlTabs: [],
      openRedisTabs: [],
    });

    if (!conn) return;

    if (isRelationalType(conn.type)) {
      set({ activeTab: 'data' });
      await get().refreshDatabases(connectionId);
      const preferredDb =
        conn.type === 'sqlite'
          ? 'main'
          : conn.database || (conn.type === 'postgres' ? 'postgres' : undefined);
      if (preferredDb) {
        const hasDefault = get().databases.some((d) => d.name === preferredDb);
        if (hasDefault) {
          await get().selectDatabase(preferredDb);
        } else if (
          (conn.type === 'postgres' || conn.type === 'sqlite') &&
          get().databases.length > 0
        ) {
          await get().selectDatabase(get().databases[0].name);
        }
      }
      return;
    }

    if (conn.type === 'redis') {
      const defaultDb = conn.redisDb ?? 0;
      set({ activeTab: 'redis-keys', activeRedisDb: defaultDb });
      await get().refreshRedisDbs(connectionId);
      await get().refreshRedisKeys({ db: defaultDb, pattern: '*', typeFilter: 'all' });
    }
  },

  refreshDatabases: async (connectionId) => {
    const targetId = connectionId ?? get().activeConnectionId;
    if (!targetId) return;
    set({ loadingDatabases: true });
    try {
      const databases = await unwrap(getApi().mysql.listDatabases(targetId));
      set({ databases });
    } finally {
      set({ loadingDatabases: false });
    }
  },

  selectDatabase: async (database) => {
    if (!database) {
      set({
        activeDatabase: null,
        tables: [],
        activeTable: null,
        activeTableSchema: null,
      });
      return;
    }
    set({
      activeDatabase: database,
      tables: [],
      activeTable: null,
      activeTableSchema: null,
    });
    await get().refreshTables(database);
  },

  refreshTables: async (database) => {
    const connId = get().activeConnectionId;
    const db = database ?? get().activeDatabase;
    if (!connId || !db) return;
    set({ loadingTables: true });
    try {
      const tables = await unwrap(getApi().mysql.listTables(connId, db));
      set({ tables });
    } finally {
      set({ loadingTables: false });
    }
  },

  selectTable: async (table, preferredTab) => {
    const connId = get().activeConnectionId;
    const db = get().activeDatabase;
    if (!table || !connId || !db) {
      set({ activeTable: null, activeTableSchema: null });
      return;
    }

    const prevTabs = get().openMySqlTabs;
    const exists = prevTabs.some((t) => t.database === db && t.table === table);
    const nextTabs = exists
      ? prevTabs
      : [...prevTabs, { database: db, table }].slice(-12);

    set({
      activeTable: table,
      openMySqlTabs: nextTabs,
      designerMode: 'alter',
      ...(preferredTab ? { activeTab: preferredTab } : {}),
    });
    await get().refreshActiveSchema();
  },

  refreshActiveSchema: async () => {
    const { activeConnectionId, activeDatabase, activeTable } = get();
    if (!activeConnectionId || !activeDatabase || !activeTable) return;
    set({ loadingSchema: true });
    try {
      const schema = await unwrap(
        getApi().mysql.getTableSchema(activeConnectionId, activeDatabase, activeTable)
      );
      set({ activeTableSchema: schema });
    } finally {
      set({ loadingSchema: false });
    }
  },

  openCreateTableDesigner: () => {
    set({
      designerMode: 'create',
      activeTab: 'designer',
    });
  },

  openAlterTableDesigner: async (table) => {
    await get().selectTable(table, 'designer');
    set({ designerMode: 'alter', activeTab: 'designer' });
  },

  // --- Redis actions ---
  refreshRedisDbs: async (connectionId) => {
    const targetId = connectionId ?? get().activeConnectionId;
    if (!targetId) return;
    set({ loadingRedisDbs: true });
    try {
      const redisDbs = await unwrap(getApi().redis.listDbs(targetId));
      set({ redisDbs });
    } finally {
      set({ loadingRedisDbs: false });
    }
  },

  selectRedisDb: async (db) => {
    set({
      activeRedisDb: db,
      activeRedisKey: null,
      activeRedisKeyDetail: null,
    });
    await get().refreshRedisKeys({ db });
  },

  setRedisPattern: (pattern) => set({ redisPattern: pattern }),
  setRedisTypeFilter: (typeFilter) => set({ redisTypeFilter: typeFilter }),

  refreshRedisKeys: async (opts) => {
    const connId = get().activeConnectionId;
    if (!connId) return;
    const db = opts?.db ?? get().activeRedisDb;
    const pattern = opts?.pattern ?? get().redisPattern;
    const typeFilter = opts?.typeFilter ?? get().redisTypeFilter;

    set({ loadingRedisKeys: true });
    try {
      const res = await unwrap(
        getApi().redis.scanKeys({
          connectionId: connId,
          db,
          pattern: pattern.trim() || '*',
          typeFilter,
          limit: 300,
        })
      );
      set({
        redisKeys: res.keys,
        redisTotalDbSize: res.totalDbSize,
      });
    } finally {
      set({ loadingRedisKeys: false });
    }
  },

  selectRedisKey: async (key) => {
    const { activeConnectionId, activeRedisDb } = get();
    if (!key || !activeConnectionId) {
      set({ activeRedisKey: null, activeRedisKeyDetail: null });
      return;
    }
    const prevTabs = get().openRedisTabs;
    const exists = prevTabs.some((t) => t.db === activeRedisDb && t.key === key);
    const nextTabs = exists
      ? prevTabs
      : [...prevTabs, { db: activeRedisDb, key }].slice(-12);

    set({ activeRedisKey: key, openRedisTabs: nextTabs, activeTab: 'redis-keys' });
    await get().refreshActiveRedisKeyDetail();
    // Keep DB reference consistent
    if (get().activeRedisDb !== activeRedisDb) return;
  },

  refreshActiveRedisKeyDetail: async () => {
    const { activeConnectionId, activeRedisDb, activeRedisKey } = get();
    if (!activeConnectionId || !activeRedisKey) return;
    set({ loadingRedisKeyDetail: true });
    try {
      const detail = await unwrap(
        getApi().redis.getKeyDetail(activeConnectionId, activeRedisDb, activeRedisKey)
      );
      set({ activeRedisKeyDetail: detail });
    } catch {
      set({ activeRedisKeyDetail: null });
    } finally {
      set({ loadingRedisKeyDetail: false });
    }
  },

  triggerCreateRedisKey: () => {
    set((state) => ({
      activeTab: 'redis-keys',
      redisNewKeyTrigger: state.redisNewKeyTrigger + 1,
    }));
  },

  setActiveTab: (tab) => {
    set({ activeTab: tab });
  },

  refreshHistory: async () => {
    try {
      const historyLogs = await unwrap(getApi().history.list(200));
      set({ historyLogs });
    } catch {
      // ignore transient errors
    }
  },

  bumpDataRefresh: () => {
    set((state) => ({ dataRefreshTick: state.dataRefreshTick + 1 }));
  },

  updateSettings: async (patch) => {
    const optimistic = { ...get().settings, ...patch };
    set({ settings: optimistic });
    try {
      const saved = await unwrap(getApi().settings.save(patch));
      set({ settings: saved });
    } catch {
      // keep optimistic state if storage unavailable
    }
  },

  replayInSqlConsole: (sql) => {
    set({ pendingConsoleSql: sql, activeTab: 'sql' });
  },

  consumePendingConsoleSql: () => {
    set({ pendingConsoleSql: null });
  },

  replayInRedisConsole: (cmd) => {
    set({ pendingRedisCommand: cmd, activeTab: 'redis-console' });
  },

  consumePendingRedisCommand: () => {
    set({ pendingRedisCommand: null });
  },

  closeMySqlTab: async (database, table) => {
    const next = get().openMySqlTabs.filter(
      (t) => !(t.database === database && t.table === table)
    );
    set({ openMySqlTabs: next });
    if (get().activeDatabase === database && get().activeTable === table) {
      const fallback = next[next.length - 1];
      if (fallback) {
        if (get().activeDatabase !== fallback.database) {
          await get().selectDatabase(fallback.database);
        }
        await get().selectTable(fallback.table);
      } else {
        set({ activeTable: null, activeTableSchema: null });
      }
    }
  },

  closeRedisTab: async (db, key) => {
    const next = get().openRedisTabs.filter((t) => !(t.db === db && t.key === key));
    set({ openRedisTabs: next });
    if (get().activeRedisDb === db && get().activeRedisKey === key) {
      const fallback = next[next.length - 1];
      if (fallback) {
        if (get().activeRedisDb !== fallback.db) {
          await get().selectRedisDb(fallback.db);
        }
        await get().selectRedisKey(fallback.key);
      } else {
        set({ activeRedisKey: null, activeRedisKeyDetail: null });
      }
    }
  },

  clearPinnedTabs: () => {
    set({ openMySqlTabs: [], openRedisTabs: [] });
  },

  refreshSnippets: async () => {
    const snippets = await unwrap(getApi().snippets.list());
    set({ snippets });
  },

  saveSnippet: async (input) => {
    const saved = await unwrap(getApi().snippets.save(input));
    await get().refreshSnippets();
    return saved;
  },

  deleteSnippet: async (id) => {
    await unwrap(getApi().snippets.delete(id));
    await get().refreshSnippets();
  },
}));
