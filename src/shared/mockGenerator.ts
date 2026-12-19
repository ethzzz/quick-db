import type { ColumnDef, MockFieldRule, SqlDialect } from './types';
import { formatSqlLiteral, qualifyTable, quoteId } from './sqlBuilder';

const CN_SURNAMES = [
  '张', '李', '王', '刘', '陈', '杨', '赵', '黄', '周', '吴',
  '徐', '孙', '胡', '朱', '高', '林', '何', '郭', '马', '罗',
];

const CN_GIVEN_NAMES = [
  '伟', '芳', '娜', '敏', '静', '丽', '强', '磊', '洋', '艳',
  '勇', '军', '杰', '娟', '涛', '明', '超', '秀英', '浩然', '子轩',
  '欣怡', '宇航', '诗涵', '嘉豪', '思琪', '泽宇', '梓涵', '一诺',
];

const EN_PREFIXES = [
  'alex', 'ethan', 'mia', 'lucas', 'chloe', 'noah', 'emma', 'leo',
  'grace', 'oliver', 'sophia', 'ryan', 'aria', 'kevin', 'nina', 'jason',
];

const CITIES = [
  '北京市', '上海市', '深圳市', '杭州市', '广州市', '成都市',
  '南京市', '武汉市', '苏州市', '西安市', '重庆市', '长沙市',
];

const COMPANIES = [
  '星辰科技有限公司', '云帆数据服务有限公司', '智汇信息科技有限公司',
  '极光网络科技有限公司', '领航软件开发有限公司', '创想互动科技有限公司',
  '明远电子商务有限公司', '蓝海供应链管理有限公司',
];

const SENTENCES = [
  '系统自动生成的测试数据记录',
  '用于接口联调与分页查询验证',
  '客户正常下单并完成状态流转',
  '常规业务测试样本，可随时清理',
  '性能压测与索引命中验证数据',
  '后台表单快速批量写入示例',
];

const PHONE_PREFIXES = ['138', '139', '136', '137', '150', '158', '186', '188', '177', '199'];

function randInt(min: number, max: number): number {
  const lo = Math.ceil(Math.min(min, max));
  const hi = Math.floor(Math.max(min, max));
  return Math.floor(Math.random() * (hi - lo + 1)) + lo;
}

