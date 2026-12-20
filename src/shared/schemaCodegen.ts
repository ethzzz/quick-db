import type { ColumnDef, SqlDialect, TableSchema } from './types';

export type EntityCodeLang = 'typescript' | 'go' | 'java' | 'python';

export function toSnakeCase(input: string): string {
  return input
    .trim()
    .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
    .replace(/[\s-]+/g, '_')
    .replace(/__+/g, '_')
    .toLowerCase();
}

export function toCamelCase(input: string): string {
  const parts = input.toLowerCase().split(/[_-\s]+/).filter(Boolean);
  if (parts.length === 0) return input;
  return parts[0] + parts.slice(1).map((p) => p[0].toUpperCase() + p.slice(1)).join('');
}

export function toPascalCase(input: string): string {
  const parts = input.toLowerCase().split(/[_-\s]+/).filter(Boolean);
  if (parts.length === 0) return 'Entity';
  return parts.map((p) => p[0].toUpperCase() + p.slice(1)).join('');
}

export interface JsonInferOptions {
  convertSnakeCase: boolean;
  ensurePrimaryKeyId: boolean;
  appendTimestamps: boolean;
}

export interface JsonInferResult {
  columns: Omit<ColumnDef, 'key'>[];
  warnings: string[];
}

function inferColumnFromSamples(
  colName: string,
  samples: unknown[]
): Omit<ColumnDef, 'key'> {
  const nonNull = samples.filter((v) => v !== null && v !== undefined);
  const nullable = nonNull.length < samples.length || nonNull.length === 0;
  const lower = colName.toLowerCase();

  if (nonNull.length === 0) {
    return {
      name: colName,
      type: 'VARCHAR',
      length: '128',
      nullable: true,
      primaryKey: false,
      autoIncrement: false,
      unsigned: false,
      comment: '',
    };
  }

  const allBooleans = nonNull.every((v) => typeof v === 'boolean');
  if (allBooleans) {
    return {
      name: colName,
      type: 'TINYINT',
      length: '1',
      nullable,
      primaryKey: false,
      autoIncrement: false,
      unsigned: true,
      defaultValue: '0',
      comment: '',
    };
  }

  const allNumbers = nonNull.every((v) => typeof v === 'number' && Number.isFinite(v));
  if (allNumbers) {
    const nums = nonNull as number[];
    const allInts = nums.every((n) => Number.isInteger(n));
    const allPositive = nums.every((n) => n >= 0);
    if (!allInts) {
      return {
        name: colName,
        type: 'DECIMAL',
        length: '12,2',
        nullable,
        primaryKey: false,
        autoIncrement: false,
        unsigned: false,
        defaultValue: '0.00',
        comment: '',
      };
    }
    const maxAbs = Math.max(...nums.map((n) => Math.abs(n)));
    const isIdField = lower === 'id' || lower.endsWith('_id');
    const intType = isIdField || maxAbs > 2_000_000_000 ? 'BIGINT' : maxAbs <= 127 && lower.includes('status') ? 'TINYINT' : 'INT';
    return {
      name: colName,
      type: intType,
      length: '',
      nullable: lower === 'id' ? false : nullable,
      primaryKey: lower === 'id',
      autoIncrement: lower === 'id',
      unsigned: allPositive,
      comment: lower === 'id' ? '主键ID' : '',
    };
  }

  const anyObject = nonNull.some((v) => typeof v === 'object');
  if (anyObject) {
    return {
      name: colName,
      type: 'JSON',
      length: '',
      nullable: true,
      primaryKey: false,
      autoIncrement: false,
      unsigned: false,
      comment: '',
    };
  }

  const strs = nonNull.map((v) => String(v));
  const dateOnlyRe = /^\d{4}-\d{2}-\d{2}$/;
  const dateTimeRe = /^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}:\d{2}/;

  if (strs.every((s) => dateOnlyRe.test(s))) {
    return {
      name: colName,
      type: 'DATE',
      length: '',
      nullable,
      primaryKey: false,
      autoIncrement: false,
      unsigned: false,
      comment: '',
    };
  }
  if (strs.every((s) => dateTimeRe.test(s))) {
    return {
      name: colName,
      type: 'DATETIME',
      length: '',
      nullable,
      primaryKey: false,
      autoIncrement: false,
      unsigned: false,
      comment: '',
    };
  }

  const maxLen = Math.max(...strs.map((s) => s.length));
  if (maxLen > 500) {
    return {
      name: colName,
      type: 'TEXT',
      length: '',
      nullable: true,
      primaryKey: false,
      autoIncrement: false,
      unsigned: false,
      comment: '',
    };
  }

  let varcharLen = '64';
  if (lower.includes('phone') || lower.includes('mobile')) varcharLen = '20';
  else if (lower.includes('email') || lower.includes('url')) varcharLen = '128';
  else if (maxLen > 200) varcharLen = '512';
  else if (maxLen > 96) varcharLen = '255';
  else if (maxLen > 48) varcharLen = '128';

  return {
    name: colName,
    type: 'VARCHAR',
    length: varcharLen,
    nullable,
    primaryKey: false,
    autoIncrement: false,
    unsigned: false,
    comment: '',
  };
}

