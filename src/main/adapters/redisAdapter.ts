import Redis from 'ioredis';
import type {
  AdapterCapability,
  ConnectionInput,
  ConnectionProfile,
  ConnectionTestResult,
  RedisBatchMockRequest,
  RedisBatchMockResult,
  RedisCommandResult,
  RedisDbInfo,
  RedisKeyDetail,
  RedisKeySummary,
  RedisKeyType,
  RedisScanKeysRequest,
  RedisScanKeysResult,
  RedisServerStats,
  RedisSetKeyRequest,
  RedisZSetMember,
} from '@shared/types';
import {
  buildRedisSetCommandPreview,
  generateRedisMockEntries,
  parseRedisCommandLine,
} from '@shared/redisHelpers';
import { sshTunnelManager } from '@main/ssh/tunnelManager';
import type { DataSourceAdapter } from './types';

interface ClientEntry {
  client: Redis;
  fingerprint: string;
}

function buildFingerprint(profile: ConnectionProfile): string {
  return JSON.stringify([
    profile.host,
    profile.port,
    profile.username ?? '',
    profile.password ?? '',
    profile.redisDb ?? 0,
    Boolean(profile.ssl),
    profile.ssh ?? null,
  ]);
}

function normalizeRedisType(raw: string): RedisKeyType {
  const lower = raw.toLowerCase();
  if (
    lower === 'string' ||
    lower === 'hash' ||
    lower === 'list' ||
    lower === 'set' ||
    lower === 'zset' ||
    lower === 'stream'
  ) {
    return lower;
  }
  return 'other';
}

function formatRedisOutput(value: unknown, indent = 0): string {
  if (value === null || value === undefined) return '(nil)';
  if (Buffer.isBuffer(value)) return value.toString('utf8');
  if (typeof value === 'string') return value;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  if (Array.isArray(value)) {
    if (value.length === 0) return '(empty array)';
    const pad = '  '.repeat(indent);
    return value
      .map((item, idx) => `${pad}${idx + 1}) ${formatRedisOutput(item, indent + 1)}`)
      .join('\n');
  }
  return JSON.stringify(value, null, 2);
}

function parseKeyspaceInfo(infoText: string): Map<number, { keys: number; expires: number }> {
  const map = new Map<number, { keys: number; expires: number }>();
  for (const line of infoText.split(/\r?\n/)) {
    const match = line.match(/^db(\d+):keys=(\d+),expires=(\d+)/);
    if (match) {
      map.set(Number(match[1]), {
        keys: Number(match[2]),
        expires: Number(match[3]),
      });
    }
  }
  return map;
}

export class RedisAdapter implements DataSourceAdapter {
  readonly capability: AdapterCapability = {
    type: 'redis',
    label: 'Redis',
    defaultPort: 6379,
    implemented: true,
    description: '支持可视化 Key 浏览、五大数据类型表单编辑、TTL 快捷设置、批量造测试缓存 Key 与命令控制台',
    features: ['key-browser', 'form-crud', 'ttl-editor', 'mock-cache', 'cli-console'],
  };

  private readonly clients = new Map<string, ClientEntry>();

  private createClient(
    input: ConnectionInput,
    dbOverride?: number,
    endpointOverride?: { host: string; port: number }
  ): Redis {
    const client = new Redis({
      host: endpointOverride?.host ?? input.host,
      port: endpointOverride?.port ?? input.port,
      username: input.username?.trim() || undefined,
      password: input.password || undefined,
      db: dbOverride ?? input.redisDb ?? 0,
      tls: input.ssl ? { rejectUnauthorized: false } : undefined,
      connectTimeout: input.connectTimeout ?? 8000,
      maxRetriesPerRequest: 2,
      lazyConnect: true,
      retryStrategy: (times) => (times > 2 ? null : Math.min(times * 200, 1000)),
    });
    // Prevent unhandled error events crashing Electron main process
    client.on('error', () => {});
    return client;
  }

