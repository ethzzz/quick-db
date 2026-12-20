import React, { useEffect, useMemo, useState } from 'react';
import {
  Alert,
  Button,
  Col,
  Empty,
  Input,
  InputNumber,
  Row,
  Select,
  Space,
  Switch,
  Table,
  Tag,
  Typography,
  message,
} from 'antd';
import {
  DatabaseOutlined,
  ExperimentOutlined,
  EyeOutlined,
  PlayCircleOutlined,
  ReloadOutlined,
} from '@ant-design/icons';
import type { MockFieldRule, MockRuleType } from '@shared/types';
import { MOCK_RULE_OPTIONS } from '@shared/templates';
import {
  buildBatchInsertSqlChunks,
  generateMockRows,
  inferMockRule,
} from '@shared/mockGenerator';
import { toSqlDialect } from '@shared/sqlBuilder';
import { getApi, unwrap } from '@renderer/api/client';
import { useAppStore } from '@renderer/store/useAppStore';
import { SqlPreviewModal } from './SqlPreviewModal';

const QUICK_COUNTS = [10, 50, 100, 500, 1000];

export const MockDataGenerator: React.FC = () => {
  const {
    connections,
    activeConnectionId,
    activeDatabase,
    activeTable,
    activeTableSchema,
    refreshTables,
    refreshHistory,
    setActiveTab,
    bumpDataRefresh,
  } = useAppStore();

  const activeConn = connections.find((c) => c.id === activeConnectionId);
  const dialect = toSqlDialect(activeConn?.type);
  const [rules, setRules] = useState<MockFieldRule[]>([]);
  const [rowCount, setRowCount] = useState<number>(50);
  const [chunkSize, setChunkSize] = useState<number>(200);
  const [previewRows, setPreviewRows] = useState<Record<string, unknown>[]>([]);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [lastResult, setLastResult] = useState<{
    insertedRows: number;
    durationMs: number;
    chunkCount: number;
  } | null>(null);

  useEffect(() => {
    if (!activeTableSchema) {
      setRules([]);
      setPreviewRows([]);
      setLastResult(null);
      return;
    }
    const inferred = activeTableSchema.columns.map(inferMockRule);
    setRules(inferred);
    setPreviewRows(generateMockRows(activeTableSchema.columns, inferred, 5));
    setLastResult(null);
  }, [activeTableSchema]);

  const sampleSql = useMemo(() => {
    if (!activeDatabase || !activeTable || !activeTableSchema || previewRows.length === 0) {
      return '-- 请至少启用一个字段规则以生成插入语句';
    }
    const sql =
      buildBatchInsertSqlChunks(
        activeDatabase,
        activeTable,
        activeTableSchema.columns,
        previewRows.slice(0, 3),
        3,
        dialect
      )[0] ?? '';
    return `${sql}\n\n-- 实际执行将按上述规则实时生成 ${rowCount} 条数据，按每批 ${chunkSize} 条在单个事务内写入（失败自动回滚）。`;
  }, [activeDatabase, activeTable, activeTableSchema, previewRows, rowCount, chunkSize, dialect]);

  if (!activeConnectionId || !activeDatabase || !activeTable || !activeTableSchema) {
    return (
      <div className="card-panel">
        <Empty description="请先在左侧选择一张数据表，即可智能识别字段并一键批量造测试数据" />
      </div>
    );
  }

  const updateRule = (columnName: string, patch: Partial<MockFieldRule>) => {
    setRules((prev) =>
      prev.map((r) => (r.columnName === columnName ? { ...r, ...patch } : r))
    );
  };

  const regeneratePreview = () => {
    const rows = generateMockRows(activeTableSchema.columns, rules, 5);
    setPreviewRows(rows);
  };

  const resetSmartInfer = () => {
    const inferred = activeTableSchema.columns.map(inferMockRule);
    setRules(inferred);
    setPreviewRows(generateMockRows(activeTableSchema.columns, inferred, 5));
    message.success('已按字段名与数据类型重新智能匹配规则');
  };

  const handleExecuteBatch = async () => {
    setSubmitting(true);
    try {
      const res = await unwrap(
        getApi().mysql.batchMockInsert({
          connectionId: activeConnectionId,
          database: activeDatabase,
          table: activeTable,
          rowCount,
          chunkSize,
          rules,
        })
      );
      setLastResult({
        insertedRows: res.insertedRows,
        durationMs: res.durationMs,
        chunkCount: res.chunkCount,
      });
      setConfirmOpen(false);
      message.success(`成功批量写入 ${res.insertedRows} 条测试数据（耗时 ${res.durationMs}ms）`);
      bumpDataRefresh();
      await refreshTables();
      await refreshHistory();
    } catch (err) {
      message.error(err instanceof Error ? err.message : '批量造数失败，已自动回滚事务');
    } finally {
      setSubmitting(false);
    }
  };

  const colMetaMap = new Map(activeTableSchema.columns.map((c) => [c.name, c]));
  const enabledCount = rules.filter((r) => r.enabled && r.ruleType !== 'skip').length;

  const groupedOptions = Object.entries(
    MOCK_RULE_OPTIONS.reduce<Record<string, typeof MOCK_RULE_OPTIONS>>((acc, item) => {
      acc[item.category] = acc[item.category] || [];
      acc[item.category].push(item);
      return acc;
    }, {})
  ).map(([label, items]) => ({
    label,
    options: items.map((i) => ({ value: i.value, label: i.label })),
  }));

  const renderRuleParams = (rule: MockFieldRule) => {
    if (!rule.enabled || rule.ruleType === 'skip' || rule.ruleType === 'null_value') {
      return <Typography.Text type="secondary">无需配置参数</Typography.Text>;
    }

    switch (rule.ruleType) {
      case 'int_range':
        return (
          <Space size={6}>
            <span>最小</span>
            <InputNumber
              size="small"
              style={{ width: 84 }}
              value={rule.min ?? 1}
              onChange={(v) => updateRule(rule.columnName, { min: v ?? 0 })}
            />
            <span>最大</span>
            <InputNumber
              size="small"
              style={{ width: 92 }}
              value={rule.max ?? 1000}
              onChange={(v) => updateRule(rule.columnName, { max: v ?? 1000 })}
            />
          </Space>
        );
      case 'decimal_range':
        return (
          <Space size={6}>
            <span>最小</span>
            <InputNumber
              size="small"
              style={{ width: 76 }}
              value={rule.min ?? 0}
              onChange={(v) => updateRule(rule.columnName, { min: v ?? 0 })}
            />
            <span>最大</span>
            <InputNumber
              size="small"
              style={{ width: 84 }}
              value={rule.max ?? 1000}
              onChange={(v) => updateRule(rule.columnName, { max: v ?? 1000 })}
            />
            <span>小数位</span>
            <InputNumber
              size="small"
              min={0}
              max={6}
              style={{ width: 56 }}
              value={rule.decimals ?? 2}
              onChange={(v) => updateRule(rule.columnName, { decimals: v ?? 2 })}
            />
          </Space>
        );
      case 'sequence':
        return (
          <Space size={6}>
            <Input
              size="small"
              style={{ width: 90 }}
              placeholder="前缀如 ORD_"
              value={rule.prefix ?? ''}
              onChange={(e) => updateRule(rule.columnName, { prefix: e.target.value })}
            />
            <span>起始</span>
            <InputNumber
              size="small"
              style={{ width: 84 }}
              value={rule.min ?? 1}
              onChange={(v) => updateRule(rule.columnName, { min: v ?? 1 })}
            />
            <span>步长</span>
            <InputNumber
              size="small"
              style={{ width: 62 }}
              value={rule.step ?? 1}
              onChange={(v) => updateRule(rule.columnName, { step: v ?? 1 })}
            />
          </Space>
        );
      case 'enum_pick':
        return (
          <Select
            mode="tags"
            size="small"
            style={{ width: '100%', minWidth: 200 }}
            placeholder="输入候选值后回车，如 0, 1, 2"
            value={rule.options ?? []}
            onChange={(vals) => updateRule(rule.columnName, { options: vals })}
          />
        );
      case 'fixed':
        return (
          <Input
            size="small"
            placeholder="输入固定写入值"
            value={rule.fixedValue ?? ''}
            onChange={(e) => updateRule(rule.columnName, { fixedValue: e.target.value })}
          />
        );
      case 'date_range':
      case 'datetime_range':
        return (
          <Space size={6}>
            <Input
              size="small"
              style={{ width: 112 }}
              placeholder="2026-01-01"
              value={rule.startDate ?? '2026-01-01'}
              onChange={(e) => updateRule(rule.columnName, { startDate: e.target.value })}
            />
            <span>至</span>
            <Input
              size="small"
              style={{ width: 112 }}
              placeholder="2026-12-31"
              value={rule.endDate ?? '2026-12-31'}
              onChange={(e) => updateRule(rule.columnName, { endDate: e.target.value })}
            />
          </Space>
        );
      default:
        return <Typography.Text type="secondary">自动生成逼真测试值</Typography.Text>;
    }
  };

  return (
    <Space direction="vertical" style={{ width: '100%' }} size={12}>
      {/* Top Action Bar */}
      <div className="card-panel">
        <Row gutter={16} align="middle" justify="space-between">
          <Col>
            <Space size={10} wrap>
              <Tag color="purple" icon={<ExperimentOutlined />} style={{ fontSize: 13 }}>
                智能批量造测试数据
              </Tag>
              <Typography.Text strong>
                {activeDatabase}.{activeTable}
              </Typography.Text>
              <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                已启用 {enabledCount} / {rules.length} 个字段
              </Typography.Text>
            </Space>
          </Col>

          <Col>
            <Space wrap>
              <Button icon={<ReloadOutlined />} onClick={resetSmartInfer}>
                重新智能推断
              </Button>
              <Button icon={<EyeOutlined />} onClick={regeneratePreview}>
                刷新样本预览
              </Button>
              <Button
                type="primary"
                icon={<PlayCircleOutlined />}
                disabled={enabledCount === 0}
                onClick={() => {
                  regeneratePreview();
                  setConfirmOpen(true);
                }}
              >
                提交批量写入 ({rowCount} 条)
              </Button>
            </Space>
          </Col>
        </Row>

        <div
          style={{
            marginTop: 14,
            paddingTop: 12,
            borderTop: '1px solid var(--border-subtle)',
            display: 'flex',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: 16,
          }}
        >
          <Space>
            <Typography.Text strong style={{ fontSize: 13 }}>
              生成条数：
            </Typography.Text>
            {QUICK_COUNTS.map((n) => (
              <Button
                key={n}
                size="small"
                type={rowCount === n ? 'primary' : 'default'}
                onClick={() => setRowCount(n)}
              >
                {n} 条
              </Button>
            ))}
            <InputNumber
              size="small"
              min={1}
              max={50000}
              style={{ width: 96 }}
              value={rowCount}
              onChange={(v) => setRowCount(v ?? 10)}
              addonAfter="条"
            />
          </Space>

          <Space>
            <Typography.Text type="secondary" style={{ fontSize: 12 }}>
              单批写入大小：
            </Typography.Text>
            <InputNumber
              size="small"
              min={10}
              max={1000}
              style={{ width: 84 }}
              value={chunkSize}
              onChange={(v) => setChunkSize(v ?? 200)}
            />
          </Space>
        </div>

        {lastResult && (
          <Alert
            style={{ marginTop: 12 }}
            type="success"
            showIcon
            message={`上次批量造数成功：共写入 ${lastResult.insertedRows} 条（分 ${lastResult.chunkCount} 批事务提交，耗时 ${lastResult.durationMs}ms）`}
            action={
              <Button
                size="small"
                type="primary"
                ghost
                icon={<DatabaseOutlined />}
                onClick={() => setActiveTab('data')}
              >
                去数据浏览查看
              </Button>
            }
          />
        )}
      </div>

      {/* Field Rules Table */}
      <div className="card-panel">
        <Typography.Text strong style={{ display: 'block', marginBottom: 10 }}>
          字段生成规则配置（已根据字段名与类型自动匹配，可直接点选调整）
        </Typography.Text>
        <Table<MockFieldRule>
          rowKey="columnName"
          size="small"
          pagination={false}
          scroll={{ x: 960 }}
          dataSource={rules}
          columns={[
            {
              title: '启用',
              width: 66,
              align: 'center',
              render: (_, rule) => (
                <Switch
                  size="small"
                  checked={rule.enabled && rule.ruleType !== 'skip'}
                  onChange={(checked) =>
                    updateRule(rule.columnName, {
                      enabled: checked,
                      ruleType:
                        checked && rule.ruleType === 'skip'
                          ? 'text_sentence'
                          : checked
                            ? rule.ruleType
                            : 'skip',
                    })
                  }
                />
              ),
            },
            {
              title: '字段名',
              width: 170,
              render: (_, rule) => {
                const col = colMetaMap.get(rule.columnName);
                return (
                  <div>
                    <Space size={4}>
                      <Typography.Text strong>{rule.columnName}</Typography.Text>
                      {col?.primaryKey && <Tag color="gold">PK</Tag>}
                      {col?.autoIncrement && <Tag color="blue">AI</Tag>}
                    </Space>
                    {col?.comment && (
                      <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>{col.comment}</div>
                    )}
                  </div>
                );
              },
            },
            {
              title: 'MySQL 类型',
              width: 130,
              render: (_, rule) => {
                const col = colMetaMap.get(rule.columnName);
                return (
                  <Tag style={{ fontFamily: 'monospace' }}>
                    {col ? `${col.type}${col.length ? `(${col.length})` : ''}` : '-'}
                  </Tag>
                );
              },
            },
            {
              title: '生成规则',
              width: 220,
              render: (_, rule) => (
                <Select<MockRuleType>
                  size="small"
                  style={{ width: '100%' }}
                  value={rule.ruleType}
                  options={groupedOptions}
                  onChange={(val) =>
                    updateRule(rule.columnName, {
                      ruleType: val,
                      enabled: val !== 'skip',
                    })
                  }
                />
              ),
            },
            {
              title: '规则参数',
              render: (_, rule) => renderRuleParams(rule),
            },
            {
              title: '空值率%',
              width: 90,
              render: (_, rule) => {
                const col = colMetaMap.get(rule.columnName);
                if (!col?.nullable || !rule.enabled || rule.ruleType === 'skip') {
                  return <Typography.Text type="secondary">-</Typography.Text>;
                }
                return (
                  <InputNumber
                    size="small"
                    min={0}
                    max={100}
                    style={{ width: 66 }}
                    value={rule.nullRate ?? 0}
                    onChange={(v) => updateRule(rule.columnName, { nullRate: v ?? 0 })}
                  />
                );
              },
            },
          ]}
        />
      </div>

      {/* Live Preview Table */}
      <div className="card-panel">
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            marginBottom: 8,
          }}
        >
          <Typography.Text strong>实时样本数据预览（前 5 条）</Typography.Text>
          <Button size="small" icon={<ReloadOutlined />} onClick={regeneratePreview}>
            换一批预览
          </Button>
        </div>

        <Table
          size="small"
          pagination={false}
          scroll={{ x: 'max-content' }}
          rowKey={(_, idx) => String(idx)}
          dataSource={previewRows}
          columns={
            previewRows.length > 0
              ? Object.keys(previewRows[0]).map((colName) => ({
                  title: colName,
                  dataIndex: colName,
                  key: colName,
                  ellipsis: true,
                  render: (val: unknown) =>
                    val === null || val === undefined ? (
                      <span className="null-pill">NULL</span>
                    ) : (
                      String(val)
                    ),
                }))
              : []
          }
        />
      </div>

      <SqlPreviewModal
        open={confirmOpen}
        title={`确认批量写入 ${rowCount} 条测试数据`}
        sql={sampleSql}
        env={activeConn?.env}
        confirmText={`确认事务写入 ${rowCount} 条`}
        loading={submitting}
        onCancel={() => setConfirmOpen(false)}
        onConfirm={handleExecuteBatch}
      />
    </Space>
  );
};
