import type {
  RedisBatchMockRequest,
  RedisSetKeyRequest,
  RedisZSetMember,
} from './types';

const CN_NAMES = ['张伟', '李娜', '王磊', '刘敏', '陈静', '杨洋', '赵浩然', '周诗涵', '吴宇航', '林子轩'];
const CITIES = ['北京市', '上海市', '深圳市', '杭州市', '广州市', '成都市', '南京市', '苏州市'];
const PHONES = ['138', '139', '136', '150', '158', '186', '188', '199'];

function pick<T>(arr: readonly T[]): T {
  return arr[Math.floor(Math.random() * arr.length)];
}

function randInt(min: number, max: number): number {
  const lo = Math.ceil(Math.min(min, max));
  const hi = Math.floor(Math.max(min, max));
  return Math.floor(Math.random() * (hi - lo + 1)) + lo;
}

function randomUuid(): string {
  const hex = '0123456789abcdef';
  const seg = (len: number) =>
    Array.from({ length: len }, () => hex[Math.floor(Math.random() * 16)]).join('');
  return `${seg(8)}-${seg(4)}-4${seg(3)}-${hex[8 + Math.floor(Math.random() * 4)]}${seg(3)}-${seg(12)}`;
}

function quoteArg(val: string): string {
  if (/^[a-zA-Z0-9:_./-]+$/.test(val) && val.length > 0) {
    return val;
  }
  return `"${val.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n')}"`;
}

export function formatTtl(ttl: number): string {
  if (ttl === -1) return '永不过期';
  if (ttl === -2) return '已过期/不存在';
  if (ttl < 60) return `${ttl}s`;
  if (ttl < 3600) return `${Math.floor(ttl / 60)}m ${ttl % 60}s`;
  if (ttl < 86400) {
    const h = Math.floor(ttl / 3600);
    const m = Math.floor((ttl % 3600) / 60);
    return `${h}h ${m}m`;
  }
  const d = Math.floor(ttl / 86400);
  const h = Math.floor((ttl % 86400) / 3600);
  return `${d}d ${h}h`;
}

/**
 * Splits a Redis CLI command line into tokens, supporting single and double quotes.
 */
export function parseRedisCommandLine(input: string): string[] {
  const tokens: string[] = [];
  let current = '';
  let quote: '"' | "'" | null = null;
  let escaping = false;

  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (escaping) {
      if (ch === 'n') current += '\n';
      else if (ch === 't') current += '\t';
      else current += ch;
      escaping = false;
      continue;
    }

    if (ch === '\\' && quote !== "'") {
      escaping = true;
      continue;
    }

    if (quote) {
      if (ch === quote) {
        quote = null;
      } else {
        current += ch;
      }
      continue;
    }

    if (ch === '"' || ch === "'") {
      quote = ch;
      continue;
    }

    if (/\s/.test(ch)) {
      if (current.length > 0) {
        tokens.push(current);
        current = '';
      }
      continue;
    }

    current += ch;
  }

  if (current.length > 0) {
    tokens.push(current);
  }
  return tokens;
}

export function buildRedisSetCommandPreview(
  req: Omit<RedisSetKeyRequest, 'connectionId'>
): string {
  const lines: string[] = [`SELECT ${req.db}`];
  const k = quoteArg(req.key);

  if (req.type === 'string') {
    const v = quoteArg(req.stringValue ?? '');
    if (req.ttl && req.ttl > 0) {
      lines.push(`SET ${k} ${v} EX ${Math.floor(req.ttl)}`);
    } else {
      lines.push(`SET ${k} ${v}`);
    }
    return lines.join('\n');
  }

  if (req.overwrite) {
    lines.push(`DEL ${k}`);
  }

  if (req.type === 'hash') {
    const entries = Object.entries(req.hashValue ?? {});
    if (entries.length > 0) {
      const pairs = entries.flatMap(([f, v]) => [quoteArg(f), quoteArg(v)]).join(' ');
      lines.push(`HSET ${k} ${pairs}`);
    }
  } else if (req.type === 'list') {
    const items = req.listValue ?? [];
    if (items.length > 0) {
      lines.push(`RPUSH ${k} ${items.map(quoteArg).join(' ')}`);
    }
  } else if (req.type === 'set') {
    const members = req.setValue ?? [];
    if (members.length > 0) {
      lines.push(`SADD ${k} ${members.map(quoteArg).join(' ')}`);
    }
  } else if (req.type === 'zset') {
    const members = req.zsetValue ?? [];
    if (members.length > 0) {
      const args = members.flatMap((m) => [String(m.score), quoteArg(m.member)]).join(' ');
      lines.push(`ZADD ${k} ${args}`);
    }
  }

  if (req.ttl && req.ttl > 0) {
    lines.push(`EXPIRE ${k} ${Math.floor(req.ttl)}`);
  } else if (req.ttl === -1) {
    lines.push(`PERSIST ${k}`);
  }

  return lines.join('\n');
}

export interface GeneratedRedisMockEntry {
  key: string;
  type: 'string' | 'hash' | 'list' | 'set' | 'zset';
  ttl: number; // -1 for no expiry, >0 for seconds
  stringValue?: string;
  hashValue?: Record<string, string>;
  listValue?: string[];
  setValue?: string[];
  zsetValue?: RedisZSetMember[];
  previewText: string;
}

