export type DataSourceType = 'mysql' | 'redis' | 'postgres' | 'sqlite';

export type SqlDialect = 'mysql' | 'postgres' | 'sqlite';

export type EnvironmentTag = 'local' | 'dev' | 'test' | 'staging' | 'prod';

export type SshAuthType = 'password' | 'privateKey';

export interface SshConfig {
  enabled: boolean;
  host: string;
  port: number;
  username: string;
  authType: SshAuthType;
  password?: string;
  privateKeyPath?: string;
  privateKey?: string;
  passphrase?: string;
}

export interface ConnectionProfile {
  id: string;
  name: string;
  type: DataSourceType;
  env: EnvironmentTag;
  host: string;
  port: number;
  username: string;
  password: string;
  database?: string;
  /** Local database file path for SQLite connections */
  filePath?: string;
  charset?: string;
  ssl?: boolean;
  allowPublicKeyRetrieval?: boolean;
  connectTimeout?: number;
  redisDb?: number;
  ssh?: SshConfig;
  createdAt: string;
  updatedAt: string;
}

export interface ConnectionInput {
  id?: string;
  name: string;
  type: DataSourceType;
  env: EnvironmentTag;
  host: string;
  port: number;
  username: string;
  password: string;
  database?: string;
  /** Local database file path for SQLite connections */
  filePath?: string;
  charset?: string;
  ssl?: boolean;
  allowPublicKeyRetrieval?: boolean;
  connectTimeout?: number;
  redisDb?: number;
  ssh?: SshConfig;
}

export interface AdapterCapability {
  type: DataSourceType;
  label: string;
  defaultPort: number;
  implemented: boolean;
  description: string;
  features: string[];
}

export interface ConnectionTestResult {
  ok: boolean;
  latencyMs: number;
  serverVersion?: string;
  message: string;
}

export interface DatabaseInfo {
  name: string;
  charset?: string;
  collation?: string;
  tableCount?: number;
}

export interface TableSummary {
  name: string;
  engine: string;
  rows: number;
  dataLength: number;
  comment: string;
  createTime?: string;
  updateTime?: string;
}

export interface ColumnDef {
  /** Stable local UI key for tracking renames when altering a table */
  key: string;
  /** Original column name in DB (present when editing an existing table) */
  originalName?: string;
  name: string;
  type: string;
  length?: string;
  nullable: boolean;
  primaryKey: boolean;
  autoIncrement: boolean;
  unsigned: boolean;
  defaultValue?: string;
  defaultExpression?: boolean;
  onUpdateCurrentTimestamp?: boolean;
  comment?: string;
}

export type IndexType = 'INDEX' | 'UNIQUE' | 'FULLTEXT';

export interface IndexDef {
  key: string;
  originalName?: string;
  name: string;
  type: IndexType;
  columns: string[];
  comment?: string;
}

export interface ForeignKeyDef {
  constraintName: string;
  columnName: string;
  referencedTable: string;
  referencedColumn: string;
}

export interface TableSchema {
  database: string;
  name: string;
  engine: string;
  charset: string;
  collation?: string;
  comment: string;
  columns: ColumnDef[];
  indexes: IndexDef[];
  foreignKeys?: ForeignKeyDef[];
}

export type FilterOperator =
  | '='
  | '!='
  | '>'
  | '>='
  | '<'
  | '<='
  | 'LIKE'
  | 'NOT LIKE'
  | 'IN'
  | 'IS NULL'
  | 'IS NOT NULL';

export interface FilterCondition {
  id: string;
  column: string;
  operator: FilterOperator;
  value: string;
}

export interface QueryRowsRequest {
  connectionId: string;
  database: string;
  table: string;
  page: number;
  pageSize: number;
  orderBy?: string;
  orderDir?: 'ASC' | 'DESC';
  filters?: FilterCondition[];
}

export interface QueryRowsResult {
  columns: string[];
  rows: Record<string, unknown>[];
  total: number;
  sql: string;
  durationMs: number;
}

export type MockRuleType =
  | 'skip'
  | 'cn_name'
  | 'en_name'
  | 'phone'
  | 'email'
  | 'uuid'
  | 'int_range'
  | 'decimal_range'
  | 'sequence'
  | 'enum_pick'
  | 'boolean_int'
  | 'date_range'
  | 'datetime_range'
  | 'now'
  | 'fixed'
  | 'text_sentence'
  | 'city'
  | 'company'
  | 'ip_address'
  | 'url'
  | 'json_object'
  | 'null_value';

