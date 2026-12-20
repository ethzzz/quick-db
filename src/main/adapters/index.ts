import { AdapterRegistry } from './types';
import { MySqlAdapter } from './mysqlAdapter';
import { PostgresAdapter } from './postgresAdapter';
import { SqliteAdapter } from './sqliteAdapter';
import { RedisAdapter } from './redisAdapter';

export const adapterRegistry = new AdapterRegistry();
adapterRegistry.register(new MySqlAdapter());
adapterRegistry.register(new PostgresAdapter());
adapterRegistry.register(new SqliteAdapter());
adapterRegistry.register(new RedisAdapter());

export type { DataSourceAdapter } from './types';