function generateMockStringPayload(
  template: RedisBatchMockRequest['valueTemplate'],
  idx: number,
  customValue?: string
): string {
  switch (template) {
    case 'json_user':
      return JSON.stringify({
        userId: 10000 + idx,
        name: pick(CN_NAMES),
        phone: `${pick(PHONES)}${randInt(10000000, 99999999)}`,
        city: pick(CITIES),
        vip: Math.random() > 0.6,
        updatedAt: new Date().toISOString(),
      });
    case 'json_order':
      return JSON.stringify({
        orderNo: `ORD${Date.now().toString().slice(-6)}${String(idx).padStart(4, '0')}`,
        amount: Number((10 + Math.random() * 990).toFixed(2)),
        status: pick(['PENDING', 'PAID', 'SHIPPED', 'DONE']),
        items: randInt(1, 5),
      });
    case 'random_int':
      return String(randInt(1, 100000));
    case 'uuid':
      return randomUuid();
    case 'custom_fixed':
      return customValue || `value_${idx}`;
    case 'plain_text':
    default:
      return `QuickDB 测试缓存数据 #${idx} (${pick(CITIES)})`;
  }
}

export function generateRedisMockEntries(
  req: Omit<RedisBatchMockRequest, 'connectionId' | 'db'>,
  limitCount?: number
): GeneratedRedisMockEntry[] {
  const total = Math.max(1, Math.min(limitCount ?? req.count, 20000));
  const startSeq = req.startSeq ?? 1;
  const prefix = req.keyPrefix.trim() || 'quickdb:test:';
  const collSize = Math.max(1, Math.min(req.collectionSize ?? 4, 50));
  const results: GeneratedRedisMockEntry[] = [];

  for (let i = 0; i < total; i++) {
    const seqNum = startSeq + i;
    const keySuffix = req.keyPattern === 'uuid' ? randomUuid().slice(0, 12) : String(seqNum);
    const key = prefix.endsWith(':') || prefix.endsWith('_') ? `${prefix}${keySuffix}` : `${prefix}:${keySuffix}`;

    let ttl = -1;
    if (req.ttlMode === 'fixed' && req.ttlFixed && req.ttlFixed > 0) {
      ttl = Math.floor(req.ttlFixed);
    } else if (req.ttlMode === 'random') {
      ttl = randInt(req.ttlMin ?? 60, req.ttlMax ?? 3600);
    }

    if (req.type === 'string') {
      const val = generateMockStringPayload(req.valueTemplate, seqNum, req.customValue);
      results.push({ key, type: 'string', ttl, stringValue: val, previewText: val });
    } else if (req.type === 'hash') {
      const fields =
        req.hashFields && req.hashFields.length > 0
          ? req.hashFields
          : [
              { field: 'name', rule: 'cn_name' as const },
              { field: 'phone', rule: 'phone' as const },
              { field: 'status', rule: 'status' as const },
            ];
      const hashValue: Record<string, string> = {};
      for (const f of fields) {
        if (!f.field.trim()) continue;
        switch (f.rule) {
          case 'cn_name':
            hashValue[f.field] = pick(CN_NAMES);
            break;
          case 'phone':
            hashValue[f.field] = `${pick(PHONES)}${randInt(10000000, 99999999)}`;
            break;
          case 'email':
            hashValue[f.field] = `user${randInt(100, 9999)}@quickdb.dev`;
            break;
          case 'int':
            hashValue[f.field] = String(randInt(1, 1000));
            break;
          case 'status':
            hashValue[f.field] = pick(['0', '1', '2']);
            break;
          case 'uuid':
            hashValue[f.field] = randomUuid();
            break;
          case 'now':
            hashValue[f.field] = new Date().toISOString();
            break;
          case 'fixed':
            hashValue[f.field] = f.fixedValue ?? '';
            break;
        }
      }
      results.push({
        key,
        type: 'hash',
        ttl,
        hashValue,
        previewText: JSON.stringify(hashValue),
      });
    } else if (req.type === 'list') {
      const listValue = Array.from({ length: collSize }, (_, j) =>
        generateMockStringPayload(req.valueTemplate, seqNum * 100 + j + 1, req.customValue)
      );
      results.push({
        key,
        type: 'list',
        ttl,
        listValue,
        previewText: `[${listValue.length} 项] ${listValue[0]}`,
      });
    } else if (req.type === 'set') {
      const setItems = new Set<string>();
      for (let j = 0; j < collSize; j++) {
        setItems.add(`member_${seqNum}_${j + 1}_${randInt(10, 99)}`);
      }
      const setValue = Array.from(setItems);
      results.push({
        key,
        type: 'set',
        ttl,
        setValue,
        previewText: `{${setValue.slice(0, 3).join(', ')}${setValue.length > 3 ? ', ...' : ''}}`,
      });
    } else {
      const zsetValue: RedisZSetMember[] = Array.from({ length: collSize }, (_, j) => ({
        member: `item_${seqNum}_${j + 1}`,
        score: randInt(req.scoreMin ?? 0, req.scoreMax ?? 1000),
      }));
      results.push({
        key,
        type: 'zset',
        ttl,
        zsetValue,
        previewText: zsetValue
          .slice(0, 3)
          .map((m) => `${m.member}(${m.score})`)
          .join(', '),
      });
    }
  }

  return results;
}
