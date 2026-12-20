import React, { useMemo, useState } from 'react';
import {
  Button,
  Dropdown,
  Empty,
  Form,
  Input,
  InputNumber,
  Modal,
  Popconfirm,
  Select,
  Space,
  Spin,
  Tag,
  Tooltip,
  Typography,
  message,
} from 'antd';
import {
  ApartmentOutlined,
  ClockCircleOutlined,
  CopyOutlined,
  DatabaseOutlined,
  DeleteOutlined,
  DownloadOutlined,
  EditOutlined,
  ExperimentOutlined,
  FileTextOutlined,
  FolderOpenOutlined,
  FolderOutlined,
  KeyOutlined,
  MoreOutlined,
  PlusOutlined,
  ReloadOutlined,
  SearchOutlined,
  TableOutlined,
  ToolOutlined,
  UnorderedListOutlined,
} from '@ant-design/icons';
import type { ConnectionProfile, EnvironmentTag, RedisKeySummary, RedisKeyType, TableSummary } from '@shared/types';
import { buildRedisPrefixTree, type RedisTreeNode } from '@shared/exportHelpers';
import { formatTtl } from '@shared/redisHelpers';
import { isRelationalType, qualifyTable, toSqlDialect } from '@shared/sqlBuilder';
import { getApi, unwrap } from '@renderer/api/client';
import { useAppStore } from '@renderer/store/useAppStore';
import { SqlPreviewModal } from './SqlPreviewModal';
import { DataDictionaryModal } from './DataDictionaryModal';

interface SidebarExplorerProps {
  onOpenNewConnection: () => void;
  onEditConnection: (conn: ConnectionProfile) => void;
}

const ENV_COLOR: Record<EnvironmentTag, string> = {
  local: 'blue',
  dev: 'cyan',
  test: 'purple',
  staging: 'orange',
  prod: 'red',
};

const REDIS_TYPE_SHORT: Record<RedisKeyType, { label: string; color: string }> = {
  string: { label: 'STR', color: 'blue' },
  hash: { label: 'HASH', color: 'purple' },
  list: { label: 'LIST', color: 'cyan' },
  set: { label: 'SET', color: 'green' },
  zset: { label: 'ZSET', color: 'orange' },
  stream: { label: 'STRM', color: 'magenta' },
  other: { label: 'OTH', color: 'default' },
};

const SYSTEM_DBS = new Set(['information_schema', 'mysql', 'performance_schema', 'sys']);

