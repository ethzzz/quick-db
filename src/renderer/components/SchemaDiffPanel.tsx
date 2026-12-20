import React, { useEffect, useMemo, useState } from 'react';
import {
  Alert,
  Button,
  Checkbox,
  Col,
  Empty,
  Input,
  Row,
  Select,
  Space,
  Spin,
  Table,
  Tag,
  Typography,
  message,
} from 'antd';
import {
  CheckCircleOutlined,
  CopyOutlined,
  DiffOutlined,
  DownloadOutlined,
  PlayCircleOutlined,
  SearchOutlined,
  SwapOutlined,
} from '@ant-design/icons';
import type { DatabaseInfo, EnvironmentTag, SqlDialect } from '@shared/types';
import { toSqlDialect } from '@shared/sqlBuilder';
import {
  diffDatabaseSchemas,
  type DatabaseDiffReport,
  type TableDiffItem,
  type TableDiffStatus,
} from '@shared/schemaDiff';
import { getApi, unwrap } from '@renderer/api/client';
import { useAppStore } from '@renderer/store/useAppStore';
import { SqlPreviewModal } from './SqlPreviewModal';

const ENV_COLOR: Record<EnvironmentTag, string> = {
  local: 'blue',
  dev: 'cyan',
  test: 'purple',
  staging: 'orange',
  prod: 'red',
};

const STATUS_META: Record<TableDiffStatus, { label: string; color: string }> = {
  create_table: { label: '目标缺失（需新建）', color: 'green' },
  alter_table: { label: '结构有差异（需修改）', color: 'orange' },
  extra_in_target: { label: '目标多余表', color: 'magenta' },
  identical: { label: '结构一致', color: 'default' },
};