function adaptInferredColumnForDialect(
  col: Omit<ColumnDef, 'key'>,
  dialect: SqlDialect
): Omit<ColumnDef, 'key'> {
  if (dialect === 'mysql') return col;
  const upper = col.type.toUpperCase();

  if (dialect === 'postgres') {
    let type = upper;
    let length = col.length ?? '';
    let defaultValue = col.defaultValue;
    if (col.autoIncrement && (upper === 'BIGINT' || upper === 'INT')) {
      type = upper === 'BIGINT' ? 'BIGSERIAL' : 'SERIAL';
      length = '';
    } else if (upper === 'TINYINT' && length === '1') {
      type = 'BOOLEAN';
      length = '';
      defaultValue = defaultValue === '0' ? 'false' : defaultValue === '1' ? 'true' : defaultValue;
    } else if (upper === 'TINYINT') {
      type = 'SMALLINT';
      length = '';
    } else if (upper === 'INT') {
      type = 'INTEGER';
      length = '';
    } else if (upper === 'DECIMAL') {
      type = 'NUMERIC';
    } else if (upper === 'DATETIME') {
      type = 'TIMESTAMPTZ';
      length = '';
    } else if (upper === 'JSON') {
      type = 'JSONB';
      length = '';
    }
    return {
      ...col,
      type,
      length,
      defaultValue,
      unsigned: false,
      onUpdateCurrentTimestamp: false,
    };
  }

  // SQLite
  let type = 'TEXT';
  if (['BIGINT', 'INT', 'INTEGER', 'TINYINT', 'SMALLINT'].includes(upper)) {
    type = 'INTEGER';
  } else if (upper === 'DECIMAL' || upper === 'NUMERIC') {
    type = 'NUMERIC';
  } else if (upper === 'JSON') {
    type = 'JSON';
  }
  return {
    ...col,
    type,
    length: '',
    unsigned: false,
    onUpdateCurrentTimestamp: false,
  };
}