export const SidebarExplorer: React.FC<SidebarExplorerProps> = ({
  onOpenNewConnection,
  onEditConnection,
}) => {
  const {
    connections,
    activeConnectionId,
    databases,
    activeDatabase,
    tables,
    activeTable,
    redisDbs,
    activeRedisDb,
    redisKeys,
    redisPattern,
    activeRedisKey,
    loadingDatabases,
    loadingTables,
    loadingRedisDbs,
    loadingRedisKeys,
    settings,
    updateSettings,
    selectConnection,
    refreshConnections,
    refreshDatabases,
    selectDatabase,
    refreshTables,
    selectTable,
    openCreateTableDesigner,
    openAlterTableDesigner,
    refreshRedisDbs,
    selectRedisDb,
    setRedisPattern,
    refreshRedisKeys,
    selectRedisKey,
    triggerCreateRedisKey,
    refreshHistory,
  } = useAppStore();

  const [tableSearch, setTableSearch] = useState('');
  const [showSystemDbs, setShowSystemDbs] = useState(false);
  const [createDbOpen, setCreateDbOpen] = useState(false);
  const [creatingDb, setCreatingDb] = useState(false);
  const [expandedFolders, setExpandedFolders] = useState<Record<string, boolean>>({});
  const [pendingDangerTable, setPendingDangerTable] = useState<{
    table: TableSummary;
    action: 'DROP' | 'TRUNCATE';
    sql: string;
  } | null>(null);
  const [executingTableDanger, setExecutingTableDanger] = useState(false);
  const [cloneTableTarget, setCloneTableTarget] = useState<{
    table: TableSummary;
    withData: boolean;
  } | null>(null);
  const [cloneNewName, setCloneNewName] = useState('');
  const [cloningTable, setCloningTable] = useState(false);
  const [docExportModal, setDocExportModal] = useState<{
    open: boolean;
    initialTables?: string[];
    initialTab?: 'dictionary' | 'sql_backup';
  }>({ open: false });

  // Redis prefix batch ops
  const [prefixTtlModal, setPrefixTtlModal] = useState<{ prefix: string; count: number } | null>(
    null
  );
  const [prefixTtlVal, setPrefixTtlVal] = useState(3600);
  const [prefixTtlSubmitting, setPrefixTtlSubmitting] = useState(false);
  const [pendingPrefixDelete, setPendingPrefixDelete] = useState<{
    prefix: string;
    count: number;
  } | null>(null);
  const [prefixDeleting, setPrefixDeleting] = useState(false);

  const [dbForm] = Form.useForm();

  const redisKeyTree = useMemo(
    () => buildRedisPrefixTree(redisKeys, settings.redisKeySeparator || ':'),
    [redisKeys, settings.redisKeySeparator]
  );

  const toggleFolder = (folderId: string) => {
    setExpandedFolders((prev) => ({ ...prev, [folderId]: !prev[folderId] }));
  };

  const activeConn = connections.find((c) => c.id === activeConnectionId) ?? null;
  const isRelational = isRelationalType(activeConn?.type);
  const sqlDialect = toSqlDialect(activeConn?.type);

  const visibleDatabases = useMemo(() => {
    return showSystemDbs ? databases : databases.filter((d) => !SYSTEM_DBS.has(d.name));
  }, [databases, showSystemDbs]);

  const filteredTables = useMemo(() => {
    const q = tableSearch.trim().toLowerCase();
    if (!q) return tables;
    return tables.filter(
      (t) => t.name.toLowerCase().includes(q) || t.comment.toLowerCase().includes(q)
    );
  }, [tables, tableSearch]);

  const handleSelectConn = async (connId: string) => {
    try {
      await selectConnection(connId);
    } catch (err) {
      message.error(err instanceof Error ? err.message : '连接数据库失败');
    }
  };

  const handleDeleteConn = async (id: string) => {
    try {
      await unwrap(getApi().connections.delete(id));
      message.success('连接已删除');
      await refreshConnections();
    } catch (err) {
      message.error(err instanceof Error ? err.message : '删除失败');
    }
  };

  const handleCloneConn = async (id: string) => {
    try {
      const cloned = await unwrap(getApi().connections.clone(id));
      message.success(`已克隆连接：${cloned.name}`);
      await refreshConnections();
    } catch (err) {
      message.error(err instanceof Error ? err.message : '克隆连接失败');
    }
  };

  const handleCreateDatabase = async () => {
    if (!activeConnectionId) return;
    try {
      const vals = await dbForm.validateFields();
      setCreatingDb(true);
      await unwrap(
        getApi().mysql.createDatabase({
          connectionId: activeConnectionId,
          name: vals.name.trim(),
          charset: vals.charset,
          collation: vals.collation,
        })
      );
      message.success(`数据库 ${vals.name} 创建成功`);
      setCreateDbOpen(false);
      dbForm.resetFields();
      await refreshDatabases();
      await selectDatabase(vals.name.trim());
      await refreshHistory();
    } catch (err) {
      if (err instanceof Error) {
        message.error(err.message);
      }
    } finally {
      setCreatingDb(false);
    }
  };

  const handleDropOrTruncate = (table: TableSummary, action: 'DROP' | 'TRUNCATE') => {
    if (!activeConnectionId || !activeDatabase) return;
    const fullTable = qualifyTable(activeDatabase, table.name, sqlDialect);
    const sql =
      action === 'DROP'
        ? `DROP TABLE ${fullTable};`
        : sqlDialect === 'sqlite'
          ? `DELETE FROM ${fullTable};`
          : `TRUNCATE TABLE ${fullTable};`;
    setPendingDangerTable({ table, action, sql });
  };

  const handleConfirmDangerTable = async () => {
    if (!pendingDangerTable || !activeConnectionId || !activeDatabase) return;
    const { table, action, sql } = pendingDangerTable;
    setExecutingTableDanger(true);
    try {
      await unwrap(
        getApi().mysql.executeSql({
          connectionId: activeConnectionId,
          database: activeDatabase,
          table: table.name,
          sql,
          category: action === 'DROP' ? 'DROP_TABLE' : 'TRUNCATE_TABLE',
          summary: action === 'DROP' ? `删除表 ${table.name}` : `清空表 ${table.name}`,
        })
      );
      message.success(action === 'DROP' ? `已删除表 ${table.name}` : `已清空表 ${table.name}`);
      setPendingDangerTable(null);
      if (action === 'DROP' && activeTable === table.name) {
        await selectTable(null);
      }
      await refreshTables();
      await refreshHistory();
    } catch (err) {
      message.error(err instanceof Error ? err.message : '执行失败');
    } finally {
      setExecutingTableDanger(false);
    }
  };

  const handleConfirmCloneTable = async () => {
    if (!cloneTableTarget || !activeConnectionId || !activeDatabase) return;
    const targetName = cloneNewName.trim();
    if (!targetName) {
      message.warning('请输入新表名');
      return;
    }
    const srcFull = qualifyTable(activeDatabase, cloneTableTarget.table.name, sqlDialect);
    const dstFull = qualifyTable(activeDatabase, targetName, sqlDialect);
    let sql: string;
    if (sqlDialect === 'sqlite') {
      sql = cloneTableTarget.withData
        ? `CREATE TABLE ${dstFull} AS SELECT * FROM ${srcFull};`
        : `CREATE TABLE ${dstFull} AS SELECT * FROM ${srcFull} WHERE 1 = 0;`;
    } else {
      const createLike =
        sqlDialect === 'postgres'
          ? `CREATE TABLE ${dstFull} (LIKE ${srcFull} INCLUDING ALL);`
          : `CREATE TABLE ${dstFull} LIKE ${srcFull};`;
      sql = cloneTableTarget.withData
        ? `${createLike}\nINSERT INTO ${dstFull} SELECT * FROM ${srcFull};`
        : createLike;
    }

    setCloningTable(true);
    try {
      await unwrap(
        getApi().mysql.executeSql({
          connectionId: activeConnectionId,
          database: activeDatabase,
          table: targetName,
          sql,
          category: 'CLONE_TABLE',
          summary: cloneTableTarget.withData
            ? `复制表结构+数据：${cloneTableTarget.table.name} → ${targetName}`
            : `复制表结构：${cloneTableTarget.table.name} → ${targetName}`,
          rollbackHint: `DROP TABLE IF EXISTS ${dstFull};`,
        })
      );
      message.success(`已复制生成新表 ${targetName}`);
      setCloneTableTarget(null);
      await refreshTables();
      await selectTable(targetName);
      await refreshHistory();
    } catch (err) {
      message.error(err instanceof Error ? err.message : '复制表失败');
    } finally {
      setCloningTable(false);
    }
  };

  const handleConfirmPrefixDelete = async () => {
    if (!pendingPrefixDelete || !activeConnectionId) return;
    setPrefixDeleting(true);
    try {
      const res = await unwrap(
        getApi().redis.deleteByPrefix({
          connectionId: activeConnectionId,
          db: activeRedisDb,
          prefix: pendingPrefixDelete.prefix,
        })
      );
      message.success(`已按前缀 "${pendingPrefixDelete.prefix}*" 删除 ${res.deleted} 个 Key`);
      setPendingPrefixDelete(null);
      await refreshRedisDbs();
      await refreshRedisKeys();
      await refreshHistory();
    } catch (err) {
      message.error(err instanceof Error ? err.message : '按前缀批量删除失败');
    } finally {
      setPrefixDeleting(false);
    }
  };

  const handleConfirmPrefixTtl = async () => {
    if (!prefixTtlModal || !activeConnectionId) return;
    setPrefixTtlSubmitting(true);
    try {
      const res = await unwrap(
        getApi().redis.expireByPrefix({
          connectionId: activeConnectionId,
          db: activeRedisDb,
          prefix: prefixTtlModal.prefix,
          ttl: prefixTtlVal,
        })
      );
      message.success(
        prefixTtlVal < 0
          ? `已将 ${res.updated} 个 Key 设为永不过期`
          : `已为 ${res.updated} 个 Key 设置 TTL = ${prefixTtlVal}s`
      );
      setPrefixTtlModal(null);
      await refreshRedisKeys();
      await refreshHistory();
    } catch (err) {
      message.error(err instanceof Error ? err.message : '按前缀设置 TTL 失败');
    } finally {
      setPrefixTtlSubmitting(false);
    }
  };

  const renderRedisLeaf = (item: RedisKeySummary, displayLabel?: string, depth = 0) => {
    const isActive = activeRedisKey === item.key;
    const meta = REDIS_TYPE_SHORT[item.type] ?? REDIS_TYPE_SHORT.other;
    return (
      <div
        key={item.key}
        className={`sidebar-item ${isActive ? 'active' : ''}`}
        style={{ paddingLeft: 10 + depth * 14 }}
        onClick={() => void selectRedisKey(item.key)}
      >
        <div style={{ minWidth: 0, flex: 1 }}>
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 6,
              fontSize: 12.5,
            }}
          >
            <Tag
              color={meta.color}
              style={{ margin: 0, fontSize: 10, padding: '0 4px', lineHeight: '16px' }}
            >
              {meta.label}
            </Tag>
            <Tooltip title={item.key}>
              <span
                style={{
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                  fontFamily: 'monospace',
                }}
              >
                {displayLabel ?? item.key}
              </span>
            </Tooltip>
          </div>
        </div>
        <Typography.Text type="secondary" style={{ fontSize: 10, flexShrink: 0 }}>
          {item.ttl === -1 ? '∞' : formatTtl(item.ttl)}
        </Typography.Text>
      </div>
    );
  };

  const renderRedisTreeNodes = (nodes: RedisTreeNode[], depth = 0): React.ReactNode =>
    nodes.map((node) => {
      if (!node.isFolder) {
        return renderRedisLeaf(node.item, node.label, depth);
      }
      const isOpen = Boolean(expandedFolders[node.id]);
      const sep = settings.redisKeySeparator || ':';
      const rawPrefix = `${node.id.replace(/^folder:/, '')}${sep}`;
      return (
        <div key={node.id}>
          <div
            className="sidebar-folder"
            style={{ paddingLeft: 8 + depth * 14 }}
            onClick={() => toggleFolder(node.id)}
          >
            <Space size={6} style={{ minWidth: 0, flex: 1 }}>
              {isOpen ? (
                <FolderOpenOutlined style={{ color: '#f59e0b', flexShrink: 0 }} />
              ) : (
                <FolderOutlined style={{ color: '#f59e0b', flexShrink: 0 }} />
              )}
              <span
                style={{
                  fontFamily: 'monospace',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                }}
              >
                {node.label}
              </span>
            </Space>
            <Space size={2} style={{ flexShrink: 0 }}>
              <Tag style={{ margin: 0, fontSize: 10, lineHeight: '16px' }}>{node.keyCount}</Tag>
              <Dropdown
                trigger={['click']}
                menu={{
                  items: [
                    {
                      key: 'ttl',
                      icon: <ClockCircleOutlined />,
                      label: `批量设置 "${rawPrefix}*" 过期时间`,
                      onClick: ({ domEvent }) => {
                        domEvent.stopPropagation();
                        setPrefixTtlVal(3600);
                        setPrefixTtlModal({ prefix: rawPrefix, count: node.keyCount });
                      },
                    },
                    {
                      key: 'del',
                      icon: <DeleteOutlined />,
                      danger: true,
                      label: `批量删除 "${rawPrefix}*" 下全部 Key`,
                      onClick: ({ domEvent }) => {
                        domEvent.stopPropagation();
                        setPendingPrefixDelete({ prefix: rawPrefix, count: node.keyCount });
                      },
                    },
                  ],
                }}
              >
                <Button
                  type="text"
                  size="small"
                  style={{ padding: '0 2px', height: 20 }}
                  icon={<MoreOutlined />}
                  onClick={(e) => e.stopPropagation()}
                />
              </Dropdown>
            </Space>
          </div>
          {isOpen && renderRedisTreeNodes(node.children, depth + 1)}
        </div>
      );
    });

  return (
    <aside className="app-sidebar">
      {/* Connection Switcher */}
      <div className="sidebar-section">
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            marginBottom: 8,
          }}
        >
          <Typography.Text strong style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
            数据源连接 ({connections.length})
          </Typography.Text>
          <Button type="primary" size="small" icon={<PlusOutlined />} onClick={onOpenNewConnection}>
            新建连接
          </Button>
        </div>

        <Select
          style={{ width: '100%' }}
          placeholder="选择已保存的连接..."
          value={activeConnectionId ?? undefined}
          onChange={(val) => void handleSelectConn(val)}
          notFoundContent="暂无连接，请先点击新建连接"
          options={connections.map((c) => ({
            value: c.id,
            label: (
              <div className="select-option-row">
                <span className="select-option-title" style={{ fontWeight: 500 }}>
                  {c.name}
                </span>
                <span className="select-option-meta">
                  {c.ssh?.enabled && (
                    <Tag color="green" style={{ margin: 0 }}>
                      SSH
                    </Tag>
                  )}
                  <Tag
                    color={
                      c.type === 'mysql'
                        ? 'geekblue'
                        : c.type === 'postgres'
                          ? 'purple'
                          : c.type === 'sqlite'
                            ? 'cyan'
                            : 'volcano'
                    }
                    style={{ margin: 0 }}
                  >
                    {c.type === 'postgres' ? 'PG' : c.type === 'sqlite' ? 'SQLITE' : c.type.toUpperCase()}
                  </Tag>
                  <Tag color={ENV_COLOR[c.env]} style={{ margin: 0 }}>
                    {c.env}
                  </Tag>
                </span>
              </div>
            ),
          }))}
        />

        {activeConn && (
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              marginTop: 8,
              fontSize: 12,
              color: 'var(--text-muted)',
            }}
          >
            <Tooltip
              title={
                activeConn.type === 'sqlite'
                  ? activeConn.filePath || ''
                  : activeConn.ssh?.enabled
                    ? `SSH→ ${activeConn.host}:${activeConn.port}`
                    : `${activeConn.host}:${activeConn.port}`
              }
            >
              <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {activeConn.type === 'sqlite'
                  ? (activeConn.filePath || '').split(/[\\/]/).pop() || 'SQLite 本地文件'
                  : activeConn.ssh?.enabled
                    ? `SSH→ ${activeConn.host}:${activeConn.port}`
                    : `${activeConn.host}:${activeConn.port}`}
              </span>
            </Tooltip>
            <Space size={2}>
              <Tooltip title="复制此连接">
                <Button
                  type="text"
                  size="small"
                  icon={<CopyOutlined />}
                  onClick={() => void handleCloneConn(activeConn.id)}
                />
              </Tooltip>
              <Tooltip title="编辑连接">
                <Button
                  type="text"
                  size="small"
                  icon={<EditOutlined />}
                  onClick={() => onEditConnection(activeConn)}
                />
              </Tooltip>
              <Popconfirm
                title="删除此连接配置？"
                description="仅删除本地保存的配置，不影响远程数据库。"
                onConfirm={() => void handleDeleteConn(activeConn.id)}
              >
                <Tooltip title="删除连接">
                  <Button type="text" size="small" danger icon={<DeleteOutlined />} />
                </Tooltip>
              </Popconfirm>
            </Space>
          </div>
        )}
      </div>

      {/* Database Selector */}
      {isRelational && (
        <div className="sidebar-section">
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              marginBottom: 8,
            }}
          >
            <Space size={4}>
              <DatabaseOutlined style={{ color: '#2563eb' }} />
              <Typography.Text strong style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                数据库
              </Typography.Text>
            </Space>
            <Space size={2}>
              {activeConn?.type === 'mysql' && (
                <Tooltip title={showSystemDbs ? '隐藏系统库' : '显示系统库'}>
                  <Button
                    type="link"
                    size="small"
                    style={{ fontSize: 11, padding: '0 4px' }}
                    onClick={() => setShowSystemDbs((v) => !v)}
                  >
                    {showSystemDbs ? '隐藏系统库' : '系统库'}
                  </Button>
                </Tooltip>
              )}
              {activeDatabase && (
                <Tooltip title="导出整库数据字典 (MD/HTML) 或 SQL 备份">
                  <Button
                    type="text"
                    size="small"
                    icon={<FileTextOutlined />}
                    onClick={() =>
                      setDocExportModal({ open: true, initialTab: 'dictionary' })
                    }
                  />
                </Tooltip>
              )}
              {activeConn?.type !== 'sqlite' && (
                <Tooltip title="新建数据库">
                  <Button
                    type="text"
                    size="small"
                    icon={<PlusOutlined />}
                    onClick={() => {
                      dbForm.setFieldsValue({
                        name: '',
                        charset: sqlDialect === 'postgres' ? 'UTF8' : 'utf8mb4',
                        collation: 'utf8mb4_unicode_ci',
                      });
                      setCreateDbOpen(true);
                    }}
                  />
                </Tooltip>
              )}
              <Tooltip title="刷新库列表">
                <Button
                  type="text"
                  size="small"
                  icon={<ReloadOutlined spin={loadingDatabases} />}
                  onClick={() => void refreshDatabases()}
                />
              </Tooltip>
            </Space>
          </div>

          <Select
            style={{ width: '100%' }}
            showSearch
            optionFilterProp="value"
            loading={loadingDatabases}
            placeholder="请选择要操作的数据库"
            value={activeDatabase ?? undefined}
            onChange={(db) => void selectDatabase(db)}
            options={visibleDatabases.map((d) => ({
              value: d.name,
              label: (
                <div className="select-option-row">
                  <span className="select-option-title">{d.name}</span>
                  {d.tableCount !== undefined && (
                    <span className="select-option-meta">{d.tableCount} 表</span>
                  )}
                </div>
              ),
            }))}
          />
        </div>
      )}

      {/* Redis Logical DB Selector */}
      {activeConn?.type === 'redis' && (
        <div className="sidebar-section">
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              marginBottom: 8,
            }}
          >
            <Space size={4}>
              <KeyOutlined style={{ color: '#ea580c' }} />
              <Typography.Text strong style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                Redis 逻辑库
              </Typography.Text>
            </Space>
            <Tooltip title="刷新逻辑库与 Key 统计">
              <Button
                type="text"
                size="small"
                icon={<ReloadOutlined spin={loadingRedisDbs} />}
                onClick={() => {
                  void refreshRedisDbs();
                  void refreshRedisKeys();
                }}
              />
            </Tooltip>
          </div>

          <Select
            style={{ width: '100%' }}
            loading={loadingRedisDbs}
            value={activeRedisDb}
            onChange={(db) => void selectRedisDb(db)}
            options={(redisDbs.length > 0
              ? redisDbs
              : Array.from({ length: 16 }, (_, db) => ({ db, keys: 0, expires: 0 }))
            ).map((d) => ({
              value: d.db,
              label: (
                <div className="select-option-row">
                  <span className="select-option-title">DB {d.db}</span>
                  <span className="select-option-meta">{d.keys} Keys</span>
                </div>
              ),
            }))}
          />
        </div>
      )}

      {/* Table or Redis Key List */}
      <div className="sidebar-list">
        {!activeConn ? (
          <Empty
            image={Empty.PRESENTED_IMAGE_SIMPLE}
            description="请先新建或选择一个连接"
            style={{ marginTop: 48 }}
          />
        ) : activeConn.type === 'redis' ? (
          <>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 6,
                marginBottom: 8,
                padding: '0 2px',
              }}
            >
              <Input
                size="small"
                allowClear
                prefix={<SearchOutlined style={{ color: '#94a3b8' }} />}
                placeholder="搜索模式如 user:*"
                value={redisPattern}
                onChange={(e) => setRedisPattern(e.target.value)}
                onPressEnter={() => void refreshRedisKeys()}
              />
              <Tooltip title={settings.redisTreeView ? '切换为平铺列表' : '切换为前缀树形分组'}>
                <Button
                  size="small"
                  type={settings.redisTreeView ? 'primary' : 'default'}
                  ghost={settings.redisTreeView}
                  icon={settings.redisTreeView ? <ApartmentOutlined /> : <UnorderedListOutlined />}
                  onClick={() => void updateSettings({ redisTreeView: !settings.redisTreeView })}
                />
              </Tooltip>
              <Tooltip title="重新扫描 Key">
                <Button
                  size="small"
                  icon={<ReloadOutlined spin={loadingRedisKeys} />}
                  onClick={() => void refreshRedisKeys()}
                />
              </Tooltip>
            </div>

            <Button
              type="dashed"
              block
              size="small"
              icon={<PlusOutlined />}
              style={{ marginBottom: 8, borderColor: '#fdba74', color: '#ea580c' }}
              onClick={triggerCreateRedisKey}
            >
              点选新增 Redis Key
            </Button>

            <Spin spinning={loadingRedisKeys}>
              {redisKeys.length === 0 ? (
                <Empty
                  image={Empty.PRESENTED_IMAGE_SIMPLE}
                  description={`DB ${activeRedisDb} 暂无匹配的 Key`}
                  style={{ marginTop: 24 }}
                />
              ) : settings.redisTreeView ? (
                renderRedisTreeNodes(redisKeyTree)
              ) : (
                redisKeys.map((item) => renderRedisLeaf(item))
              )}
            </Spin>
          </>
        ) : !activeDatabase ? (
          <Empty
            image={Empty.PRESENTED_IMAGE_SIMPLE}
            description="请选择上方数据库"
            style={{ marginTop: 48 }}
          />
        ) : (
          <>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 6,
                marginBottom: 8,
                padding: '0 2px',
              }}
            >
              <Input
                size="small"
                allowClear
                prefix={<SearchOutlined style={{ color: '#94a3b8' }} />}
                placeholder="搜索表名或注释..."
                value={tableSearch}
                onChange={(e) => setTableSearch(e.target.value)}
              />
              <Tooltip title="刷新数据表">
                <Button
                  size="small"
                  icon={<ReloadOutlined spin={loadingTables} />}
                  onClick={() => void refreshTables()}
                />
              </Tooltip>
            </div>

            <Button
              type="dashed"
              block
              size="small"
              icon={<PlusOutlined />}
              style={{ marginBottom: 8, borderColor: '#93c5fd', color: '#2563eb' }}
              onClick={openCreateTableDesigner}
            >
              点选新建数据表
            </Button>

            <Spin spinning={loadingTables}>
              {filteredTables.length === 0 ? (
                <Empty
                  image={Empty.PRESENTED_IMAGE_SIMPLE}
                  description={tables.length === 0 ? '该库暂无数据表' : '没有匹配的数据表'}
                  style={{ marginTop: 24 }}
                />
              ) : (
                filteredTables.map((t) => {
                  const isActive = activeTable === t.name;
                  return (
                    <div
                      key={t.name}
                      className={`sidebar-item ${isActive ? 'active' : ''}`}
                      onClick={() => void selectTable(t.name)}
                    >
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <div
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: 6,
                            fontSize: 13,
                          }}
                        >
                          <TableOutlined style={{ fontSize: 12, opacity: 0.75, flexShrink: 0 }} />
                          <span
                            style={{
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                              whiteSpace: 'nowrap',
                            }}
                          >
                            {t.name}
                          </span>
                        </div>
                        {t.comment && (
                          <div
                            style={{
                              fontSize: 11,
                              color: 'var(--text-muted)',
                              paddingLeft: 18,
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                              whiteSpace: 'nowrap',
                            }}
                          >
                            {t.comment}
                          </div>
                        )}
                      </div>

                      <Dropdown
                        trigger={['click']}
                        menu={{
                          items: [
                            {
                              key: 'alter',
                              icon: <ToolOutlined />,
                              label: '设计 / 修改表结构',
                              onClick: ({ domEvent }) => {
                                domEvent.stopPropagation();
                                void openAlterTableDesigner(t.name);
                              },
                            },
                            {
                              key: 'mock',
                              icon: <ExperimentOutlined />,
                              label: '批量造测试数据',
                              onClick: ({ domEvent }) => {
                                domEvent.stopPropagation();
                                void selectTable(t.name, 'mock');
                              },
                            },
                            {
                              key: 'clone-struct',
                              icon: <CopyOutlined />,
                              label: '复制表结构 (LIKE)',
                              onClick: ({ domEvent }) => {
                                domEvent.stopPropagation();
                                setCloneNewName(`${t.name}_copy`);
                                setCloneTableTarget({ table: t, withData: false });
                              },
                            },
                            {
                              key: 'clone-all',
                              icon: <CopyOutlined />,
                              label: '复制表结构 + 全部数据',
                              onClick: ({ domEvent }) => {
                                domEvent.stopPropagation();
                                setCloneNewName(`${t.name}_bak`);
                                setCloneTableTarget({ table: t, withData: true });
                              },
                            },
                            {
                              key: 'export-dict',
                              icon: <FileTextOutlined />,
                              label: '导出该表数据字典 (MD/HTML)',
                              onClick: ({ domEvent }) => {
                                domEvent.stopPropagation();
                                setDocExportModal({
                                  open: true,
                                  initialTables: [t.name],
                                  initialTab: 'dictionary',
                                });
                              },
                            },
                            {
                              key: 'export-sql',
                              icon: <DownloadOutlined />,
                              label: '导出该表 SQL 备份 (.sql)',
                              onClick: ({ domEvent }) => {
                                domEvent.stopPropagation();
                                setDocExportModal({
                                  open: true,
                                  initialTables: [t.name],
                                  initialTab: 'sql_backup',
                                });
                              },
                            },
                            { type: 'divider' },
                            {
                              key: 'truncate',
                              label: '清空表数据 (TRUNCATE)',
                              danger: true,
                              onClick: ({ domEvent }) => {
                                domEvent.stopPropagation();
                                handleDropOrTruncate(t, 'TRUNCATE');
                              },
                            },
                            {
                              key: 'drop',
                              icon: <DeleteOutlined />,
                              label: '删除数据表 (DROP)',
                              danger: true,
                              onClick: ({ domEvent }) => {
                                domEvent.stopPropagation();
                                handleDropOrTruncate(t, 'DROP');
                              },
                            },
                          ],
                        }}
                      >
                        <Button
                          type="text"
                          size="small"
                          icon={<MoreOutlined />}
                          onClick={(e) => e.stopPropagation()}
                        />
                      </Dropdown>
                    </div>
                  );
                })
              )}
            </Spin>
          </>
        )}
      </div>

      {/* Create Database Modal */}
      <Modal
        open={createDbOpen}
        title={sqlDialect === 'postgres' ? '新建 PostgreSQL 数据库' : '新建 MySQL 数据库'}
        onCancel={() => setCreateDbOpen(false)}
        onOk={handleCreateDatabase}
        confirmLoading={creatingDb}
        okText="创建数据库"
      >
        <Form form={dbForm} layout="vertical">
          <Form.Item
            label="数据库名称"
            name="name"
            rules={[
              { required: true, message: '请输入数据库名称' },
              { pattern: /^[a-zA-Z0-9_]+$/, message: '建议使用字母、数字、下划线' },
            ]}
          >
            <Input placeholder="例如：biz_dev_db" />
          </Form.Item>
          {sqlDialect === 'mysql' ? (
            <>
              <Form.Item label="字符集 (Charset)" name="charset" rules={[{ required: true }]}>
                <Select
                  options={[
                    { value: 'utf8mb4', label: 'utf8mb4（推荐，完整支持 Emoji 与中文）' },
                    { value: 'utf8', label: 'utf8' },
                  ]}
                />
              </Form.Item>
              <Form.Item label="排序规则 (Collation)" name="collation" rules={[{ required: true }]}>
                <Select
                  options={[
                    { value: 'utf8mb4_unicode_ci', label: 'utf8mb4_unicode_ci（推荐）' },
                    { value: 'utf8mb4_general_ci', label: 'utf8mb4_general_ci' },
                    { value: 'utf8mb4_0900_ai_ci', label: 'utf8mb4_0900_ai_ci (MySQL 8)' },
                  ]}
                />
              </Form.Item>
            </>
          ) : (
            <Form.Item label="字符编码 (Encoding)" name="charset" rules={[{ required: true }]}>
              <Select options={[{ value: 'UTF8', label: 'UTF8（推荐）' }]} />
            </Form.Item>
          )}
        </Form>
      </Modal>
      <SqlPreviewModal
        open={Boolean(pendingDangerTable)}
        title={
          pendingDangerTable?.action === 'DROP'
            ? `危险操作：确认删除表 ${pendingDangerTable.table.name}？`
            : `危险操作：确认清空表 ${pendingDangerTable?.table.name ?? ''} 全部数据？`
        }
        sql={pendingDangerTable?.sql ?? ''}
        env={activeConn?.env}
        danger
        confirmKeyword={pendingDangerTable?.table.name}
        confirmText={pendingDangerTable?.action === 'DROP' ? '确认删除表' : '确认清空表'}
        loading={executingTableDanger}
        onCancel={() => setPendingDangerTable(null)}
        onConfirm={handleConfirmDangerTable}
      />

      {/* Clone Table Modal */}
      <Modal
        open={Boolean(cloneTableTarget)}
        title={
          cloneTableTarget?.withData
            ? `复制表结构与数据：${cloneTableTarget.table.name}`
            : `复制表结构 (LIKE)：${cloneTableTarget?.table.name ?? ''}`
        }
        confirmLoading={cloningTable}
        onCancel={() => setCloneTableTarget(null)}
        onOk={() => void handleConfirmCloneTable()}
        okText="确认复制建表"
      >
        <Space direction="vertical" style={{ width: '100%' }} size={10}>
          <Typography.Text type="secondary">新表名称：</Typography.Text>
          <Input
            value={cloneNewName}
            onChange={(e) => setCloneNewName(e.target.value)}
            placeholder="输入新表名"
            onPressEnter={() => void handleConfirmCloneTable()}
          />
          {cloneTableTarget && activeDatabase && cloneNewName.trim() && (
            <pre className="sql-code-box sql-code-box-compact">
              {(() => {
                const src = qualifyTable(activeDatabase, cloneTableTarget.table.name, sqlDialect);
                const dst = qualifyTable(activeDatabase, cloneNewName.trim(), sqlDialect);
                const likeSql =
                  sqlDialect === 'postgres'
                    ? `CREATE TABLE ${dst} (LIKE ${src} INCLUDING ALL);`
                    : `CREATE TABLE ${dst} LIKE ${src};`;
                return cloneTableTarget.withData
                  ? `${likeSql}\nINSERT INTO ${dst} SELECT * FROM ${src};`
                  : likeSql;
              })()}
            </pre>
          )}
        </Space>
      </Modal>

      {/* Redis Prefix Batch TTL Modal */}
      <Modal
        open={Boolean(prefixTtlModal)}
        title={`按前缀批量设置 TTL：${prefixTtlModal?.prefix ?? ''}*`}
        confirmLoading={prefixTtlSubmitting}
        onCancel={() => setPrefixTtlModal(null)}
        onOk={() => void handleConfirmPrefixTtl()}
        okText="确认批量设置"
      >
        <Space direction="vertical" style={{ width: '100%' }} size={12}>
          <Typography.Text type="secondary">
            将通过 SCAN 匹配 DB {activeRedisDb} 下所有以 <Typography.Text code>{prefixTtlModal?.prefix}</Typography.Text> 开头的 Key（最多 10,000 个）并批量更新 TTL：
          </Typography.Text>
          <Space wrap>
            <InputNumber
              min={-1}
              style={{ width: 130 }}
              value={prefixTtlVal}
              onChange={(v) => setPrefixTtlVal(v ?? -1)}
              addonAfter="秒"
            />
            {[
              { label: '永不过期', v: -1 },
              { label: '5 分钟', v: 300 },
              { label: '1 小时', v: 3600 },
              { label: '1 天', v: 86400 },
            ].map((p) => (
              <Button
                key={p.v}
                size="small"
                type={prefixTtlVal === p.v ? 'primary' : 'default'}
                onClick={() => setPrefixTtlVal(p.v)}
              >
                {p.label}
              </Button>
            ))}
          </Space>
        </Space>
      </Modal>

      {/* Redis Prefix Batch Delete Confirm Modal */}
      <SqlPreviewModal
        open={Boolean(pendingPrefixDelete)}
        title={`危险操作：批量删除前缀 "${pendingPrefixDelete?.prefix ?? ''}*" 下全部 Key`}
        sql={`SELECT ${activeRedisDb}\n# SCAN MATCH "${pendingPrefixDelete?.prefix ?? ''}*" -> DEL (预计影响约 ${pendingPrefixDelete?.count ?? 0}+ 个 Key)`}
        env={activeConn?.env}
        danger
        confirmKeyword={pendingPrefixDelete?.prefix.replace(/:$/, '') || 'DELETE'}
        confirmText="确认按前缀批量删除"
        loading={prefixDeleting}
        onCancel={() => setPendingPrefixDelete(null)}
        onConfirm={handleConfirmPrefixDelete}
      />

      {activeConnectionId && activeDatabase && isRelational && (
        <DataDictionaryModal
          open={docExportModal.open}
          connectionId={activeConnectionId}
          database={activeDatabase}
          dialect={sqlDialect}
          tables={tables}
          initialTables={docExportModal.initialTables}
          initialTab={docExportModal.initialTab}
          onClose={() => setDocExportModal({ open: false })}
        />
      )}
    </aside>
  );
};