  private async getClient(profile: ConnectionProfile, db?: number): Promise<Redis> {
    const fp = buildFingerprint(profile);
    let entry = this.clients.get(profile.id);
    if (entry && entry.fingerprint !== fp) {
      this.clients.delete(profile.id);
      entry.client.disconnect();
      entry = undefined;
    }

    if (!entry || entry.client.status === 'end' || entry.client.status === 'close') {
      const endpoint = await sshTunnelManager.resolveEndpoint(
        profile.id,
        profile.host,
        profile.port,
        profile.ssh
      );
      const client = this.createClient(profile, db ?? profile.redisDb ?? 0, endpoint);
      await client.connect();
      entry = { client, fingerprint: fp };
      this.clients.set(profile.id, entry);
    }

    if (db !== undefined) {
      await entry.client.select(db);
    }
    return entry.client;
  }

  async testConnection(input: ConnectionInput): Promise<ConnectionTestResult> {
    const started = Date.now();
    let tempTunnel: Awaited<ReturnType<typeof sshTunnelManager.openTemporaryTunnel>> | undefined;
    let client: Redis | undefined;
    try {
      let endpoint: { host: string; port: number } | undefined;
      if (input.ssh?.enabled) {
        tempTunnel = await sshTunnelManager.openTemporaryTunnel(input.ssh, input.host, input.port);
        endpoint = { host: tempTunnel.localHost, port: tempTunnel.localPort };
      }
      client = this.createClient(input, undefined, endpoint);
      await client.connect();
      const pong = await client.ping();
      const info = await client.info('server');
      const verMatch = info.match(/redis_version:([^\r\n]+)/);
      const version = verMatch ? verMatch[1].trim() : 'Unknown';
      return {
        ok: true,
        latencyMs: Date.now() - started,
        serverVersion: version,
        message: `连接成功 (Redis ${version}, ${pong}${input.ssh?.enabled ? ' · 经 SSH 隧道' : ''})`,
      };
    } catch (err) {
      return {
        ok: false,
        latencyMs: Date.now() - started,
        message: err instanceof Error ? err.message : String(err),
      };
    } finally {
      client?.disconnect();
      if (tempTunnel) await tempTunnel.close().catch(() => {});
    }
  }

  async disconnect(connectionId: string): Promise<void> {
    const entry = this.clients.get(connectionId);
    if (entry) {
      this.clients.delete(connectionId);
      entry.client.disconnect();
    }
    await sshTunnelManager.closeTunnel(connectionId);
  }

  async disconnectAll(): Promise<void> {
    for (const entry of this.clients.values()) {
      entry.client.disconnect();
    }
    this.clients.clear();
  }

  async listRedisDbs(profile: ConnectionProfile): Promise<RedisDbInfo[]> {
    const client = await this.getClient(profile);
    let dbCount = 16;
    try {
      const cfg = (await client.config('GET', 'databases')) as string[];
      if (Array.isArray(cfg) && cfg.length >= 2) {
        const parsed = Number(cfg[1]);
        if (Number.isFinite(parsed) && parsed > 0 && parsed <= 64) {
          dbCount = parsed;
        }
      }
    } catch {
      // Some managed Redis servers restrict CONFIG GET; default to 16 logical DBs
    }

    const keyspaceInfo = await client.info('keyspace');
    const counts = parseKeyspaceInfo(keyspaceInfo);
    const maxDbFromInfo = counts.size > 0 ? Math.max(...counts.keys()) + 1 : 0;
    const total = Math.max(dbCount, maxDbFromInfo);

    const list: RedisDbInfo[] = [];
    for (let db = 0; db < total; db++) {
      const stat = counts.get(db);
      list.push({
        db,
        keys: stat?.keys ?? 0,
        expires: stat?.expires ?? 0,
      });
    }
    return list;
  }