export function inferColumnsFromJson(
  jsonText: string,
  options: JsonInferOptions = {
    convertSnakeCase: true,
    ensurePrimaryKeyId: true,
    appendTimestamps: false,
  },
  dialect: SqlDialect = 'mysql'
): JsonInferResult {
  const parsed = JSON.parse(jsonText);
  const warnings: string[] = [];

  let objects: Record<string, unknown>[];
  if (Array.isArray(parsed)) {
    objects = parsed.filter(
      (item): item is Record<string, unknown> =>
        Boolean(item) && typeof item === 'object' && !Array.isArray(item)
    );
    if (objects.length === 0) {
      throw new Error('JSON 数组中未找到有效的对象记录');
    }
  } else if (parsed && typeof parsed === 'object') {
    objects = [parsed as Record<string, unknown>];
  } else {
    throw new Error('请输入合法的 JSON 对象或对象数组');
  }

  const keyOrder: string[] = [];
  const sampleMap = new Map<string, unknown[]>();
  for (const obj of objects.slice(0, 50)) {
    for (const [rawKey, val] of Object.entries(obj)) {
      if (!sampleMap.has(rawKey)) {
        keyOrder.push(rawKey);
        sampleMap.set(rawKey, []);
      }
      sampleMap.get(rawKey)!.push(val);
    }
  }

  const usedNames = new Set<string>();
  const columns: Omit<ColumnDef, 'key'>[] = [];

  for (const rawKey of keyOrder) {
    const colName = options.convertSnakeCase ? toSnakeCase(rawKey) : rawKey.trim();
    if (!colName || usedNames.has(colName)) {
      if (colName) warnings.push(`字段名 "${rawKey}" 转换后重复，已跳过`);
      continue;
    }
    usedNames.add(colName);
    columns.push(inferColumnFromSamples(colName, sampleMap.get(rawKey) ?? []));
  }

  if (options.ensurePrimaryKeyId && !columns.some((c) => c.primaryKey)) {
    if (!usedNames.has('id')) {
      columns.unshift({
        name: 'id',
        type: 'BIGINT',
        length: '',
        nullable: false,
        primaryKey: true,
        autoIncrement: true,
        unsigned: true,
        comment: '主键ID',
      });
      usedNames.add('id');
    }
  }

  if (options.appendTimestamps) {
    if (!usedNames.has('created_at')) {
      columns.push({
        name: 'created_at',
        type: 'DATETIME',
        nullable: false,
        primaryKey: false,
        autoIncrement: false,
        unsigned: false,
        defaultValue: 'CURRENT_TIMESTAMP',
        defaultExpression: true,
        comment: '创建时间',
      });
    }
    if (!usedNames.has('updated_at')) {
      columns.push({
        name: 'updated_at',
        type: 'DATETIME',
        nullable: false,
        primaryKey: false,
        autoIncrement: false,
        unsigned: false,
        defaultValue: 'CURRENT_TIMESTAMP',
        defaultExpression: true,
        onUpdateCurrentTimestamp: true,
        comment: '更新时间',
      });
    }
  }

  return {
    columns: columns.map((c) => adaptInferredColumnForDialect(c, dialect)),
    warnings,
  };
}

function mapMySqlTypeToLang(col: ColumnDef, lang: EntityCodeLang): string {
  const t = col.type.toUpperCase();
  const isBool = t === 'BIT' || t === 'BOOLEAN' || t === 'BOOL' || (t === 'TINYINT' && col.length === '1');
  const isBigInt = t === 'BIGINT' || t === 'BIGSERIAL';
  const isInt = ['INT', 'INTEGER', 'MEDIUMINT', 'SERIAL'].includes(t);
  const isSmallInt = ['SMALLINT', 'TINYINT', 'SMALLSERIAL'].includes(t);
  const isDecimal = ['DECIMAL', 'NUMERIC'].includes(t);
  const isFloat = ['FLOAT', 'DOUBLE', 'DOUBLE PRECISION', 'REAL'].includes(t);
  const isDateTime = ['DATETIME', 'TIMESTAMP', 'TIMESTAMPTZ'].includes(t);
  const isJson = t === 'JSON' || t === 'JSONB';

  if (lang === 'typescript') {
    if (isBool) return 'boolean';
    if (isInt || isSmallInt || isFloat) return 'number';
    if (isBigInt || isDecimal) return 'string';
    if (isJson) return 'Record<string, unknown>';
    return 'string';
  }

  if (lang === 'go') {
    if (isBool) return 'bool';
    if (isBigInt) return col.unsigned ? 'uint64' : 'int64';
    if (isInt) return col.unsigned ? 'uint32' : 'int32';
    if (isSmallInt) return col.unsigned ? 'uint8' : 'int8';
    if (isFloat || isDecimal) return 'float64';
    if (isDateTime || t === 'DATE') return 'time.Time';
    if (isJson) return 'json.RawMessage';
    return 'string';
  }

  if (lang === 'java') {
    if (isBool) return 'Boolean';
    if (isBigInt) return 'Long';
    if (isInt || isSmallInt) return 'Integer';
    if (isDecimal) return 'BigDecimal';
    if (t === 'DOUBLE' || t === 'DOUBLE PRECISION') return 'Double';
    if (t === 'FLOAT' || t === 'REAL') return 'Float';
    if (t === 'DATE') return 'LocalDate';
    if (isDateTime) return 'LocalDateTime';
    return 'String';
  }

  // python (Pydantic v2)
  if (isBool) return 'bool';
  if (isBigInt || isInt || isSmallInt) return 'int';
  if (isDecimal) return 'Decimal';
  if (isFloat) return 'float';
  if (t === 'DATE') return 'date';
  if (isDateTime) return 'datetime';
  if (isJson) return 'dict[str, Any]';
  return 'str';
}

