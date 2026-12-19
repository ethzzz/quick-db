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
