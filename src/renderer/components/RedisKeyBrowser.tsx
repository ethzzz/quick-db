import React, { useEffect, useState } from 'react';
import {
  Button,
  Col,
  Drawer,
  Empty,
  Input,
  InputNumber,
  Modal,
  Popconfirm,
  Radio,
  Row,
  Select,
  Space,
  Spin,
  Table,
  Tag,
  Tooltip,
  Typography,
  message,
} from 'antd';
import {
  CheckOutlined,
  ClockCircleOutlined,
  CopyOutlined,
  DeleteOutlined,
  EditOutlined,
  ExperimentOutlined,
  FormatPainterOutlined,
  PlusOutlined,
  ReloadOutlined,
  SearchOutlined,
  WarningOutlined,
} from '@ant-design/icons';
import type { RedisKeySummary, RedisKeyType, RedisSetKeyRequest } from '@shared/types';
import { buildRedisSetCommandPreview, formatTtl } from '@shared/redisHelpers';
import { getApi, unwrap } from '@renderer/api/client';
import { useAppStore } from '@renderer/store/useAppStore';
import { SqlPreviewModal } from './SqlPreviewModal';

const TYPE_COLOR: Record<RedisKeyType, string> = {
  string: 'blue',
  hash: 'purple',
  list: 'cyan',
  set: 'green',
  zset: 'orange',
  stream: 'magenta',
  other: 'default',
};

const TTL_PRESETS = [
  { label: '永不过期', value: -1 },
  { label: '60 秒', value: 60 },
  { label: '5 分钟', value: 300 },
  { label: '1 小时', value: 3600 },
  { label: '1 天', value: 86400 },
];

type EditableType = 'string' | 'hash' | 'list' | 'set' | 'zset';

interface HashRow {
  id: string;
  field: string;
  value: string;
}

interface ListRow {
  id: string;
  value: string;
}

interface ZSetRow {
  id: string;
  member: string;
  score: number;
}

let uidSeq = 1;
const uid = (prefix: string) => `${prefix}_${Date.now()}_${uidSeq++}`;