function pick<T>(arr: readonly T[]): T {
  return arr[Math.floor(Math.random() * arr.length)];
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function formatDate(d: Date, withTime: boolean): string {
  const datePart = `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
  if (!withTime) return datePart;
  return `${datePart} ${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`;
}

function parseEnumValuesFromLength(length?: string): string[] {
  if (!length) return [];
  return length
    .split(',')
    .map((item) => item.trim().replace(/^['"]|['"]$/g, ''))
    .filter(Boolean);
}

function randomUuid(): string {
  const hex = '0123456789abcdef';
  const seg = (len: number) =>
    Array.from({ length: len }, () => hex[Math.floor(Math.random() * 16)]).join('');
  return `${seg(8)}-${seg(4)}-4${seg(3)}-${hex[8 + Math.floor(Math.random() * 4)]}${seg(3)}-${seg(12)}`;
}

export function inferMockRule(col: ColumnDef): MockFieldRule {
  const lower = col.name.toLowerCase();
  const upperType = col.type.toUpperCase();
  const baseRule: MockFieldRule = {
    columnName: col.name,
    enabled: true,
    ruleType: 'text_sentence',
    nullRate: 0,
  };

  if (col.autoIncrement || upperType.includes('SERIAL')) {
    return { ...baseRule, enabled: false, ruleType: 'skip' };
  }

  if (
    col.defaultExpression &&
    (lower === 'created_at' || lower === 'updated_at' || lower === 'create_time' || lower === 'update_time')
  ) {
    return { ...baseRule, enabled: true, ruleType: 'datetime_range', startDate: '2026-01-01', endDate: '2026-12-31' };
  }

  if (lower.includes('deleted_at') || lower.includes('delete_time')) {
    return { ...baseRule, enabled: true, ruleType: 'null_value' };
  }

  if (upperType === 'ENUM') {
    const opts = parseEnumValuesFromLength(col.length);
    return { ...baseRule, ruleType: 'enum_pick', options: opts.length > 0 ? opts : ['A', 'B', 'C'] };
  }

  if (upperType === 'JSON' || upperType === 'JSONB') {
    return { ...baseRule, ruleType: 'json_object' };
  }

  if (upperType === 'UUID') {
    return { ...baseRule, ruleType: 'uuid' };
  }

  if (upperType === 'BOOLEAN' || upperType === 'BOOL') {
    return { ...baseRule, ruleType: 'boolean_int' };
  }

  if (upperType === 'DATE') {
    return { ...baseRule, ruleType: 'date_range', startDate: '2025-01-01', endDate: '2026-12-31' };
  }

  if (upperType === 'DATETIME' || upperType === 'TIMESTAMP' || upperType === 'TIMESTAMPTZ') {
    return { ...baseRule, ruleType: 'datetime_range', startDate: '2026-01-01', endDate: '2026-12-31' };
  }

  if (['DECIMAL', 'FLOAT', 'DOUBLE', 'DOUBLE PRECISION', 'REAL', 'NUMERIC'].includes(upperType)) {
    const decimals = col.length?.includes(',') ? Number(col.length.split(',')[1]) || 2 : 2;
    return { ...baseRule, ruleType: 'decimal_range', min: 10, max: 9999, decimals };
  }

  if (['TINYINT', 'BIT'].includes(upperType)) {
    if (lower.includes('status') || lower.includes('state') || lower.includes('type')) {
      return { ...baseRule, ruleType: 'enum_pick', options: ['0', '1', '2'] };
    }
    return { ...baseRule, ruleType: 'boolean_int' };
  }

  if (['INT', 'INTEGER', 'BIGINT', 'SMALLINT', 'MEDIUMINT'].includes(upperType)) {
    if (lower.includes('age')) {
      return { ...baseRule, ruleType: 'int_range', min: 18, max: 60 };
    }
    if (lower.includes('status') || lower.includes('state') || lower.includes('level')) {
      return { ...baseRule, ruleType: 'int_range', min: 0, max: 3 };
    }
    if (lower.endsWith('_id') || lower === 'uid') {
      return { ...baseRule, ruleType: 'int_range', min: 1, max: 1000 };
    }
    return { ...baseRule, ruleType: 'int_range', min: 1, max: 10000 };
  }

  // String column heuristics by name
  if (lower.includes('phone') || lower.includes('mobile') || lower.includes('tel')) {
    return { ...baseRule, ruleType: 'phone' };
  }
  if (lower.includes('email') || lower.includes('mail')) {
    return { ...baseRule, ruleType: 'email' };
  }
  if (lower.includes('username') || lower.includes('account') || lower.includes('login')) {
    return { ...baseRule, ruleType: 'en_name' };
  }
  if (lower.includes('name') || lower.includes('nick') || lower.includes('author')) {
    return { ...baseRule, ruleType: 'cn_name' };
  }
  if (lower.includes('city') || lower.includes('addr') || lower.includes('region')) {
    return { ...baseRule, ruleType: 'city' };
  }
  if (lower.includes('company') || lower.includes('org') || lower.includes('corp')) {
    return { ...baseRule, ruleType: 'company' };
  }
  if (lower.includes('uuid') || lower.includes('guid') || lower.includes('trace')) {
    return { ...baseRule, ruleType: 'uuid' };
  }
  if (lower.includes('order_no') || lower.includes('code') || lower.endsWith('_no') || lower.includes('sn')) {
    return { ...baseRule, ruleType: 'sequence', prefix: `${col.name.toUpperCase().slice(0, 3)}_`, min: 10001, step: 1 };
  }
  if (lower.includes('ip')) {
    return { ...baseRule, ruleType: 'ip_address' };
  }
  if (lower.includes('url') || lower.includes('avatar') || lower.includes('link')) {
    return { ...baseRule, ruleType: 'url' };
  }
  if (lower.includes('status') || lower.includes('type') || lower.includes('dict_key')) {
    return { ...baseRule, ruleType: 'enum_pick', options: ['active', 'pending', 'done'] };
  }

  return { ...baseRule, ruleType: 'text_sentence' };
}

export function generateMockValue(rule: MockFieldRule, rowIndex: number, col?: ColumnDef): unknown {
  if (!rule.enabled || rule.ruleType === 'skip') {
    return undefined;
  }
  if (rule.ruleType === 'null_value') {
    return null;
  }
  if (col?.nullable && rule.nullRate && rule.nullRate > 0) {
    if (Math.random() * 100 < rule.nullRate) {
      return null;
    }
  }

  switch (rule.ruleType) {
    case 'cn_name':
      return `${pick(CN_SURNAMES)}${pick(CN_GIVEN_NAMES)}`;
    case 'en_name':
      return `${pick(EN_PREFIXES)}_${randInt(100, 9999)}`;
    case 'phone':
      return `${pick(PHONE_PREFIXES)}${String(randInt(10000000, 99999999))}`;
    case 'email':
      return `${pick(EN_PREFIXES)}${randInt(10, 9999)}@${pick(['example.com', 'test.cn', 'quickdb.dev'])}`;
    case 'city':
      return pick(CITIES);
    case 'company':
      return pick(COMPANIES);
    case 'uuid':
      return randomUuid();
    case 'sequence': {
      const start = rule.min ?? 1;
      const step = rule.step ?? 1;
      const num = start + rowIndex * step;
      return `${rule.prefix ?? ''}${num}${rule.suffix ?? ''}`;
    }
    case 'int_range':
      return randInt(rule.min ?? 1, rule.max ?? 1000);
    case 'decimal_range': {
      const lo = rule.min ?? 0;
      const hi = rule.max ?? 1000;
      const dec = rule.decimals ?? 2;
      const val = lo + Math.random() * (hi - lo);
      return Number(val.toFixed(dec));
    }
    case 'boolean_int':
      return Math.random() > 0.5 ? 1 : 0;
    case 'enum_pick': {
      const opts = rule.options && rule.options.length > 0 ? rule.options : ['A', 'B', 'C'];
      return pick(opts);
    }
    case 'fixed':
      return rule.fixedValue ?? '';
    case 'date_range':
    case 'datetime_range': {
      const startMs = rule.startDate ? new Date(rule.startDate).getTime() : Date.now() - 86400_000 * 90;
      const endMs = rule.endDate ? new Date(rule.endDate).getTime() : Date.now();
      const safeStart = Number.isNaN(startMs) ? Date.now() - 86400_000 * 90 : startMs;
      const safeEnd = Number.isNaN(endMs) ? Date.now() : endMs;
      const ts = safeStart + Math.random() * Math.max(1000, safeEnd - safeStart);
      return formatDate(new Date(ts), rule.ruleType === 'datetime_range');
    }
    case 'now':
      return formatDate(new Date(), true);
    case 'ip_address':
      return `${randInt(10, 220)}.${randInt(0, 255)}.${randInt(0, 255)}.${randInt(1, 254)}`;
    case 'url':
      return `https://demo.quickdb.local/item/${randInt(1000, 99999)}`;
    case 'json_object':
      return JSON.stringify({
        source: 'quick-db',
        tag: pick(['alpha', 'beta', 'stable']),
        score: randInt(60, 100),
      });
    case 'text_sentence':
    default: {
      const text = `${pick(SENTENCES)} #${rowIndex + 1}`;
      const maxLen = col?.length && /^\d+$/.test(col.length) ? Number(col.length) : 0;
      return maxLen > 0 && text.length > maxLen ? text.slice(0, maxLen) : text;
    }
  }
}

export function generateMockRows(
  columns: ColumnDef[],
  rules: MockFieldRule[],
  count: number
): Record<string, unknown>[] {
  const colMap = new Map(columns.map((c) => [c.name, c]));
  const activeRules = rules.filter((r) => r.enabled && r.ruleType !== 'skip');
  const rows: Record<string, unknown>[] = [];

  for (let i = 0; i < count; i++) {
    const row: Record<string, unknown> = {};
    for (const rule of activeRules) {
      const col = colMap.get(rule.columnName);
      row[rule.columnName] = generateMockValue(rule, i, col);
    }
    rows.push(row);
  }
  return rows;
}

export function buildBatchInsertSqlChunks(
  database: string,
  table: string,
  columns: ColumnDef[],
  rows: Record<string, unknown>[],
  chunkSize = 200,
  dialect: SqlDialect = 'mysql'
): string[] {
  if (rows.length === 0) return [];
  const colNames = Object.keys(rows[0]);
  if (colNames.length === 0) return [];

  const typeMap = Object.fromEntries(columns.map((c) => [c.name, c.type]));
  const fullTable = qualifyTable(database, table, dialect);
  const colHeader = colNames.map((n) => quoteId(n, dialect)).join(', ');

  const statements: string[] = [];
  for (let offset = 0; offset < rows.length; offset += chunkSize) {
    const slice = rows.slice(offset, offset + chunkSize);
    const valuesRows = slice.map(
      (row) =>
        `(${colNames.map((name) => formatSqlLiteral(row[name], typeMap[name], dialect)).join(', ')})`
    );
    statements.push(`INSERT INTO ${fullTable} (${colHeader})\nVALUES\n  ${valuesRows.join(',\n  ')};`);
  }
  return statements;
}