export function generateEntityCode(
  schema: TableSchema,
  lang: EntityCodeLang,
  opts: { camelCaseFields?: boolean; includeOrmTags?: boolean } = {
    camelCaseFields: true,
    includeOrmTags: true,
  }
): string {
  const className = toPascalCase(schema.name || 'Record');
  const cols = schema.columns.filter((c) => c.name.trim() !== '');

  if (lang === 'typescript') {
    const lines = [
      `/**`,
      ` * ${schema.comment || `${schema.database}.${schema.name}`}`,
      ` */`,
      `export interface ${className} {`,
    ];
    for (const col of cols) {
      const prop = opts.camelCaseFields ? toCamelCase(col.name) : col.name;
      const tsType = mapMySqlTypeToLang(col, 'typescript');
      if (col.comment) lines.push(`  /** ${col.comment} */`);
      lines.push(`  ${prop}${col.nullable ? '?' : ''}: ${tsType}${col.nullable ? ' | null' : ''};`);
    }
    lines.push('}');
    return lines.join('\n');
  }

  if (lang === 'go') {
    const needsTime = cols.some((c) =>
      ['DATETIME', 'TIMESTAMP', 'TIMESTAMPTZ', 'DATE'].includes(c.type.toUpperCase())
    );
    const needsJson = cols.some((c) => ['JSON', 'JSONB'].includes(c.type.toUpperCase()));
    const imports: string[] = [];
    if (needsJson) imports.push('\t"encoding/json"');
    if (needsTime) imports.push('\t"time"');

    const lines: string[] = ['package model', ''];
    if (imports.length > 0) {
      lines.push('import (', ...imports, ')', '');
    }
    lines.push(`// ${className} ${schema.comment || schema.name}`);
    lines.push(`type ${className} struct {`);
    for (const col of cols) {
      const fieldName = toPascalCase(col.name);
      const baseType = mapMySqlTypeToLang(col, 'go');
      const goType = col.nullable && baseType !== 'json.RawMessage' ? `*${baseType}` : baseType;
      const jsonKey = opts.camelCaseFields ? toCamelCase(col.name) : col.name;
      const tags = opts.includeOrmTags
        ? `\`json:"${jsonKey}" db:"${col.name}" gorm:"column:${col.name}${col.primaryKey ? ';primaryKey' : ''}"\``
        : `\`json:"${jsonKey}"\``;
      const comment = col.comment ? ` // ${col.comment}` : '';
      lines.push(`\t${fieldName} ${goType} ${tags}${comment}`);
    }
    lines.push('}', '', `func (${className}) TableName() string {`, `\treturn "${schema.name}"`, '}');
    return lines.join('\n');
  }

  if (lang === 'java') {
    const imports = new Set<string>(['import lombok.Data;']);
    for (const col of cols) {
      const jt = mapMySqlTypeToLang(col, 'java');
      if (jt === 'BigDecimal') imports.add('import java.math.BigDecimal;');
      if (jt === 'LocalDate') imports.add('import java.time.LocalDate;');
      if (jt === 'LocalDateTime') imports.add('import java.time.LocalDateTime;');
    }
    const lines = [
      ...Array.from(imports).sort(),
      '',
      '/**',
      ` * ${schema.comment || schema.name}`,
      ` * Table: ${schema.database}.${schema.name}`,
      ' */',
      '@Data',
      `public class ${className} {`,
    ];
    for (const col of cols) {
      const fieldName = opts.camelCaseFields ? toCamelCase(col.name) : col.name;
      const jt = mapMySqlTypeToLang(col, 'java');
      if (col.comment) lines.push(`    /** ${col.comment} */`);
      lines.push(`    private ${jt} ${fieldName};`);
    }
    lines.push('}');
    return lines.join('\n');
  }

  // python (Pydantic v2)
  const pyImports = new Set<string>(['from pydantic import BaseModel, Field']);
  const typingImports = new Set<string>();
  for (const col of cols) {
    const pt = mapMySqlTypeToLang(col, 'python');
    if (col.nullable) typingImports.add('Optional');
    if (pt.includes('Any')) typingImports.add('Any');
    if (pt === 'Decimal') pyImports.add('from decimal import Decimal');
    if (pt === 'date') pyImports.add('from datetime import date');
    if (pt === 'datetime') pyImports.add('from datetime import datetime');
  }
  if (typingImports.size > 0) {
    pyImports.add(`from typing import ${Array.from(typingImports).sort().join(', ')}`);
  }

  const lines = [
    ...Array.from(pyImports),
    '',
    '',
    `class ${className}(BaseModel):`,
    `    """${schema.comment || `${schema.database}.${schema.name}`}"""`,
    '',
  ];
  for (const col of cols) {
    const fieldName = opts.camelCaseFields ? toCamelCase(col.name) : col.name;
    const pt = mapMySqlTypeToLang(col, 'python');
    const ann = col.nullable ? `Optional[${pt}]` : pt;
    const desc = col.comment ? `description="${col.comment.replace(/"/g, '\\"')}"` : '';
    const defaultPart = col.nullable ? `default=None${desc ? `, ${desc}` : ''}` : desc;
    lines.push(
      defaultPart ? `    ${fieldName}: ${ann} = Field(${defaultPart})` : `    ${fieldName}: ${ann}`
    );
  }
  return lines.join('\n');
}