  async getRedisServerStats(profile: ConnectionProfile): Promise<RedisServerStats> {
    const client = await this.getClient(profile);
    const info = await client.info();
    const map = new Map<string, string>();
    for (const line of info.split(/\r?\n/)) {
      if (!line || line.startsWith('#')) continue;
      const idx = line.indexOf(':');
      if (idx > 0) {
        map.set(line.slice(0, idx).trim(), line.slice(idx + 1).trim());
      }
    }

    const hits = Number(map.get('keyspace_hits') ?? 0);
    const misses = Number(map.get('keyspace_misses') ?? 0);
    const totalLookups = hits + misses;
    const hitRatePercent =
      totalLookups > 0 ? Number(((hits / totalLookups) * 100).toFixed(2)) : 100;

    const dbs = await this.listRedisDbs(profile);

    return {
      version: map.get('redis_version') ?? 'Unknown',
      mode: map.get('redis_mode') ?? 'standalone',
      os: map.get('os') ?? '-',
      uptimeSeconds: Number(map.get('uptime_in_seconds') ?? 0),
      connectedClients: Number(map.get('connected_clients') ?? 0),
      usedMemoryHuman: map.get('used_memory_human') ?? '0B',
      usedMemoryPeakHuman: map.get('used_memory_peak_human') ?? '0B',
      totalCommandsProcessed: Number(map.get('total_commands_processed') ?? 0),
      instantaneousOpsPerSec: Number(map.get('instantaneous_ops_per_sec') ?? 0),
      keyspaceHits: hits,
      keyspaceMisses: misses,
      hitRatePercent,
      dbs,
    };
  }

  private async collectKeysByPattern(
    client: Redis,
    pattern: string,
    maxKeys = 10000
  ): Promise<string[]> {
    const keys: string[] = [];
    let cursor = '0';
    let loops = 0;
    do {
      const [nextCursor, batch] = await client.scan(cursor, 'MATCH', pattern, 'COUNT', 500);
      cursor = nextCursor;
      for (const k of batch) {
        keys.push(k);
        if (keys.length >= maxKeys) break;
      }
      loops += 1;
    } while (cursor !== '0' && keys.length < maxKeys && loops < 100);
    return Array.from(new Set(keys));
  }

  async deleteRedisByPrefix(
    profile: ConnectionProfile,
    db: number,
    prefix: string
  ): Promise<{ deleted: number; command: string; durationMs: number }> {
    const started = Date.now();
    const client = await this.getClient(profile, db);
    const pattern = prefix.endsWith('*') ? prefix : `${prefix}*`;
    const matched = await this.collectKeysByPattern(client, pattern, 10000);
    let deleted = 0;
    for (let i = 0; i < matched.length; i += 200) {
      const slice = matched.slice(i, i + 200);
      deleted += await client.del(...slice);
    }
    return {
      deleted,
      command: `SELECT ${db}\n# SCAN MATCH "${pattern}" -> DEL ${deleted} keys`,
      durationMs: Date.now() - started,
    };
  }

  async expireRedisByPrefix(
    profile: ConnectionProfile,
    db: number,
    prefix: string,
    ttl: number
  ): Promise<{ updated: number; command: string; durationMs: number }> {
    const started = Date.now();
    const client = await this.getClient(profile, db);
    const pattern = prefix.endsWith('*') ? prefix : `${prefix}*`;
    const matched = await this.collectKeysByPattern(client, pattern, 10000);
    for (let i = 0; i < matched.length; i += 200) {
      const slice = matched.slice(i, i + 200);
      const pipe = client.pipeline();
      for (const k of slice) {
        if (ttl < 0) pipe.persist(k);
        else pipe.expire(k, Math.floor(ttl));
      }
      await pipe.exec();
    }
    return {
      updated: matched.length,
      command:
        ttl < 0
          ? `SELECT ${db}\n# SCAN MATCH "${pattern}" -> PERSIST ${matched.length} keys`
          : `SELECT ${db}\n# SCAN MATCH "${pattern}" -> EXPIRE ${Math.floor(ttl)} (${matched.length} keys)`,
      durationMs: Date.now() - started,
    };
  }

