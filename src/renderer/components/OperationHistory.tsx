import React, { useMemo, useState } from 'react';
import {
  Button,
  Input,
  Popconfirm,
  Select,
  Space,
  Table,
  Tag,
  Typography,
  message,
} from 'antd';
import {
  CopyOutlined,
  DeleteOutlined,
  HistoryOutlined,
  PlayCircleOutlined,
  ReloadOutlined,
  SearchOutlined,
} from '@ant-design/icons';
import dayjs from 'dayjs';
import type { EnvironmentTag, OperationCategory, OperationLog } from '@shared/types';
import { isRelationalType } from '@shared/sqlBuilder';
import { getApi, unwrap } from '@renderer/api/client';
import { useAppStore } from '@renderer/store/useAppStore';

const CATEGORY_LABELS: Record<OperationCategory, { label: string; color: string }> = {
  CREATE_DATABASE: { label: '新建库', color: 'cyan' },
  CREATE_TABLE: { label: '新建表', color: 'green' },
  ALTER_TABLE: { label: '修改表', color: 'blue' },
  DROP_TABLE: { label: '删除表', color: 'red' },
  TRUNCATE_TABLE: { label: '清空表', color: 'volcano' },
  INSERT_ROW: { label: '新增记录', color: 'lime' },
  UPDATE_ROW: { label: '更新记录', color: 'geekblue' },
  DELETE_ROWS: { label: '删除记录', color: 'magenta' },
  BATCH_MOCK_INSERT: { label: '批量造数', color: 'purple' },
  RAW_SQL: { label: 'SQL控制台', color: 'default' },
  REDIS_SET: { label: 'Redis 写入', color: 'volcano' },
  REDIS_DELETE: { label: 'Redis 删除', color: 'red' },
  REDIS_TTL: { label: 'Redis TTL', color: 'gold' },
  REDIS_RENAME: { label: 'Redis 重命名', color: 'orange' },
  REDIS_FLUSHDB: { label: 'Redis 清空库', color: 'error' },
  REDIS_BATCH_MOCK: { label: 'Redis 造数', color: 'purple' },
  REDIS_PREFIX_OP: { label: 'Redis 前缀批处理', color: 'orange' },
  REDIS_CMD: { label: 'Redis 命令', color: 'magenta' },
  BATCH_IMPORT: { label: '批量导入', color: 'cyan' },
  CLONE_TABLE: { label: '复制表', color: 'blue' },
  SCHEMA_SYNC: { label: '结构同步', color: 'geekblue' },
  SQL_BACKUP: { label: 'SQL 备份', color: 'green' },
  SQL_RESTORE: { label: 'SQL 恢复', color: 'cyan' },
  BATCH_UPDATE: { label: '批量改列', color: 'gold' },
};

const ENV_COLOR: Record<EnvironmentTag, string> = {
  local: 'blue',
  dev: 'cyan',
  test: 'purple',
  staging: 'orange',
  prod: 'red',
};