export interface MockFieldRule {
  columnName: string;
  enabled: boolean;
  ruleType: MockRuleType;
  min?: number;
  max?: number;
  decimals?: number;
  step?: number;
  prefix?: string;
  suffix?: string;
  options?: string[];
  fixedValue?: string;
  startDate?: string;
  endDate?: string;
  nullRate?: number; // 0 to 100 percentage
}

export interface BatchMockInsertRequest {
  connectionId: string;
  database: string;
  table: string;
  rowCount: number;
  chunkSize?: number;
  rules: MockFieldRule[];
}

export interface BatchMockInsertResult {
  insertedRows: number;
  chunkCount: number;
  durationMs: number;
  sampleSql: string;
}

export type OperationCategory =
  | 'CREATE_DATABASE'
  | 'CREATE_TABLE'
  | 'ALTER_TABLE'
  | 'DROP_TABLE'
  | 'TRUNCATE_TABLE'
  | 'INSERT_ROW'
  | 'UPDATE_ROW'
  | 'DELETE_ROWS'
  | 'BATCH_MOCK_INSERT'
  | 'RAW_SQL'
  | 'REDIS_SET'
  | 'REDIS_DELETE'
  | 'REDIS_TTL'
  | 'REDIS_RENAME'
  | 'REDIS_FLUSHDB'
  | 'REDIS_BATCH_MOCK'
  | 'REDIS_PREFIX_OP'
  | 'REDIS_CMD'
  | 'BATCH_IMPORT'
  | 'CLONE_TABLE'
  | 'SCHEMA_SYNC'
  | 'SQL_BACKUP'
  | 'SQL_RESTORE'
  | 'BATCH_UPDATE';

export type RedisKeyType = 'string' | 'hash' | 'list' | 'set' | 'zset' | 'stream' | 'other';

export interface RedisDbInfo {
  db: number;
  keys: number;
  expires: number;
}

export interface RedisKeySummary {
  key: string;
  type: RedisKeyType;
  ttl: number; // -1 = persistent, -2 = missing, >=0 = seconds
  size: number; // bytes for string, field/element count for collections
}

export interface RedisZSetMember {
  member: string;
  score: number;
}

export interface RedisKeyDetail {
  key: string;
  type: RedisKeyType;
  ttl: number;
  encoding?: string;
  memoryBytes?: number;
  stringValue?: string;
  hashValue?: Record<string, string>;
  listValue?: string[];
  setValue?: string[];
  zsetValue?: RedisZSetMember[];
}

export interface RedisScanKeysRequest {
  connectionId: string;
  db: number;
  pattern?: string;
  typeFilter?: RedisKeyType | 'all';
  limit?: number;
}

export interface RedisScanKeysResult {
  keys: RedisKeySummary[];
  totalDbSize: number;
  scannedCount: number;
  durationMs: number;
}

export interface RedisSetKeyRequest {
  connectionId: string;
  db: number;
  key: string;
  type: 'string' | 'hash' | 'list' | 'set' | 'zset';
  ttl?: number; // <= 0 or undefined means persistent
  overwrite?: boolean;
  stringValue?: string;
  hashValue?: Record<string, string>;
  listValue?: string[];
  setValue?: string[];
  zsetValue?: RedisZSetMember[];
}

export type RedisMockValueTemplate =
  | 'json_user'
  | 'json_order'
  | 'plain_text'
  | 'random_int'
  | 'uuid'
  | 'custom_fixed';

export interface RedisBatchMockRequest {
  connectionId: string;
  db: number;
  keyPrefix: string;
  keyPattern: 'seq' | 'uuid';
  startSeq?: number;
  type: 'string' | 'hash' | 'list' | 'set' | 'zset';
  count: number;
  valueTemplate: RedisMockValueTemplate;
  customValue?: string;
  collectionSize?: number; // element count per list/set/zset
  scoreMin?: number;
  scoreMax?: number;
  hashFields?: { field: string; rule: 'cn_name' | 'phone' | 'email' | 'int' | 'status' | 'uuid' | 'now' | 'fixed'; fixedValue?: string }[];
  ttlMode: 'none' | 'fixed' | 'random';
  ttlFixed?: number;
  ttlMin?: number;
  ttlMax?: number;
}

export interface RedisBatchMockResult {
  createdKeys: number;
  durationMs: number;
  sampleCommand: string;
}

export interface RedisCommandResult {
  ok: boolean;
  command: string;
  output: string;
  durationMs: number;
}