  async scanRedisKeys(
    profile: ConnectionProfile,
    req: RedisScanKeysRequest
  ): Promise<RedisScanKeysResult> {
    const started = Date.now();
    const client = await this.getClient(profile, req.db);
    const pattern = req.pattern?.trim() || '*';
    const limit = Math.max(10, Math.min(req.limit ?? 200, 1000));
    const totalDbSize = await client.dbsize();

    const collectedKeys: string[] = [];
    let cursor = '0';
    let loops = 0;

    do {
      const [nextCursor, batch] = await client.scan(
        cursor,
        'MATCH',
        pattern,
        'COUNT',
        Math.min(500, limit * 2)
      );
      cursor = nextCursor;
      for (const k of batch) {
        collectedKeys.push(k);
        if (collectedKeys.length >= limit * 2) break;
      }
      loops += 1;
    } while (cursor !== '0' && collectedKeys.length < limit * 2 && loops < 40);

    const uniqueKeys = Array.from(new Set(collectedKeys)).slice(0, limit * 2);
    if (uniqueKeys.length === 0) {
      return {
        keys: [],
        totalDbSize,
        scannedCount: 0,
        durationMs: Date.now() - started,
      };
    }

    // Pipeline TYPE + TTL
    const metaPipe = client.pipeline();
    for (const k of uniqueKeys) {
      metaPipe.type(k);
      metaPipe.ttl(k);
    }
    const metaResults = (await metaPipe.exec()) ?? [];

    const filtered: { key: string; type: RedisKeyType; ttl: number }[] = [];
    for (let i = 0; i < uniqueKeys.length; i++) {
      const rawType = String(metaResults[i * 2]?.[1] ?? 'none');
      if (rawType === 'none') continue;
      const type = normalizeRedisType(rawType);
      const ttl = Number(metaResults[i * 2 + 1]?.[1] ?? -1);
      if (req.typeFilter && req.typeFilter !== 'all' && type !== req.typeFilter) {
        continue;
      }
      filtered.push({ key: uniqueKeys[i], type, ttl });
      if (filtered.length >= limit) break;
    }

    // Pipeline size / length per key
    const sizePipe = client.pipeline();
    for (const item of filtered) {
      switch (item.type) {
        case 'string':
          sizePipe.strlen(item.key);
          break;
        case 'hash':
          sizePipe.hlen(item.key);
          break;
        case 'list':
          sizePipe.llen(item.key);
          break;
        case 'set':
          sizePipe.scard(item.key);
          break;
        case 'zset':
          sizePipe.zcard(item.key);
          break;
        default:
          sizePipe.exists(item.key);
          break;
      }
    }
    const sizeResults = (await sizePipe.exec()) ?? [];

    const keys: RedisKeySummary[] = filtered.map((item, idx) => ({
      ...item,
      size: Number(sizeResults[idx]?.[1] ?? 0),
    }));

    return {
      keys,
      totalDbSize,
      scannedCount: uniqueKeys.length,
      durationMs: Date.now() - started,
    };
  }

  async getRedisKeyDetail(
    profile: ConnectionProfile,
    db: number,
    key: string
  ): Promise<RedisKeyDetail> {
    const client = await this.getClient(profile, db);
    const rawType = await client.type(key);
    if (rawType === 'none') {
      throw new Error(`Key "${key}" 不存在或已过期`);
    }
    const type = normalizeRedisType(rawType);
    const ttl = await client.ttl(key);

    let encoding: string | undefined;
    let memoryBytes: number | undefined;
    try {
      const enc = await client.call('OBJECT', 'ENCODING', key);
      if (typeof enc === 'string') encoding = enc;
    } catch {
      // ignore if command disabled
    }
    try {
      const mem = await client.call('MEMORY', 'USAGE', key);
      if (typeof mem === 'number') memoryBytes = mem;
    } catch {
      // ignore if Redis < 4 or disabled
    }

    const detail: RedisKeyDetail = {
      key,
      type,
      ttl,
      encoding,
      memoryBytes,
    };

    switch (type) {
      case 'string':
        detail.stringValue = (await client.get(key)) ?? '';
        break;
      case 'hash':
        detail.hashValue = await client.hgetall(key);
        break;
      case 'list':
        detail.listValue = await client.lrange(key, 0, 999);
        break;
      case 'set':
        detail.setValue = await client.smembers(key);
        break;
      case 'zset': {
        const raw = await client.zrange(key, 0, 999, 'WITHSCORES');
        const members: RedisZSetMember[] = [];
        for (let i = 0; i < raw.length; i += 2) {
          members.push({
            member: raw[i],
            score: Number(raw[i + 1] ?? 0),
          });
        }
        detail.zsetValue = members;
        break;
      }
      default:
        break;
    }

    return detail;
  }