export const OperationHistory: React.FC = () => {
  const {
    connections,
    activeConnectionId,
    historyLogs,
    refreshHistory,
    replayInSqlConsole,
    replayInRedisConsole,
  } = useAppStore();
  const [keyword, setKeyword] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'success' | 'error'>('all');

  const activeConn = connections.find((c) => c.id === activeConnectionId);

  const handleReplay = (log: OperationLog) => {
    const isRedisLog = log.category.startsWith('REDIS_');
    if (isRedisLog) {
      if (activeConn?.type !== 'redis') {
        message.warning('请先在左侧切换到 Redis 连接后再回填执行 Redis 命令');
        return;
      }
      const cleaned = log.sql
        .split('\n')
        .filter((line) => !/^SELECT\s+\d+$/i.test(line.trim()) && !line.trim().startsWith('#'))
        .join('\n')
        .trim();
      replayInRedisConsole(cleaned || log.sql);
      message.success('已回填到 Redis 命令控制台');
    } else {
      if (!isRelationalType(activeConn?.type)) {
        message.warning('请先在左侧切换到 MySQL、PostgreSQL 或 SQLite 连接后再回填执行 SQL');
        return;
      }
      replayInSqlConsole(log.sql);
      message.success('已回填到 SQL 控制台');
    }
  };

  const filtered = useMemo(() => {
    const kw = keyword.trim().toLowerCase();
    return historyLogs.filter((log) => {
      if (statusFilter !== 'all' && log.status !== statusFilter) return false;
      if (!kw) return true;
      return (
        log.summary.toLowerCase().includes(kw) ||
        log.sql.toLowerCase().includes(kw) ||
        (log.table ?? '').toLowerCase().includes(kw) ||
        log.connectionName.toLowerCase().includes(kw)
      );
    });
  }, [historyLogs, keyword, statusFilter]);

  const handleCopy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      message.success('已复制到剪贴板');
    } catch {
      message.warning('复制失败');
    }
  };

  const handleClear = async () => {
    await unwrap(getApi().history.clear());
    message.success('操作日志已清空');
    await refreshHistory();
  };

  return (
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
        <Space>
          <HistoryOutlined style={{ color: '#2563eb' }} />
          <Typography.Text strong style={{ fontSize: 15 }}>
            操作审计日志与回滚参考 ({filtered.length})
          </Typography.Text>
        </Space>

        <Space wrap>
          <Input
            size="small"
            allowClear
            style={{ width: 220 }}
            prefix={<SearchOutlined style={{ color: '#94a3b8' }} />}
            placeholder="搜索表名、操作或 SQL..."
            value={keyword}
            onChange={(e) => setKeyword(e.target.value)}
          />
          <Select
            size="small"
            style={{ width: 110 }}
            value={statusFilter}
            onChange={setStatusFilter}
            options={[
              { value: 'all', label: '全部状态' },
              { value: 'success', label: '仅成功' },
              { value: 'error', label: '仅失败' },
            ]}
          />
          <Button size="small" icon={<ReloadOutlined />} onClick={() => void refreshHistory()}>
            刷新
          </Button>
          <Popconfirm title="确认清空全部历史记录？" onConfirm={() => void handleClear()}>
            <Button size="small" danger icon={<DeleteOutlined />}>
              清空日志
            </Button>
          </Popconfirm>
        </Space>
      </div>

      <Table<OperationLog>
        rowKey="id"
        size="small"
        dataSource={filtered}
        pagination={{ pageSize: 15, showSizeChanger: true }}
        expandable={{
          expandedRowRender: (record) => (
            <Space direction="vertical" style={{ width: '100%' }} size={8}>
              <div>
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    marginBottom: 4,
                  }}
                >
                  <Typography.Text strong style={{ fontSize: 12 }}>
                    执行的 SQL 语句
                  </Typography.Text>
                  <Button
                    type="link"
                    size="small"
                    icon={<CopyOutlined />}
                    onClick={() => void handleCopy(record.sql)}
                  >
                    复制 SQL
                  </Button>
                </div>
                <pre className="sql-code-box sql-code-box-compact">{record.sql}</pre>
              </div>

              {record.rollbackHint && (
                <div>
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      marginBottom: 4,
                    }}
                  >
                    <Typography.Text strong style={{ fontSize: 12, color: '#b45309' }}>
                      回滚参考 SQL (Rollback Hint)
                    </Typography.Text>
                    <Button
                      type="link"
                      size="small"
                      icon={<CopyOutlined />}
                      onClick={() => void handleCopy(record.rollbackHint!)}
                    >
                      复制回滚参考
                    </Button>
                  </div>
                  <pre className="sql-code-box sql-code-box-compact">{record.rollbackHint}</pre>
                </div>
              )}

              {record.errorMessage && (
                <Typography.Text type="danger">错误信息：{record.errorMessage}</Typography.Text>
              )}
            </Space>
          ),
        }}
        columns={[
          {
            title: '执行时间',
            width: 155,
            dataIndex: 'timestamp',
            render: (ts: string) => dayjs(ts).format('YYYY-MM-DD HH:mm:ss'),
          },
          {
            title: '连接 / 环境',
            width: 170,
            render: (_, log) => (
              <Space size={4}>
                <span>{log.connectionName}</span>
                <Tag color={ENV_COLOR[log.env]} style={{ margin: 0 }}>
                  {log.env}
                </Tag>
              </Space>
            ),
          },
          {
            title: '目标库表',
            width: 165,
            ellipsis: true,
            render: (_, log) =>
              log.database ? `${log.database}${log.table ? `.${log.table}` : ''}` : '-',
          },
          {
            title: '操作类型',
            width: 105,
            render: (_, log) => {
              const meta = CATEGORY_LABELS[log.category] ?? { label: log.category, color: 'default' };
              return <Tag color={meta.color}>{meta.label}</Tag>;
            },
          },
          {
            title: '摘要',
            dataIndex: 'summary',
            ellipsis: true,
          },
          {
            title: '状态',
            width: 85,
            render: (_, log) =>
              log.status === 'success' ? (
                <Tag color="success">成功</Tag>
              ) : (
                <Tag color="error">失败</Tag>
              ),
          },
          {
            title: '影响 / 耗时',
            width: 120,
            render: (_, log) => (
              <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                {log.affectedRows !== undefined ? `${log.affectedRows} 行 · ` : ''}
                {log.durationMs}ms
              </Typography.Text>
            ),
          },
          {
            title: '操作',
            width: 96,
            render: (_, log) => (
              <Space size={2}>
                <Button
                  type="text"
                  size="small"
                  title="复制语句"
                  icon={<CopyOutlined />}
                  onClick={() => void handleCopy(log.sql)}
                />
                <Button
                  type="text"
                  size="small"
                  title="回填到控制台执行"
                  icon={<PlayCircleOutlined />}
                  onClick={() => handleReplay(log)}
                />
              </Space>
            ),
          },
        ]}
      />
    </div>
  );
};