export const SchemaDiffPanel: React.FC = () => {
  const {
    connections,
    activeConnectionId,
    activeDatabase,
    refreshTables,
    refreshHistory,
  } = useAppStore();

  const activeConn = connections.find((c) => c.id === activeConnectionId);
  const dialect: SqlDialect = toSqlDialect(activeConn?.type);

  // Only list connections matching current engine (MySQL <-> MySQL, PostgreSQL <-> PostgreSQL)
  const compatibleConns = useMemo(
    () => connections.filter((c) => c.type === activeConn?.type),
    [connections, activeConn?.type]
  );

  const [sourceConnId, setSourceConnId] = useState<string | undefined>(activeConnectionId ?? undefined);
  const [sourceDbs, setSourceDbs] = useState<DatabaseInfo[]>([]);
  const [sourceDb, setSourceDb] = useState<string | undefined>(activeDatabase ?? undefined);

  const [targetConnId, setTargetConnId] = useState<string | undefined>(activeConnectionId ?? undefined);
  const [targetDbs, setTargetDbs] = useState<DatabaseInfo[]>([]);
  const [targetDb, setTargetDb] = useState<string | undefined>(undefined);

  const [includeDropExtra, setIncludeDropExtra] = useState(false);
  const [onlyShowDiffs, setOnlyShowDiffs] = useState(true);
  const [searchText, setSearchText] = useState('');
  const [comparing, setComparing] = useState(false);
  const [report, setReport] = useState<DatabaseDiffReport | null>(null);
  const [selectedTableNames, setSelectedTableNames] = useState<string[]>([]);

  const [syncModalOpen, setSyncModalOpen] = useState(false);
  const [syncing, setSyncing] = useState(false);

  // Sync defaults when active connection changes
  useEffect(() => {
    setSourceConnId(activeConnectionId ?? undefined);
    setSourceDb(activeDatabase ?? undefined);
    setTargetConnId(activeConnectionId ?? undefined);
    setTargetDb(undefined);
    setSelectedTableNames([]);
    setSearchText('');
    setReport(null);
  }, [activeConnectionId, activeDatabase]);

  // Load source DBs
  useEffect(() => {
    if (!sourceConnId) {
      setSourceDbs([]);
      return;
    }
    void unwrap(getApi().mysql.listDatabases(sourceConnId))
      .then((dbs) => setSourceDbs(dbs))
      .catch(() => setSourceDbs([]));
  }, [sourceConnId]);

  // Load target DBs (auto-pick 'main' for SQLite cross-file comparison)
  useEffect(() => {
    if (!targetConnId) {
      setTargetDbs([]);
      return;
    }
    const targetProfile = connections.find((c) => c.id === targetConnId);
    void unwrap(getApi().mysql.listDatabases(targetConnId))
      .then((dbs) => {
        setTargetDbs(dbs);
        if (targetProfile?.type === 'sqlite' && dbs.some((d) => d.name === 'main')) {
          setTargetDb('main');
        }
      })
      .catch(() => setTargetDbs([]));
  }, [targetConnId, connections]);

  const targetConn = connections.find((c) => c.id === targetConnId);

  const handleCompare = async () => {
    if (!sourceConnId || !sourceDb || !targetConnId || !targetDb) {
      message.warning('请先完整选择「源连接 / 源库」和「目标连接 / 目标库」');
      return;
    }
    if (sourceConnId === targetConnId && sourceDb === targetDb) {
      message.warning('源库与目标库相同，请选择两个不同的数据库进行对比');
      return;
    }
    setComparing(true);
    try {
      const [srcSchemas, tgtSchemas] = await Promise.all([
        unwrap(getApi().mysql.getDatabaseSchemas(sourceConnId, sourceDb)),
        unwrap(getApi().mysql.getDatabaseSchemas(targetConnId, targetDb)),
      ]);
      const diff = diffDatabaseSchemas(srcSchemas, tgtSchemas, targetDb, dialect, {
        includeDropExtraTables: includeDropExtra,
      });
      setReport(diff);
      const actionable = diff.items
        .filter((i) => i.syncSql.trim() !== '')
        .map((i) => i.tableName);
      setSelectedTableNames(actionable);
      message.success(
        `对比完成：共 ${diff.summary.total} 张表，需新建 ${diff.summary.createCount}，需修改 ${diff.summary.alterCount}`
      );
    } catch (err) {
      message.error(err instanceof Error ? err.message : '表结构对比失败');
    } finally {
      setComparing(false);
    }
  };

  const handleSwap = () => {
    setSourceConnId(targetConnId);
    setSourceDb(targetDb);
    setTargetConnId(sourceConnId);
    setTargetDb(sourceDb);
    setReport(null);
  };

  const selectedSyncPayload = useMemo(() => {
    if (!report) return { sql: '', rollback: '', warnings: [] as string[], hasDangerous: false };
    const picked = new Set(selectedTableNames);
    const chosen = report.items.filter((i) => picked.has(i.tableName) && i.syncSql.trim() !== '');
    const sql = chosen.map((i) => `-- Table: ${i.tableName}\n${i.syncSql}`).join('\n\n');
    const rollback = chosen
      .filter((i) => i.rollbackSql.trim() !== '')
      .map((i) => `-- Rollback: ${i.tableName}\n${i.rollbackSql}`)
      .join('\n\n');
    const warnings = chosen.flatMap((i) => i.warnings);
    const hasDangerous = chosen.some(
      (i) =>
        i.status === 'extra_in_target' ||
        i.columnChanges.some((c) => c.kind === 'dropped')
    );
    return { sql, rollback, warnings, hasDangerous };
  }, [report, selectedTableNames]);

  const handleExecuteSync = async () => {
    if (!targetConnId || !targetDb || !selectedSyncPayload.sql) return;
    setSyncing(true);
    try {
      await unwrap(
        getApi().mysql.executeSql({
          connectionId: targetConnId,
          database: targetDb,
          sql: selectedSyncPayload.sql,
          category: 'SCHEMA_SYNC',
          summary: `表结构同步 (${sourceDb} → ${targetDb}，共 ${selectedTableNames.length} 表)`,
          rollbackHint: selectedSyncPayload.rollback,
        })
      );
      message.success('表结构同步执行成功！');
      setSyncModalOpen(false);
      await refreshTables();
      await refreshHistory();
      await handleCompare();
    } catch (err) {
      message.error(err instanceof Error ? err.message : '表结构同步执行失败');
    } finally {
      setSyncing(false);
    }
  };

  const handleExportSyncSql = async () => {
    if (!selectedSyncPayload.sql) return;
    const dateTag = new Date().toISOString().slice(0, 10);
    const srcConn = connections.find((c) => c.id === sourceConnId);
    const header = [
      `-- ============================================================`,
      `-- QuickDB Schema Sync Approval Script`,
      `-- Source: ${srcConn?.name ?? sourceConnId} (${srcConn?.env ?? ''}) / ${sourceDb ?? ''}`,
      `-- Target: ${targetConn?.name ?? targetConnId} (${targetConn?.env ?? ''}) / ${targetDb ?? ''}`,
      `-- Selected Tables: ${selectedTableNames.length}`,
      `-- Generated At: ${new Date().toISOString()}`,
      `-- ============================================================`,
      '',
    ].join('\n');
    try {
      const res = await unwrap(
        getApi().system.saveTextFile({
          title: '导出表结构同步审批脚本 (.sql)',
          defaultName: `schema-sync-${sourceDb || 'src'}-to-${targetDb || 'target'}-${dateTag}.sql`,
          content: `${header}${selectedSyncPayload.sql}\n`,
          filterName: 'SQL 脚本文件',
          extensions: ['sql'],
        })
      );
      if (!res.canceled) {
        message.success(`已导出同步审批 SQL 脚本到 ${res.filePath}`);
      }
    } catch (err) {
      message.error(err instanceof Error ? err.message : '导出同步 SQL 失败');
    }
  };

  const visibleItems = useMemo(() => {
    if (!report) return [];
    const base = onlyShowDiffs ? report.items.filter((i) => i.status !== 'identical') : report.items;
    const q = searchText.trim().toLowerCase();
    if (!q) return base;
    return base.filter(
      (i) =>
        i.tableName.toLowerCase().includes(q) ||
        i.columnChanges.some((c) => c.name.toLowerCase().includes(q)) ||
        i.indexChanges.some((idx) => idx.name.toLowerCase().includes(q))
    );
  }, [report, onlyShowDiffs, searchText]);

  if (!activeConnectionId) {
    return (
      <div className="card-panel">
        <Empty description="请先选择 MySQL、PostgreSQL 或 SQLite 连接" />
      </div>
    );
  }

  return (
    <Space direction="vertical" style={{ width: '100%' }} size={12}>
      {/* Source vs Target Selector */}
      <div className="card-panel">
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: 8,
            marginBottom: 12,
          }}
        >
          <Space>
            <Tag color="geekblue" icon={<DiffOutlined />} style={{ fontSize: 13 }}>
              跨环境表结构对比与同步 (Schema Diff)
            </Tag>
            <Typography.Text type="secondary" style={{ fontSize: 12 }}>
              以「源库」为基准，自动计算让「目标库」追平的 DDL 脚本
            </Typography.Text>
          </Space>
          <Space>
            <Checkbox
              checked={includeDropExtra}
              onChange={(e) => setIncludeDropExtra(e.target.checked)}
            >
              生成目标多余表 DROP 语句
            </Checkbox>
            <Button icon={<SwapOutlined />} onClick={handleSwap}>
              互换源/目标
            </Button>
            <Button
              type="primary"
              icon={<DiffOutlined />}
              loading={comparing}
              onClick={() => void handleCompare()}
            >
              开始对比
            </Button>
          </Space>
        </div>

        <Row gutter={12} align="middle">
          <Col xs={24} md={11}>
            <div className="subtle-surface" style={{ padding: '10px 12px' }}>
              <Typography.Text strong style={{ display: 'block', marginBottom: 8, fontSize: 12 }}>
                源库（基准结构 Source）
              </Typography.Text>
              <Row gutter={8}>
                <Col span={12}>
                  <Select
                    style={{ width: '100%' }}
                    placeholder="选择源连接"
                    value={sourceConnId}
                    onChange={(v) => {
                      setSourceConnId(v);
                      setSourceDb(undefined);
                    }}
                    options={compatibleConns.map((c) => ({
                      value: c.id,
                      label: (
                        <div className="select-option-row">
                          <span className="select-option-title">{c.name}</span>
                          <Tag color={ENV_COLOR[c.env]} style={{ margin: 0 }}>
                            {c.env}
                          </Tag>
                        </div>
                      ),
                    }))}
                  />
                </Col>
                <Col span={12}>
                  <Select
                    style={{ width: '100%' }}
                    showSearch
                    placeholder="选择源数据库"
                    value={sourceDb}
                    onChange={setSourceDb}
                    options={sourceDbs.map((d) => ({ value: d.name, label: d.name }))}
                  />
                </Col>
              </Row>
            </div>
          </Col>

          <Col xs={24} md={2} style={{ textAlign: 'center', fontWeight: 700, fontSize: 18 }}>
            →
          </Col>

          <Col xs={24} md={11}>
            <div className="subtle-surface" style={{ padding: '10px 12px' }}>
              <Typography.Text strong style={{ display: 'block', marginBottom: 8, fontSize: 12 }}>
                目标库（待同步 Target）
              </Typography.Text>
              <Row gutter={8}>
                <Col span={12}>
                  <Select
                    style={{ width: '100%' }}
                    placeholder="选择目标连接"
                    value={targetConnId}
                    onChange={(v) => {
                      setTargetConnId(v);
                      setTargetDb(undefined);
                    }}
                    options={compatibleConns.map((c) => ({
                      value: c.id,
                      label: (
                        <div className="select-option-row">
                          <span className="select-option-title">{c.name}</span>
                          <Tag color={ENV_COLOR[c.env]} style={{ margin: 0 }}>
                            {c.env}
                          </Tag>
                        </div>
                      ),
                    }))}
                  />
                </Col>
                <Col span={12}>
                  <Select
                    style={{ width: '100%' }}
                    showSearch
                    placeholder="选择目标数据库"
                    value={targetDb}
                    onChange={setTargetDb}
                    options={targetDbs.map((d) => ({ value: d.name, label: d.name }))}
                  />
                </Col>
              </Row>
            </div>
          </Col>
        </Row>
      </div>

      {/* Diff Results */}
      <Spin spinning={comparing}>
        {!report ? (
          <div className="card-panel" style={{ padding: 48 }}>
            <Empty description="选择源库与目标库后，点击「开始对比」即可可视化查看所有字段与索引差异" />
          </div>
        ) : (
          <Space direction="vertical" style={{ width: '100%' }} size={12}>
            <div className="card-panel">
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  flexWrap: 'wrap',
                  gap: 10,
                  marginBottom: 12,
                }}
              >
                <Space wrap>
                  <Tag color="green">需新建：{report.summary.createCount}</Tag>
                  <Tag color="orange">需变更：{report.summary.alterCount}</Tag>
                  <Tag color="magenta">目标多余：{report.summary.extraCount}</Tag>
                  <Tag icon={<CheckCircleOutlined />}>一致：{report.summary.identicalCount}</Tag>
                  <Input
                    size="small"
                    allowClear
                    style={{ width: 190 }}
                    prefix={<SearchOutlined style={{ color: 'var(--text-muted)' }} />}
                    placeholder="过滤表名或变更字段..."
                    value={searchText}
                    onChange={(e) => setSearchText(e.target.value)}
                  />
                  <Checkbox
                    checked={onlyShowDiffs}
                    onChange={(e) => setOnlyShowDiffs(e.target.checked)}
                  >
                    仅显示有差异的表
                  </Checkbox>
                </Space>

                <Space wrap>
                  <Button
                    icon={<CopyOutlined />}
                    disabled={!selectedSyncPayload.sql}
                    onClick={async () => {
                      await navigator.clipboard.writeText(selectedSyncPayload.sql);
                      message.success('已复制同步 SQL 脚本');
                    }}
                  >
                    复制选中同步 SQL
                  </Button>
                  <Button
                    icon={<DownloadOutlined />}
                    disabled={!selectedSyncPayload.sql}
                    onClick={() => void handleExportSyncSql()}
                  >
                    导出同步 .sql 脚本
                  </Button>
                  <Button
                    type="primary"
                    danger={targetConn?.env === 'prod'}
                    icon={<PlayCircleOutlined />}
                    disabled={!selectedSyncPayload.sql}
                    onClick={() => setSyncModalOpen(true)}
                  >
                    预览并同步选中表 ({selectedTableNames.length})
                  </Button>
                </Space>
              </div>

              {report.summary.createCount === 0 &&
                report.summary.alterCount === 0 &&
                report.summary.extraCount === 0 && (
                  <Alert
                    type="success"
                    showIcon
                    style={{ marginBottom: 12 }}
                    message="源库与目标库的表结构完全一致，无需执行任何同步变更！"
                  />
                )}

              <Table<TableDiffItem>
                rowKey="tableName"
                size="small"
                dataSource={visibleItems}
                pagination={{ pageSize: 15 }}
                rowSelection={{
                  selectedRowKeys: selectedTableNames,
                  onChange: (keys) => setSelectedTableNames(keys.map(String)),
                  getCheckboxProps: (rec) => ({ disabled: rec.syncSql.trim() === '' }),
                }}
                expandable={{
                  expandedRowRender: (item) => (
                    <Space direction="vertical" style={{ width: '100%' }} size={8}>
                      {item.columnChanges.length > 0 && (
                        <div>
                          <Typography.Text strong style={{ fontSize: 12, display: 'block', marginBottom: 4 }}>
                            字段差异明细：
                          </Typography.Text>
                          <Space direction="vertical" size={4} style={{ width: '100%' }}>
                            {item.columnChanges.map((c) => (
                              <div key={`${c.kind}-${c.name}`} style={{ fontSize: 12 }}>
                                <Tag
                                  color={
                                    c.kind === 'added'
                                      ? 'green'
                                      : c.kind === 'modified'
                                        ? 'orange'
                                        : 'red'
                                  }
                                >
                                  {c.kind === 'added' ? '+ 新增' : c.kind === 'modified' ? '~ 修改' : '- 删除'}
                                </Tag>
                                <Typography.Text code>{c.name}</Typography.Text>{' '}
                                {c.differences ? (
                                  <Typography.Text type="secondary">
                                    {c.differences.join('；')}
                                  </Typography.Text>
                                ) : (
                                  <Typography.Text type="secondary">
                                    {c.sourceSummary || c.targetSummary}
                                  </Typography.Text>
                                )}
                              </div>
                            ))}
                          </Space>
                        </div>
                      )}

                      {item.indexChanges.length > 0 && (
                        <div>
                          <Typography.Text strong style={{ fontSize: 12, display: 'block', marginBottom: 4 }}>
                            索引差异明细：
                          </Typography.Text>
                          {item.indexChanges.map((i) => (
                            <div key={`${i.kind}-${i.name}`} style={{ fontSize: 12, marginBottom: 2 }}>
                              <Tag
                                color={
                                  i.kind === 'added'
                                    ? 'green'
                                    : i.kind === 'modified'
                                      ? 'orange'
                                      : 'red'
                                }
                              >
                                {i.kind === 'added' ? '+ 新增索引' : i.kind === 'modified' ? '~ 修改索引' : '- 删除索引'}
                              </Tag>
                              <Typography.Text code>{i.name}</Typography.Text>{' '}
                              <Typography.Text type="secondary">
                                {i.sourceSummary || i.targetSummary}
                              </Typography.Text>
                            </div>
                          ))}
                        </div>
                      )}

                      {item.syncSql && (
                        <pre className="sql-code-box sql-code-box-compact">{item.syncSql}</pre>
                      )}
                    </Space>
                  ),
                }}
                columns={[
                  {
                    title: '表名',
                    dataIndex: 'tableName',
                    width: 220,
                    render: (name: string) => (
                      <Typography.Text strong style={{ fontFamily: 'monospace' }}>
                        {name}
                      </Typography.Text>
                    ),
                  },
                  {
                    title: '差异状态',
                    dataIndex: 'status',
                    width: 175,
                    render: (st: TableDiffStatus) => (
                      <Tag color={STATUS_META[st].color}>{STATUS_META[st].label}</Tag>
                    ),
                  },
                  {
                    title: '变更摘要',
                    render: (_, item) => {
                      if (item.status === 'identical') {
                        return <Typography.Text type="secondary">无差异</Typography.Text>;
                      }
                      if (item.status === 'create_table') {
                        return (
                          <Typography.Text type="secondary">
                            新建完整表结构（{item.columnChanges.length} 字段，{item.indexChanges.length} 索引）
                          </Typography.Text>
                        );
                      }
                      if (item.status === 'extra_in_target') {
                        return (
                          <Typography.Text type="secondary">
                            {includeDropExtra ? '勾选后将 DROP 删除该表' : '默认保留（勾选上方选项可生成 DROP）'}
                          </Typography.Text>
                        );
                      }
                      const addC = item.columnChanges.filter((c) => c.kind === 'added').length;
                      const modC = item.columnChanges.filter((c) => c.kind === 'modified').length;
                      const delC = item.columnChanges.filter((c) => c.kind === 'dropped').length;
                      return (
                        <Space size={6} wrap>
                          {addC > 0 && <Tag color="green">+{addC} 列</Tag>}
                          {modC > 0 && <Tag color="orange">~{modC} 列</Tag>}
                          {delC > 0 && <Tag color="red">-{delC} 列</Tag>}
                          {item.indexChanges.length > 0 && (
                            <Tag color="purple">索引变更 {item.indexChanges.length}</Tag>
                          )}
                          {item.commentChanged && <Tag>表注释变更</Tag>}
                        </Space>
                      );
                    },
                  },
                ]}
              />
            </div>

            {selectedSyncPayload.sql && (
              <div className="card-panel">
                <Typography.Text strong style={{ display: 'block', marginBottom: 8 }}>
                  合并同步 SQL 预览（目标：{targetConn?.name} / {targetDb}）
                </Typography.Text>
                <pre className="sql-code-box sql-code-box-compact">{selectedSyncPayload.sql}</pre>
              </div>
            )}
          </Space>
        )}
      </Spin>

      <SqlPreviewModal
        open={syncModalOpen}
        title={`确认同步表结构到 ${targetConn?.name ?? ''} / ${targetDb ?? ''}`}
        sql={selectedSyncPayload.sql}
        rollbackHint={selectedSyncPayload.rollback}
        warnings={selectedSyncPayload.warnings}
        env={targetConn?.env}
        danger={selectedSyncPayload.hasDangerous}
        confirmKeyword={targetDb}
        confirmText="确认执行表结构同步"
        loading={syncing}
        onCancel={() => setSyncModalOpen(false)}
        onConfirm={handleExecuteSync}
      />
    </Space>
  );
};