/**
 * Parses CSV (RFC-4180, supports quoted commas & newlines & UTF-8 BOM) or JSON array/object.
 */
export function parseImportData(
  text: string,
  format: 'json' | 'csv'
): { headers: string[]; rows: Record<string, unknown>[] } {
  const cleaned = text.replace(/^\uFEFF/, '').trim();
  if (!cleaned) {
    throw new Error('导入内容不能为空');
  }

  if (format === 'json') {
    const parsed = JSON.parse(cleaned);
    const list: unknown[] = Array.isArray(parsed) ? parsed : [parsed];
    const rows = list.filter(
      (item): item is Record<string, unknown> =>
        Boolean(item) && typeof item === 'object' && !Array.isArray(item)
    );
    if (rows.length === 0) {
      throw new Error('JSON 中没有有效的对象记录');
    }
    const headerSet = new Set<string>();
    for (const r of rows) {
      Object.keys(r).forEach((k) => headerSet.add(k));
    }
    return { headers: Array.from(headerSet), rows };
  }

  // RFC-4180 CSV parser
  const records: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < cleaned.length; i++) {
    const ch = cleaned[i];
    if (inQuotes) {
      if (ch === '"') {
        if (cleaned[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\r') {
      if (cleaned[i + 1] === '\n') i += 1;
      row.push(field);
      records.push(row);
      row = [];
      field = '';
    } else if (ch === '\n') {
      row.push(field);
      records.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }
  row.push(field);
  records.push(row);

  if (records.length < 2) {
    throw new Error('CSV 至少需要包含 1 行表头和 1 行数据');
  }

  const headers = records[0].map((h) => h.trim()).filter(Boolean);
  if (headers.length === 0) {
    throw new Error('CSV 第一行表头不能为空');
  }

  const rows: Record<string, unknown>[] = [];
  for (let i = 1; i < records.length; i++) {
    const cells = records[i];
    if (cells.length === 1 && cells[0].trim() === '') continue;
    const obj: Record<string, unknown> = {};
    headers.forEach((h, idx) => {
      const val = cells[idx];
      obj[h] = val === undefined || val === '' ? null : val;
    });
    rows.push(obj);
  }

  return { headers, rows };
}
