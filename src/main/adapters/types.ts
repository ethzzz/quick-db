import type {
  AdapterCapability,
  BatchImportRowsRequest,
  BatchImportRowsResult,
  BatchMockInsertRequest,
  BatchMockInsertResult,
  ConnectionInput,
  ConnectionProfile,
  ConnectionTestResult,
  DatabaseInfo,
  DataSourceType,
  ExecuteSqlResult,
  QueryRowsRequest,
  QueryRowsResult,
  RedisBatchMockRequest,
  RedisBatchMockResult,
  RedisCommandResult,
  RedisDbInfo,
  RedisKeyDetail,
  RedisScanKeysRequest,
  RedisScanKeysResult,
  RedisServerStats,
  RedisSetKeyRequest,
  TableSchema,
  TableSummary,
} from '@shared/types';

export interface DataSourceAdapter {
  readonly capability: AdapterCapability;

  testConnection(input: ConnectionInput): Promise<ConnectionTestResult>;
  disconnect(connectionId: string): Promise<void>;
  disconnectAll(): Promise<void>;

  // Relational operations (implemented by MySQL, PostgreSQL, etc.)
  listDatabases?(profile: ConnectionProfile): Promise<DatabaseInfo[]>;
  createDatabase?(
    profile: ConnectionProfile,
    name: string,
    charset: string,
    collation: string
  ): Promise<ExecuteSqlResult>;
  listTables?(profile: ConnectionProfile, database: string): Promise<TableSummary[]>;
  getTableSchema?(
    profile: ConnectionProfile,
    database: string,
    table: string
  ): Promise<TableSchema>;
  queryRows?(profile: ConnectionProfile, req: QueryRowsRequest): Promise<QueryRowsResult>;
  executeSql?(
    profile: ConnectionProfile,
    sql: string,
    database?: string
  ): Promise<ExecuteSqlResult>;
  batchMockInsert?(
    profile: ConnectionProfile,
    req: BatchMockInsertRequest
  ): Promise<BatchMockInsertResult>;
  batchImportRows?(
    profile: ConnectionProfile,
    req: BatchImportRowsRequest
  ): Promise<BatchImportRowsResult>;

  // Key-Value operations (implemented by Redis)
  listRedisDbs?(profile: ConnectionProfile): Promise<RedisDbInfo[]>;
  getRedisServerStats?(profile: ConnectionProfile): Promise<RedisServerStats>;
  scanRedisKeys?(
    profile: ConnectionProfile,
    req: RedisScanKeysRequest
  ): Promise<RedisScanKeysResult>;
  getRedisKeyDetail?(
    profile: ConnectionProfile,
    db: number,
    key: string
  ): Promise<RedisKeyDetail>;
  setRedisKey?(
    profile: ConnectionProfile,
    req: RedisSetKeyRequest
  ): Promise<{ ok: boolean; command: string; durationMs: number }>;
  updateRedisTtl?(
    profile: ConnectionProfile,
    db: number,
    key: string,
    ttl: number
  ): Promise<{ ok: boolean; command: string; durationMs: number }>;
  renameRedisKey?(
    profile: ConnectionProfile,
    db: number,
    oldKey: string,
    newKey: string
  ): Promise<{ ok: boolean; command: string; durationMs: number }>;
  deleteRedisKeys?(
    profile: ConnectionProfile,
    db: number,
    keys: string[]
  ): Promise<{ deleted: number; command: string; durationMs: number }>;
  deleteRedisByPrefix?(
    profile: ConnectionProfile,
    db: number,
    prefix: string
  ): Promise<{ deleted: number; command: string; durationMs: number }>;
  expireRedisByPrefix?(
    profile: ConnectionProfile,
    db: number,
    prefix: string,
    ttl: number
  ): Promise<{ updated: number; command: string; durationMs: number }>;
  flushRedisDb?(
    profile: ConnectionProfile,
    db: number
  ): Promise<{ ok: boolean; durationMs: number }>;
  batchMockRedisKeys?(
    profile: ConnectionProfile,
    req: RedisBatchMockRequest
  ): Promise<RedisBatchMockResult>;
  executeRedisCommand?(
    profile: ConnectionProfile,
    db: number,
    commandLine: string
  ): Promise<RedisCommandResult>;
}

export class AdapterRegistry {
  private readonly adapters = new Map<DataSourceType, DataSourceAdapter>();

  register(adapter: DataSourceAdapter): void {
    this.adapters.set(adapter.capability.type, adapter);
  }

  get(type: DataSourceType): DataSourceAdapter {
    const adapter = this.adapters.get(type);
    if (!adapter) {
      throw new Error(`未注册的数据源适配器: ${type}`);
    }
    return adapter;
  }

  listCapabilities(): AdapterCapability[] {
    return Array.from(this.adapters.values()).map((a) => a.capability);
  }

  async disconnectAll(): Promise<void> {
    await Promise.all(Array.from(this.adapters.values()).map((a) => a.disconnectAll()));
  }
}