export interface RedisServerStats {
  version: string;
  mode: string;
  os: string;
  uptimeSeconds: number;
  connectedClients: number;
  usedMemoryHuman: string;
  usedMemoryPeakHuman: string;
  totalCommandsProcessed: number;
  instantaneousOpsPerSec: number;
  keyspaceHits: number;
  keyspaceMisses: number;
  hitRatePercent: number;
  dbs: RedisDbInfo[];
}

export interface SqlDumpRequest {
  connectionId: string;
  database: string;
  tables: string[];
  includeDrop: boolean;
  includeDdl: boolean;
  includeData: boolean;
  maxRowsPerTable?: number;
}

export interface SqlDumpResult {
  canceled?: boolean;
  filePath?: string;
  tableCount?: number;
  rowCount?: number;
  durationMs?: number;
}

export interface SaveTextFileRequest {
  title: string;
  defaultName: string;
  content: string;
  filterName: string;
  extensions: string[];
}

export interface SaveTextFileResult {
  canceled?: boolean;
  filePath?: string;
}

export interface PickSqlFileResult {
  canceled?: boolean;
  filePath?: string;
  fileName?: string;
  sizeBytes?: number;
  content?: string;
}

export interface BatchImportRowsRequest {
  connectionId: string;
  database: string;
  table: string;
  rows: Record<string, unknown>[];
  chunkSize?: number;
}

export interface BatchImportRowsResult {
  insertedRows: number;
  chunkCount: number;
  durationMs: number;
}

export interface SnippetItem {
  id: string;
  title: string;
  engine: 'mysql' | 'postgres' | 'sqlite' | 'redis';
  content: string;
  description?: string;
  createdAt: string;
}

export interface SnippetInput {
  id?: string;
  title: string;
  engine: 'mysql' | 'postgres' | 'sqlite' | 'redis';
  content: string;
  description?: string;
}

export interface OperationLog {
  id: string;
  timestamp: string;
  connectionId: string;
  connectionName: string;
  env: EnvironmentTag;
  database?: string;
  table?: string;
  category: OperationCategory;
  summary: string;
  sql: string;
  rollbackHint?: string;
  status: 'success' | 'error';
  affectedRows?: number;
  durationMs: number;
  errorMessage?: string;
}

export interface ExecuteSqlRequest {
  connectionId: string;
  database?: string;
  table?: string;
  sql: string;
  category?: OperationCategory;
  summary?: string;
  rollbackHint?: string;
}

export interface ExecuteSqlResult {
  ok: boolean;
  durationMs: number;
  affectedRows?: number;
  insertId?: number | string;
  columns?: string[];
  rows?: Record<string, unknown>[];
  message?: string;
  logId?: string;
}

export type ThemeMode = 'light' | 'dark' | 'system';

export interface AppSettings {
  themeMode: ThemeMode;
  defaultPageSize: number;
  redisKeySeparator: string;
  redisTreeView: boolean;
}

export interface AppInfo {
  version: string;
  userDataPath: string;
  platform: string;
  isPackaged: boolean;
}

export type UpdaterStatusState =
  | 'idle'
  | 'checking'
  | 'available'
  | 'not-available'
  | 'downloading'
  | 'downloaded'
  | 'error';

export interface UpdaterStatus {
  state: UpdaterStatusState;
  version?: string;
  percent?: number;
  message?: string;
}

export interface IpcResponse<T> {
  success: boolean;
  data?: T;
  error?: string;
}