  async setRedisKey(
    profile: ConnectionProfile,
    req: RedisSetKeyRequest
  ): Promise<{ ok: boolean; command: string; durationMs: number }> {
    const started = Date.now();
    const client = await this.getClient(profile, req.db);
    const key = req.key.trim();
    if (!key) throw new Error('Key 名称不能为空');

    const command = buildRedisSetCommandPreview(req);
    const pipe = client.multi();

    if (req.type === 'string') {
      const val = req.stringValue ?? '';
      if (req.ttl && req.ttl > 0) {
        pipe.set(key, val, 'EX', Math.floor(req.ttl));
      } else {
        pipe.set(key, val);
      }
    } else {
      if (req.overwrite) {
        pipe.del(key);
      }
      if (req.type === 'hash') {
        const entries = Object.entries(req.hashValue ?? {});
        if (entries.length === 0) throw new Error('Hash 至少需要包含 1 个字段');
        pipe.hset(key, Object.fromEntries(entries));
      } else if (req.type === 'list') {
        const items = req.listValue ?? [];
        if (items.length === 0) throw new Error('List 至少需要包含 1 个元素');
        pipe.rpush(key, ...items);
      } else if (req.type === 'set') {
        const members = (req.setValue ?? []).filter((m) => m !== '');
        if (members.length === 0) throw new Error('Set 至少需要包含 1 个成员');
        pipe.sadd(key, ...members);
      } else if (req.type === 'zset') {
        const members = req.zsetValue ?? [];
        if (members.length === 0) throw new Error('ZSet 至少需要包含 1 个成员');
        const args: (string | number)[] = [];
        for (const m of members) {
          args.push(Number(m.score) || 0, m.member);
        }
        pipe.zadd(key, ...args);
      }

      if (req.ttl && req.ttl > 0) {
        pipe.expire(key, Math.floor(req.ttl));
      } else if (req.ttl === -1) {
        pipe.persist(key);
      }
    }

    const execRes = await pipe.exec();
    const errItem = execRes?.find(([err]) => Boolean(err));
    if (errItem && errItem[0]) {
      throw errItem[0];
    }

    return {
      ok: true,
      command,
      durationMs: Date.now() - started,
    };
  }

  async updateRedisTtl(
    profile: ConnectionProfile,
    db: number,
    key: string,
    ttl: number
  ): Promise<{ ok: boolean; command: string; durationMs: number }> {
    const started = Date.now();
    const client = await this.getClient(profile, db);
    let command: string;
    if (ttl < 0) {
      await client.persist(key);
      command = `SELECT ${db}\nPERSIST ${key}`;
    } else {
      await client.expire(key, Math.floor(ttl));
      command = `SELECT ${db}\nEXPIRE ${key} ${Math.floor(ttl)}`;
    }
    return { ok: true, command, durationMs: Date.now() - started };
  }

  async renameRedisKey(
    profile: ConnectionProfile,
    db: number,
    oldKey: string,
    newKey: string
  ): Promise<{ ok: boolean; command: string; durationMs: number }> {
    const started = Date.now();
    const client = await this.getClient(profile, db);
    const trimmed = newKey.trim();
    if (!trimmed) throw new Error('新 Key 名称不能为空');
    await client.rename(oldKey, trimmed);
    return {
      ok: true,
      command: `SELECT ${db}\nRENAME ${oldKey} ${trimmed}`,
      durationMs: Date.now() - started,
    };
  }

