import React, { useMemo, useState } from 'react';
import {
  Alert,
  Button,
  Col,
  Empty,
  Input,
  InputNumber,
  Radio,
  Row,
  Select,
  Space,
  Table,
  Tag,
  Typography,
  message,
} from 'antd';
import {
  DeleteOutlined,
  ExperimentOutlined,
  EyeOutlined,
  KeyOutlined,
  PlayCircleOutlined,
  PlusOutlined,
  ReloadOutlined,
} from '@ant-design/icons';
import type { RedisBatchMockRequest, RedisMockValueTemplate } from '@shared/types';
import {
  buildRedisSetCommandPreview,
  formatTtl,
  generateRedisMockEntries,
} from '@shared/redisHelpers';
import { getApi, unwrap } from '@renderer/api/client';
import { useAppStore } from '@renderer/store/useAppStore';
import { SqlPreviewModal } from './SqlPreviewModal';

const QUICK_COUNTS = [10, 50, 100, 500, 1000];

type HashFieldRule = NonNullable<RedisBatchMockRequest['hashFields']>[number];

export const RedisMockGenerator: React.FC = () => {
  const {
    connections,
    activeConnectionId,
    activeRedisDb,
    refreshRedisDbs,
    refreshRedisKeys,
    refreshHistory,
    setActiveTab,
    setRedisPattern,
  } = useAppStore();

  const activeConn = connections.find((c) => c.id === activeConnectionId);

  const [keyPrefix, setKeyPrefix] = useState('test:user:');
  const [keyPattern, setKeyPattern] = useState<'seq' | 'uuid'>('seq');
  const [startSeq, setStartSeq] = useState(1001);
  const [type, setType] = useState<'string' | 'hash' | 'list' | 'set' | 'zset'>('string');
  const [count, setCount] = useState(50);
  const [valueTemplate, setValueTemplate] = useState<RedisMockValueTemplate>('json_user');
  const [customValue, setCustomValue] = useState('');
  const [collectionSize, setCollectionSize] = useState(5);
  const [scoreMin, setScoreMin] = useState(0);
  const [scoreMax, setScoreMax] = useState(1000);
  const [ttlMode, setTtlMode] = useState<'none' | 'fixed' | 'random'>('random');
  const [ttlFixed, setTtlFixed] = useState(3600);
  const [ttlMin, setTtlMin] = useState(300);
  const [ttlMax, setTtlMax] = useState(3600);
  const [hashFields, setHashFields] = useState<HashFieldRule[]>([
    { field: 'name', rule: 'cn_name' },
    { field: 'phone', rule: 'phone' },
    { field: 'email', rule: 'email' },
    { field: 'status', rule: 'status' },
  ]);

  const [previewTick, setPreviewTick] = useState(0);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [lastResult, setLastResult] = useState<{
    createdKeys: number;
    durationMs: number;
  } | null>(null);

  const configBody: Omit<RedisBatchMockRequest, 'connectionId' | 'db'> = useMemo(
    () => ({
      keyPrefix,
      keyPattern,
      startSeq,
      type,
      count,
      valueTemplate,
      customValue,
      collectionSize,
      scoreMin,
      scoreMax,
      hashFields,
      ttlMode,
      ttlFixed,
      ttlMin,
      ttlMax,
    }),
    [
      keyPrefix,
      keyPattern,
      startSeq,
      type,
      count,
      valueTemplate,
      customValue,
      collectionSize,
      scoreMin,
      scoreMax,
      hashFields,
      ttlMode,
      ttlFixed,
      ttlMin,
      ttlMax,
    ]
  );

  const previewEntries = useMemo(() => {
    void previewTick;
    return generateRedisMockEntries(configBody, Math.min(5, count));
  }, [configBody, count, previewTick]);

  const sampleCommand = useMemo(() => {
    const first = previewEntries[0];
    if (!first) return '# 暂无预览命令';
    const cmd = buildRedisSetCommandPreview({
      db: activeRedisDb,
      key: first.key,
      type: first.type,
      ttl: first.ttl > 0 ? first.ttl : undefined,
      overwrite: true,
      stringValue: first.stringValue,
      hashValue: first.hashValue,
      listValue: first.listValue,
      setValue: first.setValue,
      zsetValue: first.zsetValue,
    });
    return `${cmd}\n\n# 实际执行将通过 Pipeline 高速批量写入 ${count} 个 ${type.toUpperCase()} 测试 Key 到 DB ${activeRedisDb}`;
  }, [previewEntries, activeRedisDb, count, type]);

  if (!activeConnectionId) {
    return (
      <div className="card-panel">
        <Empty description="请先在左侧选择 Redis 连接" />
      </div>
    );
  }

  const handleSubmitBatch = async () => {
    setSubmitting(true);
    try {
      const res = await unwrap(
        getApi().redis.batchMockKeys({
          connectionId: activeConnectionId,
          db: activeRedisDb,
          ...configBody,
        })
      );
      setLastResult({ createdKeys: res.createdKeys, durationMs: res.durationMs });
      setConfirmOpen(false);
      message.success(`成功写入 ${res.createdKeys} 个测试 Key（耗时 ${res.durationMs}ms）`);
      await refreshRedisDbs();
      await refreshRedisKeys();
      await refreshHistory();
    } catch (err) {
      message.error(err instanceof Error ? err.message : '批量造数失败');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Space direction="vertical" style={{ width: '100%' }} size={12}>
      {/* Header */}
      <div className="card-panel">
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: 10,
          }}
        >
          <Space>
            <Tag color="purple" icon={<ExperimentOutlined />} style={{ fontSize: 13 }}>
              Redis 智能批量造测试 Key
            </Tag>
            <Typography.Text strong>目标逻辑库：DB {activeRedisDb}</Typography.Text>
          </Space>

          <Space>
            <Button icon={<EyeOutlined />} onClick={() => setPreviewTick((t) => t + 1)}>
              刷新样本预览
            </Button>
            <Button
              type="primary"
              icon={<PlayCircleOutlined />}
              onClick={() => setConfirmOpen(true)}
            >
              提交批量写入 ({count} 个 Key)
            </Button>
          </Space>
        </div>

        {lastResult && (
          <Alert
            style={{ marginTop: 12 }}
            type="success"
            showIcon
            message={`批量造数完成：已通过 Pipeline 写入 ${lastResult.createdKeys} 个 Key（耗时 ${lastResult.durationMs}ms）`}
            action={
              <Button
                size="small"
                type="primary"
                ghost
                icon={<KeyOutlined />}
                onClick={() => {
                  const p = `${keyPrefix.trim()}*`;
                  setRedisPattern(p);
                  void refreshRedisKeys({ pattern: p });
                  setActiveTab('redis-keys');
                }}
              >
                按前缀查看这些 Key
              </Button>
            }
          />
        )}
      </div>

      {/* Form Config Card */}
      <div className="card-panel">
        <Row gutter={[16, 14]}>
          <Col xs={24} md={12}>
            <Typography.Text strong style={{ display: 'block', marginBottom: 6 }}>
              1. 数据类型
            </Typography.Text>
            <Radio.Group
              optionType="button"
              buttonStyle="solid"
              value={type}
              onChange={(e) => setType(e.target.value)}
            >
              <Radio.Button value="string">STRING</Radio.Button>
              <Radio.Button value="hash">HASH</Radio.Button>
              <Radio.Button value="list">LIST</Radio.Button>
              <Radio.Button value="set">SET</Radio.Button>
              <Radio.Button value="zset">ZSET</Radio.Button>
            </Radio.Group>
          </Col>

          <Col xs={24} md={12}>
            <Typography.Text strong style={{ display: 'block', marginBottom: 6 }}>
              2. 生成数量
            </Typography.Text>
            <Space wrap>
              {QUICK_COUNTS.map((n) => (
                <Button
                  key={n}
                  size="small"
                  type={count === n ? 'primary' : 'default'}
                  onClick={() => setCount(n)}
                >
                  {n} 个
                </Button>
              ))}
              <InputNumber
                size="small"
                min={1}
                max={20000}
                style={{ width: 98 }}
                value={count}
                onChange={(v) => setCount(v ?? 10)}
                addonAfter="个"
              />
            </Space>
          </Col>

          <Col xs={24} md={12}>
            <Typography.Text strong style={{ display: 'block', marginBottom: 6 }}>
              3. Key 命名规则
            </Typography.Text>
            <Space wrap>
              <Input
                style={{ width: 180 }}
                placeholder="前缀如 test:user:"
                value={keyPrefix}
                onChange={(e) => setKeyPrefix(e.target.value)}
              />
              <Select
                style={{ width: 130 }}
                value={keyPattern}
                onChange={setKeyPattern}
                options={[
                  { value: 'seq', label: '递增序号后缀' },
                  { value: 'uuid', label: '随机 UUID 后缀' },
                ]}
              />
              {keyPattern === 'seq' && (
                <InputNumber
                  style={{ width: 110 }}
                  value={startSeq}
                  onChange={(v) => setStartSeq(v ?? 1)}
                  addonBefore="起"
                />
              )}
            </Space>
          </Col>

          <Col xs={24} md={12}>
            <Typography.Text strong style={{ display: 'block', marginBottom: 6 }}>
              4. TTL 过期策略（支持防雪崩随机抖动）
            </Typography.Text>
            <Space wrap>
              <Select
                style={{ width: 135 }}
                value={ttlMode}
                onChange={setTtlMode}
                options={[
                  { value: 'none', label: '永不过期' },
                  { value: 'fixed', label: '固定过期秒数' },
                  { value: 'random', label: '随机区间抖动' },
                ]}
              />
              {ttlMode === 'fixed' && (
                <InputNumber
                  min={1}
                  style={{ width: 120 }}
                  value={ttlFixed}
                  onChange={(v) => setTtlFixed(v ?? 600)}
                  addonAfter="秒"
                />
              )}
              {ttlMode === 'random' && (
                <>
                  <InputNumber
                    min={1}
                    style={{ width: 96 }}
                    value={ttlMin}
                    onChange={(v) => setTtlMin(v ?? 60)}
                  />
                  <span>~</span>
                  <InputNumber
                    min={1}
                    style={{ width: 112 }}
                    value={ttlMax}
                    onChange={(v) => setTtlMax(v ?? 3600)}
                    addonAfter="秒"
                  />
                </>
              )}
            </Space>
          </Col>

          {/* Type-specific Payload Options */}
          <Col span={24}>
            <Typography.Text strong style={{ display: 'block', marginBottom: 8 }}>
              5. 值生成模板配置
            </Typography.Text>

            {type === 'hash' ? (
              <div>
                <Button
                  type="dashed"
                  size="small"
                  icon={<PlusOutlined />}
                  style={{ marginBottom: 8 }}
                  onClick={() =>
                    setHashFields((prev) => [
                      ...prev,
                      { field: `field_${prev.length + 1}`, rule: 'int' },
                    ])
                  }
                >
                  添加 Hash 字段规则
                </Button>
                <Table<HashFieldRule>
                  size="small"
                  pagination={false}
                  rowKey={(_, idx) => String(idx)}
                  dataSource={hashFields}
                  columns={[
                    {
                      title: 'Field 名称',
                      width: 180,
                      render: (_, row, idx) => (
                        <Input
                          size="small"
                          value={row.field}
                          onChange={(e) =>
                            setHashFields((prev) =>
                              prev.map((item, i) =>
                                i === idx ? { ...item, field: e.target.value } : item
                              )
                            )
                          }
                        />
                      ),
                    },
                    {
                      title: '生成规则',
                      width: 200,
                      render: (_, row, idx) => (
                        <Select
                          size="small"
                          style={{ width: '100%' }}
                          value={row.rule}
                          onChange={(val) =>
                            setHashFields((prev) =>
                              prev.map((item, i) => (i === idx ? { ...item, rule: val } : item))
                            )
                          }
                          options={[
                            { value: 'cn_name', label: '随机中文姓名' },
                            { value: 'phone', label: '随机手机号' },
                            { value: 'email', label: '随机邮箱' },
                            { value: 'int', label: '随机整数 (1~1000)' },
                            { value: 'status', label: '状态枚举 (0/1/2)' },
                            { value: 'uuid', label: '随机 UUID' },
                            { value: 'now', label: '当前时间戳 ISO' },
                            { value: 'fixed', label: '固定值' },
                          ]}
                        />
                      ),
                    },
                    {
                      title: '固定值参数',
                      render: (_, row, idx) =>
                        row.rule === 'fixed' ? (
                          <Input
                            size="small"
                            value={row.fixedValue ?? ''}
                            onChange={(e) =>
                              setHashFields((prev) =>
                                prev.map((item, i) =>
                                  i === idx ? { ...item, fixedValue: e.target.value } : item
                                )
                              )
                            }
                          />
                        ) : (
                          <Typography.Text type="secondary">自动生成</Typography.Text>
                        ),
                    },
                    {
                      title: '删',
                      width: 56,
                      render: (_, __, idx) => (
                        <Button
                          type="text"
                          size="small"
                          danger
                          icon={<DeleteOutlined />}
                          onClick={() =>
                            setHashFields((prev) => prev.filter((_, i) => i !== idx))
                          }
                        />
                      ),
                    },
                  ]}
                />
              </div>
            ) : (
              <Space wrap size={12}>
                {(type === 'string' || type === 'list') && (
                  <Select
                    style={{ width: 220 }}
                    value={valueTemplate}
                    onChange={setValueTemplate}
                    options={[
                      { value: 'json_user', label: 'JSON 用户缓存对象' },
                      { value: 'json_order', label: 'JSON 订单缓存对象' },
                      { value: 'plain_text', label: '随机中文测试文本' },
                      { value: 'random_int', label: '随机整数' },
                      { value: 'uuid', label: '随机 UUID' },
                      { value: 'custom_fixed', label: '自定义固定内容' },
                    ]}
                  />
                )}
                {valueTemplate === 'custom_fixed' && (type === 'string' || type === 'list') && (
                  <Input
                    style={{ width: 240 }}
                    placeholder="输入固定写入内容"
                    value={customValue}
                    onChange={(e) => setCustomValue(e.target.value)}
                  />
                )}
                {(type === 'list' || type === 'set' || type === 'zset') && (
                  <Space>
                    <span>每个 Key 包含元素数：</span>
                    <InputNumber
                      min={1}
                      max={50}
                      style={{ width: 80 }}
                      value={collectionSize}
                      onChange={(v) => setCollectionSize(v ?? 5)}
                    />
                  </Space>
                )}
                {type === 'zset' && (
                  <Space>
                    <span>Score 范围：</span>
                    <InputNumber
                      style={{ width: 85 }}
                      value={scoreMin}
                      onChange={(v) => setScoreMin(v ?? 0)}
                    />
                    <span>~</span>
                    <InputNumber
                      style={{ width: 85 }}
                      value={scoreMax}
                      onChange={(v) => setScoreMax(v ?? 1000)}
                    />
                  </Space>
                )}
              </Space>
            )}
          </Col>
        </Row>
      </div>

      {/* Live Preview */}
      <div className="card-panel">
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            marginBottom: 8,
          }}
        >
          <Typography.Text strong>实时样本预览（前 5 条）</Typography.Text>
          <Button
            size="small"
            icon={<ReloadOutlined />}
            onClick={() => setPreviewTick((t) => t + 1)}
          >
            换一批预览
          </Button>
        </div>

        <Table
          size="small"
          pagination={false}
          rowKey="key"
          dataSource={previewEntries}
          columns={[
            {
              title: 'Key 名称',
              dataIndex: 'key',
              width: 220,
              render: (k: string) => <span style={{ fontFamily: 'monospace' }}>{k}</span>,
            },
            {
              title: '类型',
              dataIndex: 'type',
              width: 90,
              render: (t: string) => <Tag color="blue">{t.toUpperCase()}</Tag>,
            },
            {
              title: 'TTL',
              dataIndex: 'ttl',
              width: 100,
              render: (ttl: number) => <Tag color="gold">{formatTtl(ttl)}</Tag>,
            },
            {
              title: '值内容预览',
              dataIndex: 'previewText',
              ellipsis: true,
              render: (txt: string) => (
                <span style={{ fontFamily: 'monospace', fontSize: 12 }}>{txt}</span>
              ),
            },
          ]}
        />
      </div>

      <SqlPreviewModal
        open={confirmOpen}
        title={`确认批量写入 ${count} 个 Redis 测试 Key`}
        sql={sampleCommand}
        env={activeConn?.env}
        confirmText={`确认写入 ${count} 个 Key`}
        loading={submitting}
        onCancel={() => setConfirmOpen(false)}
        onConfirm={handleSubmitBatch}
      />
    </Space>
  );
};