export const RedisKeyBrowser: React.FC = () => {
  const {
    connections,
    activeConnectionId,
    activeRedisDb,
    redisKeys,
    redisTotalDbSize,
    redisPattern,
    redisTypeFilter,
    activeRedisKey,
    activeRedisKeyDetail,
    loadingRedisKeys,
    loadingRedisKeyDetail,
    redisNewKeyTrigger,
    setRedisPattern,
    setRedisTypeFilter,
    refreshRedisKeys,
    refreshRedisDbs,
    selectRedisKey,
    refreshActiveRedisKeyDetail,
    setActiveTab,
    refreshHistory,
  } = useAppStore();

  const activeConn = connections.find((c) => c.id === activeConnectionId);

  const [selectedKeys, setSelectedKeys] = useState<React.Key[]>([]);

  // Detail editor state
  const [editString, setEditString] = useState('');
  const [editHash, setEditHash] = useState<HashRow[]>([]);
  const [editList, setEditList] = useState<ListRow[]>([]);
  const [editSet, setEditSet] = useState<ListRow[]>([]);
  const [editZSet, setEditZSet] = useState<ZSetRow[]>([]);
  const [editTtl, setEditTtl] = useState<number>(-1);
  const [detailFilter, setDetailFilter] = useState('');

  // Rename modal
  const [renameOpen, setRenameOpen] = useState(false);
  const [renameValue, setRenameValue] = useState('');
  const [renaming, setRenaming] = useState(false);

  // Create Key Drawer state
  const [createOpen, setCreateOpen] = useState(false);
  const [newKeyName, setNewKeyName] = useState('');
  const [newKeyType, setNewKeyType] = useState<EditableType>('string');
  const [newKeyTtl, setNewKeyTtl] = useState<number>(-1);
  const [newString, setNewString] = useState('');
  const [newHash, setNewHash] = useState<HashRow[]>([
    { id: uid('nh'), field: 'name', value: 'QuickDB' },
  ]);
  const [newList, setNewList] = useState<ListRow[]>([{ id: uid('nl'), value: 'item_1' }]);
  const [newSet, setNewSet] = useState<ListRow[]>([{ id: uid('ns'), value: 'member_1' }]);
  const [newZSet, setNewZSet] = useState<ZSetRow[]>([
    { id: uid('nz'), member: 'member_1', score: 100 },
  ]);

  // Pending preview modal
  const [pendingAction, setPendingAction] = useState<{
    title: string;
    command: string;
    rollbackHint?: string;
    danger?: boolean;
    onRun: () => Promise<void>;
  } | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Sync detail editor when key detail changes
  useEffect(() => {
    if (!activeRedisKeyDetail) return;
    setDetailFilter('');
    setEditTtl(activeRedisKeyDetail.ttl);
    setEditString(activeRedisKeyDetail.stringValue ?? '');
    setEditHash(
      Object.entries(activeRedisKeyDetail.hashValue ?? {}).map(([field, value]) => ({
        id: uid('h'),
        field,
        value,
      }))
    );
    setEditList(
      (activeRedisKeyDetail.listValue ?? []).map((value) => ({ id: uid('l'), value }))
    );
    setEditSet(
      (activeRedisKeyDetail.setValue ?? []).map((value) => ({ id: uid('s'), value }))
    );
    setEditZSet(
      (activeRedisKeyDetail.zsetValue ?? []).map((m) => ({
        id: uid('z'),
        member: m.member,
        score: m.score,
      }))
    );
  }, [activeRedisKeyDetail]);

  // Open Create Drawer when triggered from TopBar or Sidebar
  useEffect(() => {
    if (redisNewKeyTrigger > 0) {
      openCreateDrawer();
    }
  }, [redisNewKeyTrigger]);

  // Clear checked keys when list refreshes
  useEffect(() => {
    setSelectedKeys([]);
  }, [redisKeys]);

  const openCreateDrawer = () => {
    setNewKeyName('');
    setNewKeyType('string');
    setNewKeyTtl(-1);
    setNewString('');
    setNewHash([{ id: uid('nh'), field: 'name', value: '' }]);
    setNewList([{ id: uid('nl'), value: '' }]);
    setNewSet([{ id: uid('ns'), value: '' }]);
    setNewZSet([{ id: uid('nz'), member: '', score: 0 }]);
    setCreateOpen(true);
  };

  if (!activeConnectionId) {
    return (
      <div className="card-panel">
        <Empty description="请先在左侧选择 Redis 连接" />
      </div>
    );
  }

  const formatJsonValue = (val: string, setter: (v: string) => void, compact = false) => {
    try {
      const parsed = JSON.parse(val);
      setter(compact ? JSON.stringify(parsed) : JSON.stringify(parsed, null, 2));
      message.success(compact ? '已压缩 JSON' : '已格式化 JSON');
    } catch {
      message.warning('当前内容不是合法的 JSON 格式');
    }
  };

  const buildPayloadFromEditor = (
    key: string,
    type: EditableType,
    ttl: number,
    overwrite: boolean,
    state: {
      str: string;
      hash: HashRow[];
      list: ListRow[];
      set: ListRow[];
      zset: ZSetRow[];
    }
  ): RedisSetKeyRequest | null => {
    const trimmedKey = key.trim();
    if (!trimmedKey) {
      message.warning('请输入 Key 名称');
      return null;
    }

    const base: RedisSetKeyRequest = {
      connectionId: activeConnectionId,
      db: activeRedisDb,
      key: trimmedKey,
      type,
      ttl: ttl > 0 ? ttl : -1,
      overwrite,
    };

    if (type === 'string') {
      base.stringValue = state.str;
    } else if (type === 'hash') {
      const valid = state.hash.filter((r) => r.field.trim() !== '');
      if (valid.length === 0) {
        message.warning('Hash 至少需要填写 1 个非空字段名');
        return null;
      }
      base.hashValue = Object.fromEntries(valid.map((r) => [r.field.trim(), r.value]));
    } else if (type === 'list') {
      if (state.list.length === 0) {
        message.warning('List 至少需要 1 个元素');
        return null;
      }
      base.listValue = state.list.map((r) => r.value);
    } else if (type === 'set') {
      const valid = state.set.map((r) => r.value).filter((v) => v !== '');
      if (valid.length === 0) {
        message.warning('Set 至少需要 1 个非空成员');
        return null;
      }
      base.setValue = valid;
    } else if (type === 'zset') {
      const valid = state.zset.filter((r) => r.member !== '');
      if (valid.length === 0) {
        message.warning('ZSet 至少需要 1 个非空成员');
        return null;
      }
      base.zsetValue = valid.map((r) => ({ member: r.member, score: Number(r.score) || 0 }));
    }

    return base;
  };

  const handlePrepareSaveDetail = () => {
    if (!activeRedisKeyDetail) return;
    const type = activeRedisKeyDetail.type;
    if (type === 'stream' || type === 'other') {
      message.info('当前类型请通过 Redis 命令控制台操作');
      return;
    }
    const req = buildPayloadFromEditor(activeRedisKeyDetail.key, type, editTtl, true, {
      str: editString,
      hash: editHash,
      list: editList,
      set: editSet,
      zset: editZSet,
    });
    if (!req) return;
    const command = buildRedisSetCommandPreview(req);
    setPendingAction({
      title: `确认保存 Key「${req.key}」的修改`,
      command,
      onRun: async () => {
        await unwrap(getApi().redis.setKey(req));
        message.success(`Key "${req.key}" 保存成功`);
        await refreshActiveRedisKeyDetail();
        await refreshRedisKeys();
        await refreshHistory();
      },
    });
  };

  const handlePrepareCreateKey = () => {
    const req = buildPayloadFromEditor(newKeyName, newKeyType, newKeyTtl, true, {
      str: newString,
      hash: newHash,
      list: newList,
      set: newSet,
      zset: newZSet,
    });
    if (!req) return;
    const command = buildRedisSetCommandPreview(req);
    setPendingAction({
      title: `确认新增 ${req.type.toUpperCase()} Key「${req.key}」`,
      command,
      rollbackHint: `SELECT ${req.db}\nDEL ${req.key}`,
      onRun: async () => {
        await unwrap(getApi().redis.setKey(req));
        message.success(`已新增 Key "${req.key}"`);
        setCreateOpen(false);
        await refreshRedisDbs();
        await refreshRedisKeys();
        await selectRedisKey(req.key);
        await refreshHistory();
      },
    });
  };

  const handleQuickUpdateTtl = async (ttlVal: number) => {
    if (!activeRedisKeyDetail) return;
    try {
      await unwrap(
        getApi().redis.updateTtl({
          connectionId: activeConnectionId,
          db: activeRedisDb,
          key: activeRedisKeyDetail.key,
          ttl: ttlVal,
        })
      );
      setEditTtl(ttlVal);
      message.success(ttlVal < 0 ? '已设为永不过期' : `已更新过期时间为 ${ttlVal} 秒`);
      await refreshActiveRedisKeyDetail();
      await refreshRedisKeys();
      await refreshHistory();
    } catch (err) {
      message.error(err instanceof Error ? err.message : '更新 TTL 失败');
    }
  };

  const handleRenameSubmit = async () => {
    if (!activeRedisKeyDetail || !renameValue.trim()) return;
    setRenaming(true);
    try {
      await unwrap(
        getApi().redis.renameKey({
          connectionId: activeConnectionId,
          db: activeRedisDb,
          oldKey: activeRedisKeyDetail.key,
          newKey: renameValue.trim(),
        })
      );
      message.success('Key 重命名成功');
      setRenameOpen(false);
      await refreshRedisKeys();
      await selectRedisKey(renameValue.trim());
      await refreshHistory();
    } catch (err) {
      message.error(err instanceof Error ? err.message : '重命名失败');
    } finally {
      setRenaming(false);
    }
  };

  const handlePrepareDeleteKeys = (keys: string[]) => {
    if (keys.length === 0) return;
    const preview = keys.slice(0, 15).join(' ');
    const command = `SELECT ${activeRedisDb}\nDEL ${preview}${keys.length > 15 ? ` ... (共 ${keys.length} 个)` : ''}`;
    setPendingAction({
      title: `确认删除 ${keys.length} 个 Redis Key`,
      command,
      danger: true,
      onRun: async () => {
        const res = await unwrap(
          getApi().redis.deleteKeys({
            connectionId: activeConnectionId,
            db: activeRedisDb,
            keys,
          })
        );
        message.success(`已删除 ${res.deleted} 个 Key`);
        if (activeRedisKey && keys.includes(activeRedisKey)) {
          await selectRedisKey(null);
        }
        await refreshRedisDbs();
        await refreshRedisKeys();
        await refreshHistory();
      },
    });
  };

  const handlePrepareFlushDb = () => {
    setPendingAction({
      title: `危险操作：清空 DB ${activeRedisDb} 全部 Key？`,
      command: `SELECT ${activeRedisDb}\nFLUSHDB`,
      danger: true,
      onRun: async () => {
        await unwrap(
          getApi().redis.flushDb({
            connectionId: activeConnectionId,
            db: activeRedisDb,
          })
        );
        message.success(`已清空 DB ${activeRedisDb}`);
        await selectRedisKey(null);
        await refreshRedisDbs();
        await refreshRedisKeys();
        await refreshHistory();
      },
    });
  };

  const handleConfirmPending = async () => {
    if (!pendingAction) return;
    setSubmitting(true);
    try {
      await pendingAction.onRun();
      setPendingAction(null);
    } catch (err) {
      message.error(err instanceof Error ? err.message : '执行失败');
    } finally {
      setSubmitting(false);
    }
  };

  const renderValueEditor = (
    type: EditableType,
    state: {
      str: string;
      setStr: (v: string) => void;
      hash: HashRow[];
      setHash: React.Dispatch<React.SetStateAction<HashRow[]>>;
      list: ListRow[];
      setList: React.Dispatch<React.SetStateAction<ListRow[]>>;
      set: ListRow[];
      setSet: React.Dispatch<React.SetStateAction<ListRow[]>>;
      zset: ZSetRow[];
      setZSet: React.Dispatch<React.SetStateAction<ZSetRow[]>>;
    },
    filterQuery = ''
  ) => {
    const q = filterQuery.trim().toLowerCase();
    if (type === 'string') {
      return (
        <div>
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              marginBottom: 8,
            }}
          >
            <Typography.Text type="secondary" style={{ fontSize: 12 }}>
              字符串 / JSON 值（长度：{state.str.length} 字符）
            </Typography.Text>
            <Space size={6}>
              <Button
                size="small"
                icon={<FormatPainterOutlined />}
                onClick={() => formatJsonValue(state.str, state.setStr, false)}
              >
                格式化 JSON
              </Button>
              <Button
                size="small"
                onClick={() => formatJsonValue(state.str, state.setStr, true)}
              >
                压缩一行
              </Button>
            </Space>
          </div>
          <Input.TextArea
            rows={10}
            value={state.str}
            onChange={(e) => state.setStr(e.target.value)}
            placeholder="输入普通文本或 JSON 字符串..."
            style={{ fontFamily: "'Cascadia Code', Consolas, monospace", fontSize: 13 }}
          />
        </div>
      );
    }

    if (type === 'hash') {
      const visibleHash = q
        ? state.hash.filter(
            (r) => r.field.toLowerCase().includes(q) || r.value.toLowerCase().includes(q)
          )
        : state.hash;
      return (
        <div>
          <div style={{ marginBottom: 8 }}>
            <Button
              type="dashed"
              size="small"
              icon={<PlusOutlined />}
              onClick={() =>
                state.setHash((prev) => [...prev, { id: uid('h'), field: '', value: '' }])
              }
            >
              添加 Hash 字段 ({state.hash.length})
            </Button>
          </div>
          <Table<HashRow>
            rowKey="id"
            size="small"
            pagination={{ pageSize: 10 }}
            dataSource={visibleHash}
            columns={[
              {
                title: 'Field (字段名)',
                width: '38%',
                render: (_, row) => (
                  <Input
                    size="small"
                    placeholder="field"
                    value={row.field}
                    onChange={(e) =>
                      state.setHash((prev) =>
                        prev.map((item) =>
                          item.id === row.id ? { ...item, field: e.target.value } : item
                        )
                      )
                    }
                  />
                ),
              },
              {
                title: 'Value (字段值)',
                render: (_, row) => (
                  <Input
                    size="small"
                    placeholder="value"
                    value={row.value}
                    onChange={(e) =>
                      state.setHash((prev) =>
                        prev.map((item) =>
                          item.id === row.id ? { ...item, value: e.target.value } : item
                        )
                      )
                    }
                  />
                ),
              },
              {
                title: '删',
                width: 48,
                align: 'center',
                render: (_, row) => (
                  <Button
                    type="text"
                    size="small"
                    danger
                    icon={<DeleteOutlined />}
                    onClick={() =>
                      state.setHash((prev) => prev.filter((item) => item.id !== row.id))
                    }
                  />
                ),
              },
            ]}
          />
        </div>
      );
    }

    if (type === 'list' || type === 'set') {
      const data = type === 'list' ? state.list : state.set;
      const visibleData = q
        ? data.filter((r) => r.value.toLowerCase().includes(q))
        : data;
      const setter = type === 'list' ? state.setList : state.setSet;
      return (
        <div>
          <div style={{ marginBottom: 8 }}>
            <Button
              type="dashed"
              size="small"
              icon={<PlusOutlined />}
              onClick={() => setter((prev) => [...prev, { id: uid(type), value: '' }])}
            >
              {type === 'list'
                ? `追加 List 元素 (RPUSH · 共 ${data.length} 项)`
                : `添加 Set 成员 (SADD · 共 ${data.length} 项)`}
            </Button>
          </div>
          <Table<ListRow>
            rowKey="id"
            size="small"
            pagination={{ pageSize: 10 }}
            dataSource={visibleData}
            columns={[
              {
                title: type === 'list' ? '下标' : '#',
                width: 60,
                render: (_, __, idx) => idx,
              },
              {
                title: type === 'list' ? '元素值' : '成员值',
                render: (_, row) => (
                  <Input
                    size="small"
                    placeholder="输入值"
                    value={row.value}
                    onChange={(e) =>
                      setter((prev) =>
                        prev.map((item) =>
                          item.id === row.id ? { ...item, value: e.target.value } : item
                        )
                      )
                    }
                  />
                ),
              },
              {
                title: '删',
                width: 48,
                align: 'center',
                render: (_, row) => (
                  <Button
                    type="text"
                    size="small"
                    danger
                    icon={<DeleteOutlined />}
                    onClick={() => setter((prev) => prev.filter((item) => item.id !== row.id))}
                  />
                ),
              },
            ]}
          />
        </div>
      );
    }

    const visibleZSet = q
      ? state.zset.filter(
          (r) => r.member.toLowerCase().includes(q) || String(r.score).includes(q)
        )
      : state.zset;

    return (
      <div>
        <div style={{ marginBottom: 8 }}>
          <Button
            type="dashed"
            size="small"
            icon={<PlusOutlined />}
            onClick={() =>
              state.setZSet((prev) => [...prev, { id: uid('z'), member: '', score: 0 }])
            }
          >
            添加 ZSet 成员与分值 (共 {state.zset.length} 项)
          </Button>
        </div>
        <Table<ZSetRow>
          rowKey="id"
          size="small"
          pagination={{ pageSize: 10 }}
          dataSource={visibleZSet}
          columns={[
            {
              title: 'Score (分值)',
              width: 120,
              sorter: (a, b) => a.score - b.score,
              render: (_, row) => (
                <InputNumber
                  size="small"
                  style={{ width: '100%' }}
                  value={row.score}
                  onChange={(val) =>
                    state.setZSet((prev) =>
                      prev.map((item) =>
                        item.id === row.id ? { ...item, score: Number(val) || 0 } : item
                      )
                    )
                  }
                />
              ),
            },
            {
              title: 'Member (成员)',
              render: (_, row) => (
                <Input
                  size="small"
                  placeholder="member"
                  value={row.member}
                  onChange={(e) =>
                    state.setZSet((prev) =>
                      prev.map((item) =>
                        item.id === row.id ? { ...item, member: e.target.value } : item
                      )
                    )
                  }
                />
              ),
            },
            {
              title: '删',
              width: 48,
              align: 'center',
              render: (_, row) => (
                <Button
                  type="text"
                  size="small"
                  danger
                  icon={<DeleteOutlined />}
                  onClick={() =>
                    state.setZSet((prev) => prev.filter((item) => item.id !== row.id))
                  }
                />
              ),
            },
          ]}
        />
      </div>
    );
  };

  return (
    <Space direction="vertical" style={{ width: '100%' }} size={12}>
      {/* Top Toolbar */}
      <div className="card-panel">
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: 8,
          }}
        >
          <Space wrap>
            <Button type="primary" icon={<PlusOutlined />} onClick={openCreateDrawer}>
              表单新增 Key
            </Button>
            <Button icon={<ExperimentOutlined />} onClick={() => setActiveTab('redis-mock')}>
              批量造测试 Key
            </Button>
            <Button
              danger
              disabled={selectedKeys.length === 0}
              icon={<DeleteOutlined />}
              onClick={() => handlePrepareDeleteKeys(selectedKeys.map(String))}
            >
              批量删除 ({selectedKeys.length})
            </Button>
          </Space>

          <Space wrap>
            <Input
              size="small"
              style={{ width: 190 }}
              allowClear
              prefix={<SearchOutlined style={{ color: '#94a3b8' }} />}
              placeholder="匹配模式如 user:*"
              value={redisPattern}
              onChange={(e) => setRedisPattern(e.target.value)}
              onPressEnter={() => void refreshRedisKeys()}
            />
            <Select
              size="small"
              style={{ width: 112 }}
              value={redisTypeFilter}
              onChange={(v) => {
                setRedisTypeFilter(v);
                void refreshRedisKeys({ typeFilter: v });
              }}
              options={[
                { value: 'all', label: '全部类型' },
                { value: 'string', label: 'STRING' },
                { value: 'hash', label: 'HASH' },
                { value: 'list', label: 'LIST' },
                { value: 'set', label: 'SET' },
                { value: 'zset', label: 'ZSET' },
              ]}
            />
            <Button
              size="small"
              icon={<ReloadOutlined />}
              loading={loadingRedisKeys}
              onClick={() => {
                void refreshRedisDbs();
                void refreshRedisKeys();
              }}
            >
              扫描刷新
            </Button>
            <Button
              size="small"
              danger
              ghost
              icon={<WarningOutlined />}
              onClick={handlePrepareFlushDb}
            >
              清空 DB {activeRedisDb}
            </Button>
          </Space>
        </div>
      </div>

      {/* Main Split: Key List Table + Detail Form Editor */}
      <Row gutter={12}>
        <Col xs={24} lg={10}>
          <div className="card-panel" style={{ padding: '10px 12px' }}>
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                marginBottom: 8,
              }}
            >
              <Typography.Text strong>
                DB {activeRedisDb} Key 列表（展示 {redisKeys.length} / 总计 {redisTotalDbSize}）
              </Typography.Text>
            </div>

            <Table<RedisKeySummary>
              size="small"
              rowKey="key"
              loading={loadingRedisKeys}
              dataSource={redisKeys}
              pagination={{ pageSize: 12, size: 'small', showSizeChanger: false }}
              rowSelection={{
                selectedRowKeys: selectedKeys,
                onChange: setSelectedKeys,
              }}
              onRow={(record) => ({
                onClick: () => void selectRedisKey(record.key),
                style: {
                  cursor: 'pointer',
                  background: activeRedisKey === record.key ? 'var(--bg-active)' : undefined,
                },
              })}
              columns={[
                {
                  title: '类型',
                  dataIndex: 'type',
                  width: 72,
                  render: (t: RedisKeyType) => (
                    <Tag color={TYPE_COLOR[t]} style={{ margin: 0, fontSize: 11 }}>
                      {t.toUpperCase()}
                    </Tag>
                  ),
                },
                {
                  title: 'Key 名称',
                  dataIndex: 'key',
                  ellipsis: true,
                  render: (k: string) => (
                    <Tooltip title={k}>
                      <span style={{ fontFamily: 'monospace', fontSize: 12.5 }}>{k}</span>
                    </Tooltip>
                  ),
                },
                {
                  title: 'TTL',
                  dataIndex: 'ttl',
                  width: 82,
                  render: (ttl: number) => (
                    <Tag color={ttl === -1 ? 'default' : 'gold'} style={{ margin: 0, fontSize: 11 }}>
                      {formatTtl(ttl)}
                    </Tag>
                  ),
                },
              ]}
            />
          </div>
        </Col>

        <Col xs={24} lg={14}>
          <div className="card-panel" style={{ minHeight: 480 }}>
            <Spin spinning={loadingRedisKeyDetail}>
              {!activeRedisKeyDetail ? (
                <Empty
                  style={{ marginTop: 90 }}
                  description="点击左侧或表格中的任意 Key 查看并表单编辑，或点击上方「表单新增 Key」"
                />
              ) : (
                <Space direction="vertical" style={{ width: '100%' }} size={12}>
                  {/* Key Header */}
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      flexWrap: 'wrap',
                      gap: 8,
                      paddingBottom: 10,
                      borderBottom: '1px solid var(--border-subtle)',
                    }}
                  >
                    <Space size={6} wrap style={{ minWidth: 0 }}>
                      <Tag color={TYPE_COLOR[activeRedisKeyDetail.type]} style={{ margin: 0 }}>
                        {activeRedisKeyDetail.type.toUpperCase()}
                      </Tag>
                      <Typography.Text
                        strong
                        style={{
                          fontFamily: 'monospace',
                          fontSize: 14,
                          wordBreak: 'break-all',
                        }}
                      >
                        {activeRedisKeyDetail.key}
                      </Typography.Text>
                      {activeRedisKeyDetail.encoding && (
                        <Tag style={{ margin: 0, fontSize: 11 }}>
                          {activeRedisKeyDetail.encoding}
                        </Tag>
                      )}
                      {activeRedisKeyDetail.memoryBytes !== undefined && (
                        <Typography.Text type="secondary" style={{ fontSize: 11 }}>
                          {activeRedisKeyDetail.memoryBytes} B
                        </Typography.Text>
                      )}
                    </Space>

                    <Space size={4}>
                      <Tooltip title="复制 Key 名">
                        <Button
                          size="small"
                          icon={<CopyOutlined />}
                          onClick={async () => {
                            await navigator.clipboard.writeText(activeRedisKeyDetail.key);
                            message.success('已复制 Key 名称');
                          }}
                        />
                      </Tooltip>
                      <Button
                        size="small"
                        icon={<EditOutlined />}
                        onClick={() => {
                          setRenameValue(activeRedisKeyDetail.key);
                          setRenameOpen(true);
                        }}
                      >
                        重命名
                      </Button>
                      <Popconfirm
                        title={`确认删除 Key "${activeRedisKeyDetail.key}"？`}
                        onConfirm={() => handlePrepareDeleteKeys([activeRedisKeyDetail.key])}
                      >
                        <Button size="small" danger icon={<DeleteOutlined />}>
                          删除
                        </Button>
                      </Popconfirm>
                      <Button
                        size="small"
                        icon={<ReloadOutlined />}
                        onClick={() => void refreshActiveRedisKeyDetail()}
                      />
                    </Space>
                  </div>

                  {/* Quick TTL Control */}
                  <div
                    className="subtle-surface"
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      flexWrap: 'wrap',
                      gap: 8,
                      padding: '8px 10px',
                    }}
                  >
                    <ClockCircleOutlined style={{ color: '#d97706' }} />
                    <Typography.Text strong style={{ fontSize: 12 }}>
                      TTL 过期时间：
                    </Typography.Text>
                    <InputNumber
                      size="small"
                      min={-1}
                      style={{ width: 110 }}
                      value={editTtl}
                      onChange={(v) => setEditTtl(v ?? -1)}
                      addonAfter="秒"
                    />
                    {TTL_PRESETS.map((p) => (
                      <Button
                        key={p.value}
                        size="small"
                        type={editTtl === p.value ? 'primary' : 'default'}
                        ghost={editTtl === p.value}
                        onClick={() => setEditTtl(p.value)}
                      >
                        {p.label}
                      </Button>
                    ))}
                    <Button size="small" onClick={() => void handleQuickUpdateTtl(editTtl)}>
                      仅更新 TTL
                    </Button>
                  </div>

                  {/* Type-specific Visual Editor */}
                  {activeRedisKeyDetail.type !== 'stream' &&
                  activeRedisKeyDetail.type !== 'other' ? (
                    <>
                      {activeRedisKeyDetail.type !== 'string' && (
                        <Input
                          size="small"
                          allowClear
                          prefix={<SearchOutlined style={{ color: 'var(--text-muted)' }} />}
                          placeholder={`在当前 ${activeRedisKeyDetail.type.toUpperCase()} 内部快速搜索过滤字段或成员...`}
                          value={detailFilter}
                          onChange={(e) => setDetailFilter(e.target.value)}
                        />
                      )}
                      {renderValueEditor(
                        activeRedisKeyDetail.type,
                        {
                          str: editString,
                          setStr: setEditString,
                          hash: editHash,
                          setHash: setEditHash,
                          list: editList,
                          setList: setEditList,
                          set: editSet,
                          setSet: setEditSet,
                          zset: editZSet,
                          setZSet: setEditZSet,
                        },
                        detailFilter
                      )}

                      <div style={{ display: 'flex', justifyContent: 'flex-end', paddingTop: 4 }}>
                        <Button
                          type="primary"
                          icon={<CheckOutlined />}
                          onClick={handlePrepareSaveDetail}
                        >
                          预览命令并保存修改
                        </Button>
                      </div>
                    </>
                  ) : (
                    <Empty description={`暂不支持图形化编辑 ${activeRedisKeyDetail.type} 类型，请在命令控制台操作`} />
                  )}
                </Space>
              )}
            </Spin>
          </div>
        </Col>
      </Row>

      {/* Create Key Drawer */}
      <Drawer
        open={createOpen}
        title={`表单新增 Redis Key（DB ${activeRedisDb}）`}
        width={600}
        onClose={() => setCreateOpen(false)}
        extra={
          <Space>
            <Button onClick={() => setCreateOpen(false)}>取消</Button>
            <Button type="primary" icon={<CheckOutlined />} onClick={handlePrepareCreateKey}>
              预览命令并提交
            </Button>
          </Space>
        }
      >
        <Space direction="vertical" style={{ width: '100%' }} size={14}>
          <div>
            <Typography.Text strong style={{ display: 'block', marginBottom: 6 }}>
              数据类型
            </Typography.Text>
            <Radio.Group
              optionType="button"
              buttonStyle="solid"
              value={newKeyType}
              onChange={(e) => setNewKeyType(e.target.value)}
            >
              <Radio.Button value="string">STRING</Radio.Button>
              <Radio.Button value="hash">HASH</Radio.Button>
              <Radio.Button value="list">LIST</Radio.Button>
              <Radio.Button value="set">SET</Radio.Button>
              <Radio.Button value="zset">ZSET</Radio.Button>
            </Radio.Group>
          </div>

          <div>
            <Typography.Text strong style={{ display: 'block', marginBottom: 6 }}>
              Key 名称
            </Typography.Text>
            <Input
              placeholder="例如：user:profile:1001"
              value={newKeyName}
              onChange={(e) => setNewKeyName(e.target.value)}
            />
          </div>

          <div>
            <Typography.Text strong style={{ display: 'block', marginBottom: 6 }}>
              过期时间 TTL（-1 表示永不过期）
            </Typography.Text>
            <Space wrap>
              <InputNumber
                min={-1}
                style={{ width: 120 }}
                value={newKeyTtl}
                onChange={(v) => setNewKeyTtl(v ?? -1)}
                addonAfter="秒"
              />
              {TTL_PRESETS.map((p) => (
                <Button
                  key={p.value}
                  size="small"
                  type={newKeyTtl === p.value ? 'primary' : 'default'}
                  onClick={() => setNewKeyTtl(p.value)}
                >
                  {p.label}
                </Button>
              ))}
            </Space>
          </div>

          <div>
            <Typography.Text strong style={{ display: 'block', marginBottom: 6 }}>
              写入内容
            </Typography.Text>
            {renderValueEditor(newKeyType, {
              str: newString,
              setStr: setNewString,
              hash: newHash,
              setHash: setNewHash,
              list: newList,
              setList: setNewList,
              set: newSet,
              setSet: setNewSet,
              zset: newZSet,
              setZSet: setNewZSet,
            })}
          </div>
        </Space>
      </Drawer>

      {/* Rename Modal */}
      <Modal
        open={renameOpen}
        title="重命名 Redis Key"
        confirmLoading={renaming}
        onCancel={() => setRenameOpen(false)}
        onOk={() => void handleRenameSubmit()}
      >
        <Input
          value={renameValue}
          onChange={(e) => setRenameValue(e.target.value)}
          placeholder="输入新的 Key 名称"
          onPressEnter={() => void handleRenameSubmit()}
        />
      </Modal>

      <SqlPreviewModal
        open={Boolean(pendingAction)}
        title={pendingAction?.title ?? ''}
        sql={pendingAction?.command ?? ''}
        rollbackHint={pendingAction?.rollbackHint}
        env={activeConn?.env}
        danger={pendingAction?.danger}
        loading={submitting}
        onCancel={() => setPendingAction(null)}
        onConfirm={handleConfirmPending}
      />
    </Space>
  );
};