export interface QuickDbApi {
  adapters: {
    list: () => Promise<IpcResponse<AdapterCapability[]>>;
  };
  connections: {
    list: () => Promise<IpcResponse<ConnectionProfile[]>>;
    save: (input: ConnectionInput) => Promise<IpcResponse<ConnectionProfile>>;
    delete: (id: string) => Promise<IpcResponse<{ id: string }>>;
    clone: (id: string) => Promise<IpcResponse<ConnectionProfile>>;
    test: (input: ConnectionInput) => Promise<IpcResponse<ConnectionTestResult>>;
    exportJson: (includePasswords: boolean) => Promise<IpcResponse<{ canceled?: boolean; filePath?: string; count?: number }>>;
    importJson: () => Promise<IpcResponse<{ canceled?: boolean; imported?: number; skipped?: number }>>;
  };
  settings: {
    get: () => Promise<IpcResponse<AppSettings>>;
    save: (patch: Partial<AppSettings>) => Promise<IpcResponse<AppSettings>>;
  };
  system: {
    getAppInfo: () => Promise<IpcResponse<AppInfo>>;
    openDataDir: () => Promise<IpcResponse<{ opened: boolean }>>;
    pickPrivateKeyFile: () => Promise<IpcResponse<{ canceled?: boolean; filePath?: string }>>;
    pickSqliteFile: (
      mode: 'open' | 'create'
    ) => Promise<IpcResponse<{ canceled?: boolean; filePath?: string }>>;
    saveTextFile: (req: SaveTextFileRequest) => Promise<IpcResponse<SaveTextFileResult>>;
    pickSqlFile: () => Promise<IpcResponse<PickSqlFileResult>>;
  };
  updater: {
    check: () => Promise<IpcResponse<UpdaterStatus>>;
    download: () => Promise<IpcResponse<{ started: boolean }>>;
    install: () => Promise<IpcResponse<{ installing: boolean }>>;
    onStatus: (cb: (status: UpdaterStatus) => void) => () => void;
  };
  mysql: {
    listDatabases: (connectionId: string) => Promise<IpcResponse<DatabaseInfo[]>>;
    createDatabase: (payload: {
      connectionId: string;
      name: string;
      charset: string;
      collation: string;
    }) => Promise<IpcResponse<ExecuteSqlResult>>;
    listTables: (connectionId: string, database: string) => Promise<IpcResponse<TableSummary[]>>;
    getTableSchema: (
      connectionId: string,
      database: string,
      table: string
    ) => Promise<IpcResponse<TableSchema>>;
    getDatabaseSchemas: (
      connectionId: string,
      database: string,
      tables?: string[]
    ) => Promise<IpcResponse<TableSchema[]>>;
    exportSqlDump: (req: SqlDumpRequest) => Promise<IpcResponse<SqlDumpResult>>;
    queryRows: (req: QueryRowsRequest) => Promise<IpcResponse<QueryRowsResult>>;
    executeSql: (req: ExecuteSqlRequest) => Promise<IpcResponse<ExecuteSqlResult>>;
    batchMockInsert: (req: BatchMockInsertRequest) => Promise<IpcResponse<BatchMockInsertResult>>;
    batchImportRows: (req: BatchImportRowsRequest) => Promise<IpcResponse<BatchImportRowsResult>>;
  };
  redis: {
    listDbs: (connectionId: string) => Promise<IpcResponse<RedisDbInfo[]>>;
    getServerStats: (connectionId: string) => Promise<IpcResponse<RedisServerStats>>;
    scanKeys: (req: RedisScanKeysRequest) => Promise<IpcResponse<RedisScanKeysResult>>;
    getKeyDetail: (
      connectionId: string,
      db: number,
      key: string
    ) => Promise<IpcResponse<RedisKeyDetail>>;
    setKey: (req: RedisSetKeyRequest) => Promise<IpcResponse<{ ok: boolean; command: string; durationMs: number }>>;
    updateTtl: (payload: {
      connectionId: string;
      db: number;
      key: string;
      ttl: number; // -1 to persist, >0 to expire
    }) => Promise<IpcResponse<{ ok: boolean; command: string; durationMs: number }>>;
    renameKey: (payload: {
      connectionId: string;
      db: number;
      oldKey: string;
      newKey: string;
    }) => Promise<IpcResponse<{ ok: boolean; command: string; durationMs: number }>>;
    deleteKeys: (payload: {
      connectionId: string;
      db: number;
      keys: string[];
    }) => Promise<IpcResponse<{ deleted: number; command: string; durationMs: number }>>;
    deleteByPrefix: (payload: {
      connectionId: string;
      db: number;
      prefix: string;
    }) => Promise<IpcResponse<{ deleted: number; command: string; durationMs: number }>>;
    expireByPrefix: (payload: {
      connectionId: string;
      db: number;
      prefix: string;
      ttl: number;
    }) => Promise<IpcResponse<{ updated: number; command: string; durationMs: number }>>;
    flushDb: (payload: {
      connectionId: string;
      db: number;
    }) => Promise<IpcResponse<{ ok: boolean; durationMs: number }>>;
    batchMockKeys: (req: RedisBatchMockRequest) => Promise<IpcResponse<RedisBatchMockResult>>;
    executeCommand: (payload: {
      connectionId: string;
      db: number;
      commandLine: string;
    }) => Promise<IpcResponse<RedisCommandResult>>;
  };
  snippets: {
    list: () => Promise<IpcResponse<SnippetItem[]>>;
    save: (input: SnippetInput) => Promise<IpcResponse<SnippetItem>>;
    delete: (id: string) => Promise<IpcResponse<{ id: string }>>;
  };
  history: {
    list: (limit?: number) => Promise<IpcResponse<OperationLog[]>>;
    clear: () => Promise<IpcResponse<{ cleared: boolean }>>;
  };
}

declare global {
  interface Window {
    quickDb: QuickDbApi;
  }
}