  async deleteRedisKeys(
    profile: ConnectionProfile,
    db: number,
    keys: string[]
  ): Promise<{ deleted: number; command: string; durationMs: number }> {
    const started = Date.now();
    if (keys.length === 0) {
      return { deleted: 0, command: '', durationMs: 0 };
    }
    const client = await this.getClient(profile, db);
    const deleted = await client.del(...keys);
    const previewKeys = keys.slice(0, 10).join(' ');
    const suffix = keys.length > 10 ? ` ... (共 ${keys.length} 个 Key)` : '';
    return {
      deleted,
      command: `SELECT ${db}\nDEL ${previewKeys}${suffix}`,
      durationMs: Date.now() - started,
    };
  }

  async flushRedisDb(
    profile: ConnectionProfile,
    db: number
  ): Promise<{ ok: boolean; durationMs: number }> {
    const started = Date.now();
    const client = await this.getClient(profile, db);
    await client.flushdb();
    return { ok: true, durationMs: Date.now() - started };
  }

  async batchMockRedisKeys(
    profile: ConnectionProfile,
    req: RedisBatchMockRequest
  ): Promise<RedisBatchMockResult> {
    const started = Date.now();
    const client = await this.getClient(profile, req.db);
    const entries = generateRedisMockEntries(req);
    const chunkSize = 200;

    for (let i = 0; i < entries.length; i += chunkSize) {
      const slice = entries.slice(i, i + chunkSize);
      const pipe = client.pipeline();
      for (const entry of slice) {
        if (entry.type === 'string') {
          if (entry.ttl > 0) {
            pipe.set(entry.key, entry.stringValue ?? '', 'EX', entry.ttl);
          } else {
            pipe.set(entry.key, entry.stringValue ?? '');
          }
        } else {
          pipe.del(entry.key);
          if (entry.type === 'hash' && entry.hashValue) {
            pipe.hset(entry.key, entry.hashValue);
          } else if (entry.type === 'list' && entry.listValue && entry.listValue.length > 0) {
            pipe.rpush(entry.key, ...entry.listValue);
          } else if (entry.type === 'set' && entry.setValue && entry.setValue.length > 0) {
            pipe.sadd(entry.key, ...entry.setValue);
          } else if (entry.type === 'zset' && entry.zsetValue && entry.zsetValue.length > 0) {
            const args: (string | number)[] = [];
            for (const m of entry.zsetValue) {
              args.push(m.score, m.member);
            }
            pipe.zadd(entry.key, ...args);
          }
          if (entry.ttl > 0) {
            pipe.expire(entry.key, entry.ttl);
          }
        }
      }
      const res = await pipe.exec();
      const firstErr = res?.find(([err]) => Boolean(err));
      if (firstErr && firstErr[0]) {
        throw firstErr[0];
      }
    }

    const first = entries[0];
    const sampleCommand = first
      ? buildRedisSetCommandPreview({
          db: req.db,
          key: first.key,
          type: first.type,
          ttl: first.ttl > 0 ? first.ttl : undefined,
          overwrite: true,
          stringValue: first.stringValue,
          hashValue: first.hashValue,
          listValue: first.listValue,
          setValue: first.setValue,
          zsetValue: first.zsetValue,
        })
      : '';

    return {
      createdKeys: entries.length,
      durationMs: Date.now() - started,
      sampleCommand,
    };
  }

  async executeRedisCommand(
    profile: ConnectionProfile,
    db: number,
    commandLine: string
  ): Promise<RedisCommandResult> {
    const started = Date.now();
    const tokens = parseRedisCommandLine(commandLine.trim());
    if (tokens.length === 0) {
      throw new Error('请输入要执行的 Redis 命令');
    }
    const client = await this.getClient(profile, db);
    const [cmd, ...args] = tokens;
    const rawResult = await client.call(cmd, ...args);
    return {
      ok: true,
      command: commandLine.trim(),
      output: formatRedisOutput(rawResult),
      durationMs: Date.now() - started,
    };
  }
}
