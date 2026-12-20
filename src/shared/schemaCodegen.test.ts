import { describe, expect, it } from 'vitest';
import {
  generateEntityCode,
  inferColumnsFromJson,
  parseImportData,
} from './schemaCodegen';
import type { TableSchema } from './types';

describe('schemaCodegen', () => {
  it('infers MySQL columns from camelCase JSON payload', () => {
    const sample = JSON.stringify({
      orderNo: 'ORD20260001',
      totalAmount: 199.5,
      isPaid: true,
      payTime: '2026-12-18 12:30:00',
      extraMeta: { channel: 'app' },
    });
    const res = inferColumnsFromJson(sample, {
      convertSnakeCase: true,
      ensurePrimaryKeyId: true,
      appendTimestamps: true,
    });

    const byName = Object.fromEntries(res.columns.map((c) => [c.name, c]));
    expect(byName.id.primaryKey).toBe(true);
    expect(byName.order_no.type).toBe('VARCHAR');
    expect(byName.total_amount.type).toBe('DECIMAL');
    expect(byName.is_paid.type).toBe('TINYINT');
    expect(byName.pay_time.type).toBe('DATETIME');
    expect(byName.extra_meta.type).toBe('JSON');
    expect(byName.created_at.defaultValue).toBe('CURRENT_TIMESTAMP');

    // PostgreSQL dialect adaptation
    const pgRes = inferColumnsFromJson(
      sample,
      { convertSnakeCase: true, ensurePrimaryKeyId: true, appendTimestamps: true },
      'postgres'
    );
    const pgByName = Object.fromEntries(pgRes.columns.map((c) => [c.name, c]));
    expect(pgByName.id.type).toBe('BIGSERIAL');
    expect(pgByName.total_amount.type).toBe('NUMERIC');
    expect(pgByName.is_paid.type).toBe('BOOLEAN');
    expect(pgByName.is_paid.defaultValue).toBe('false');
    expect(pgByName.pay_time.type).toBe('TIMESTAMPTZ');
    expect(pgByName.extra_meta.type).toBe('JSONB');

    // SQLite dialect adaptation
    const sqliteRes = inferColumnsFromJson(
      sample,
      { convertSnakeCase: true, ensurePrimaryKeyId: true, appendTimestamps: true },
      'sqlite'
    );
    const sqByName = Object.fromEntries(sqliteRes.columns.map((c) => [c.name, c]));
    expect(sqByName.id.type).toBe('INTEGER');
    expect(sqByName.order_no.type).toBe('TEXT');
    expect(sqByName.total_amount.type).toBe('NUMERIC');
    expect(sqByName.is_paid.type).toBe('INTEGER');
    expect(sqByName.extra_meta.type).toBe('JSON');
  });

  it('generates TypeScript, Go, Java, and Python entity code from TableSchema', () => {
    const schema: TableSchema = {
      database: 'app',
      name: 'biz_order',
      engine: 'InnoDB',
      charset: 'utf8mb4',
      comment: '业务订单',
      columns: [
        {
          key: '1',
          name: 'id',
          type: 'BIGINT',
          nullable: false,
          primaryKey: true,
          autoIncrement: true,
          unsigned: true,
          comment: '订单ID',
        },
        {
          key: '2',
          name: 'total_amount',
          type: 'DECIMAL',
          length: '12,2',
          nullable: false,
          primaryKey: false,
          autoIncrement: false,
          unsigned: false,
          comment: '总金额',
        },
        {
          key: '3',
          name: 'remark',
          type: 'VARCHAR',
          length: '255',
          nullable: true,
          primaryKey: false,
          autoIncrement: false,
          unsigned: false,
        },
      ],
      indexes: [],
    };

    const ts = generateEntityCode(schema, 'typescript');
    expect(ts).toContain('export interface BizOrder');
    expect(ts).toContain('remark?: string | null;');

    const go = generateEntityCode(schema, 'go');
    expect(go).toContain('type BizOrder struct');
    expect(go).toContain('gorm:"column:id;primaryKey"');

    const java = generateEntityCode(schema, 'java');
    expect(java).toContain('import java.math.BigDecimal;');
    expect(java).toContain('private BigDecimal totalAmount;');

    const py = generateEntityCode(schema, 'python');
    expect(py).toContain('class BizOrder(BaseModel):');
    expect(py).toContain('remark: Optional[str] = Field(default=None)');
  });

  it('maps PostgreSQL-specific types (BIGSERIAL, TIMESTAMPTZ, JSONB, BOOLEAN) across languages', () => {
    const pgSchema: TableSchema = {
      database: 'app_pg',
      name: 'audit_event',
      engine: 'public',
      charset: 'UTF8',
      comment: '审计事件',
      columns: [
        {
          key: '1',
          name: 'id',
          type: 'BIGSERIAL',
          nullable: false,
          primaryKey: true,
          autoIncrement: true,
          unsigned: false,
        },
        {
          key: '2',
          name: 'is_ok',
          type: 'BOOLEAN',
          nullable: false,
          primaryKey: false,
          autoIncrement: false,
          unsigned: false,
        },
        {
          key: '3',
          name: 'payload',
          type: 'JSONB',
          nullable: true,
          primaryKey: false,
          autoIncrement: false,
          unsigned: false,
        },
        {
          key: '4',
          name: 'created_at',
          type: 'TIMESTAMPTZ',
          nullable: false,
          primaryKey: false,
          autoIncrement: false,
          unsigned: false,
        },
      ],
      indexes: [],
    };

    const ts = generateEntityCode(pgSchema, 'typescript');
    expect(ts).toContain('isOk: boolean;');
    expect(ts).toContain('payload?: Record<string, unknown> | null;');

    const go = generateEntityCode(pgSchema, 'go');
    expect(go).toContain('"encoding/json"');
    expect(go).toContain('"time"');
    expect(go).toContain('Id int64');
    expect(go).toContain('Payload json.RawMessage');

    const java = generateEntityCode(pgSchema, 'java');
    expect(java).toContain('private Long id;');
    expect(java).toContain('private Boolean isOk;');
    expect(java).toContain('private LocalDateTime createdAt;');

    const py = generateEntityCode(pgSchema, 'python');
    expect(py).toContain('id: int');
    expect(py).toContain('isOk: bool');
    expect(py).toContain('payload: Optional[dict[str, Any]]');
    expect(py).toContain('createdAt: datetime');
  });

  it('parses RFC-4180 CSV and JSON import payloads', () => {
    const csv = '\uFEFFname,note\r\n"Alice","hello, ""world"""\r\nBob,\r\n';
    const parsedCsv = parseImportData(csv, 'csv');
    expect(parsedCsv.headers).toEqual(['name', 'note']);
    expect(parsedCsv.rows).toEqual([
      { name: 'Alice', note: 'hello, "world"' },
      { name: 'Bob', note: null },
    ]);

    const parsedJson = parseImportData('[{"a":1},{"a":2,"b":"x"}]', 'json');
    expect(parsedJson.headers).toEqual(['a', 'b']);
    expect(parsedJson.rows).toHaveLength(2);
  });
});
