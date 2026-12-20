import React, { useEffect, useState } from 'react';
import {
  Alert,
  Button,
  Empty,
  Input,
  Space,
  Table,
  Tag,
  Typography,
  message,
} from 'antd';
import {
  BookOutlined,
  ClearOutlined,
  DownloadOutlined,
  FileTextOutlined,
  FolderOpenOutlined,
  PlayCircleOutlined,
  ThunderboltOutlined,
} from '@ant-design/icons';
import type { ExecuteSqlResult } from '@shared/types';
import { qualifyTable, toSqlDialect } from '@shared/sqlBuilder';
import { getApi, unwrap } from '@renderer/api/client';
import { useAppStore } from '@renderer/store/useAppStore';
import { SnippetsDrawer } from './SnippetsDrawer';
import { SqlPreviewModal } from './SqlPreviewModal';

const STARTER_SQL = {
  mysql: 'SELECT NOW() AS server_time, VERSION() AS db_version;',
  postgres: 'SELECT NOW() AS server_time, VERSION() AS db_version;',
  sqlite: "SELECT sqlite_version() AS sqlite_version, datetime('now', 'localtime') AS local_time;",
} as const;

const ALL_STARTER_SQL = new Set<string>(Object.values(STARTER_SQL));

export const SqlConsole: React.FC = () => {
  const {
    connections,
    activeConnectionId,
    activeDatabase,
    activeTable,
    pendingConsoleSql,
    consumePendingConsoleSql,
    refreshHistory,
    refreshTables,
    bumpDataRefresh,
  } = useAppStore();

  const activeConn = connections.find((c) => c.id === activeConnectionId);
  const dialect = toSqlDialect(activeConn?.type);

  const [sql, setSql] = useState<string>(STARTER_SQL[dialect]);
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<ExecuteSqlResult | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [snippetsOpen, setSnippetsOpen] = useState(false);
  const [loadedFile, setLoadedFile] = useState<{ fileName: string; sizeBytes: number } | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);

  // Sync starter query when switching between engines (only if user hasn't typed custom SQL)
  useEffect(() => {
    setSql((prev) => {
      const trimmed = prev.trim();
      if (!trimmed || ALL_STARTER_SQL.has(trimmed)) {
        return STARTER_SQL[dialect];
      }
      return prev;
    });
    setResult(null);
    setErrorMsg(null);
  }, [dialect, activeConnectionId]);

  useEffect(() => {
    if (pendingConsoleSql) {
      setSql(pendingConsoleSql);
      setLoadedFile(null);
      consumePendingConsoleSql();
    }
  }, [pendingConsoleSql, consumePendingConsoleSql]);

  if (!activeConnectionId) {
    return (
      <div className="card-panel">
        <Empty description="请先在左侧选择一个 MySQL / PostgreSQL / SQLite 连接后使用 SQL 控制台" />
      </div>
    );
  }

  const executeSqlNow = async (trimmed: string) => {
    setRunning(true);
    setErrorMsg(null);
    const isRestore = Boolean(loadedFile);
    try {
      const res = await unwrap(
        getApi().mysql.executeSql({
          connectionId: activeConnectionId,
          database: activeDatabase ?? undefined,
          table: activeTable ?? undefined,
          sql: trimmed,
          category: isRestore ? 'SQL_RESTORE' : 'RAW_SQL',
          summary: isRestore
            ? `导入执行 SQL 文件：${loadedFile?.fileName}`
            : `SQL 控制台执行 (${trimmed.slice(0, 48)}${trimmed.length > 48 ? '...' : ''})`,
        })
      );
      setResult(res);
      setConfirmOpen(false);
      message.success(`${res.message || '执行成功'}（${res.durationMs}ms）`);
      await refreshHistory();
      if (isRestore || /\b(create|alter|drop|truncate|rename)\b/i.test(trimmed)) {
        await refreshTables();
      }
      if (isRestore || /\b(insert|update|delete|truncate)\b/i.test(trimmed)) {
        bumpDataRefresh();
      }
    } catch (err) {
      setResult(null);
      setConfirmOpen(false);
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setRunning(false);
    }
  };

  const handleRun = async () => {
    const trimmed = sql.trim();
    if (!trimmed) {
      message.warning('请输入要执行的 SQL 语句');
      return;
    }
    const isWriteOrDanger = /\b(drop|truncate|delete|alter|update|insert|create)\b/i.test(trimmed);
    if (activeConn?.env === 'prod' && (loadedFile || isWriteOrDanger)) {
      setConfirmOpen(true);
      return;
    }
    await executeSqlNow(trimmed);
  };

  const handleImportSqlFile = async () => {
    try {
      const res = await unwrap(getApi().system.pickSqlFile());
      if (res.canceled || res.content === undefined) return;
      setSql(res.content);
      setLoadedFile({
        fileName: res.fileName || 'script.sql',
        sizeBytes: res.sizeBytes ?? res.content.length,
      });
      setResult(null);
      setErrorMsg(null);
      message.success(
        `已载入 ${res.fileName}（${((res.sizeBytes ?? res.content.length) / 1024).toFixed(1)} KB），检查无误后点击执行即可恢复`
      );
    } catch (err) {
      message.error(err instanceof Error ? err.message : '读取 SQL 文件失败');
    }
  };

  const applySnippet = (snippet: string) => {
    setSql(snippet);
    setLoadedFile(null);
  };

  const handleExportJson = () => {
    if (!result?.rows) return;
    const blob = new Blob([JSON.stringify(result.rows, null, 2)], {
      type: 'application/json;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `quickdb-query-${Date.now()}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const fullTable =
    activeDatabase && activeTable
      ? qualifyTable(activeDatabase, activeTable, dialect)
      : dialect === 'mysql'
        ? '`your_table`'
        : '"your_table"';

  return (
    <Space direction="vertical" style={{ width: '100%' }} size={12}>
      <div className="card-panel">
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: 8,
            marginBottom: 10,
          }}
        >
          <Space wrap size={6}>
            <Typography.Text strong>SQL 快捷控制台</Typography.Text>
            {activeDatabase && <Tag color="blue">当前库：{activeDatabase}</Tag>}
            <Button
              size="small"
              icon={<ThunderboltOutlined />}
              onClick={() => applySnippet(`SELECT * FROM ${fullTable} LIMIT 100;`)}
            >
              查前 100 条
            </Button>
            {dialect === 'mysql' ? (
              <>
                <Button
                  size="small"
                  onClick={() => applySnippet(`SHOW CREATE TABLE ${fullTable};`)}
                >
                  查看建表语句
                </Button>
                <Button
                  size="small"
                  onClick={() => applySnippet(`SHOW INDEX FROM ${fullTable};`)}
                >
                  查看索引
                </Button>
              </>
            ) : dialect === 'sqlite' ? (
              <>
                <Button
                  size="small"
                  onClick={() =>
                    applySnippet(
                      `SELECT name, sql FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name;`
                    )
                  }
                >
                  查看全部建表 DDL
                </Button>
                <Button
                  size="small"
                  onClick={() =>
                    applySnippet(
                      activeTable
                        ? `PRAGMA table_info(${fullTable});`
                        : `SELECT sqlite_version() AS sqlite_version;`
                    )
                  }
                >
                  表结构 PRAGMA
                </Button>
              </>
            ) : (
              <>
                <Button
                  size="small"
                  onClick={() =>
                    applySnippet(
                      `SELECT schemaname, tablename, indexname, indexdef FROM pg_indexes WHERE schemaname = 'public';`
                    )
                  }
                >
                  查看索引
                </Button>
                <Button
                  size="small"
                  onClick={() => applySnippet(`SELECT pid, state, query FROM pg_stat_activity LIMIT 20;`)}
                >
                  活跃会话
                </Button>
              </>
            )}
          </Space>

          <Space wrap>
            <Button icon={<FolderOpenOutlined />} onClick={() => void handleImportSqlFile()}>
              导入 .sql 文件
            </Button>
            <Button icon={<BookOutlined />} onClick={() => setSnippetsOpen(true)}>
              SQL 收藏夹
            </Button>
            <Button
              icon={<ClearOutlined />}
              onClick={() => {
                setSql('');
                setLoadedFile(null);
              }}
            >
              清空
            </Button>
            <Button
              type="primary"
              danger={activeConn?.env === 'prod' && Boolean(loadedFile)}
              icon={<PlayCircleOutlined />}
              loading={running}
              onClick={() => void handleRun()}
            >
              执行 SQL (Ctrl+Enter)
            </Button>
          </Space>
        </div>

        {loadedFile && (
          <div style={{ marginBottom: 8 }}>
            <Tag
              color="cyan"
              icon={<FileTextOutlined />}
              closable
              onClose={() => setLoadedFile(null)}
            >
              已载入恢复脚本：{loadedFile.fileName}（{(loadedFile.sizeBytes / 1024).toFixed(1)} KB）
              — 点击「执行 SQL」即可导入当前库
            </Tag>
          </div>
        )}

        <Input.TextArea
          rows={loadedFile ? 11 : 7}
          value={sql}
          onChange={(e) => setSql(e.target.value)}
          onKeyDown={(e) => {
            if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
              e.preventDefault();
              void handleRun();
            }
          }}
          placeholder={`输入任意 ${dialect === 'postgres' ? 'PostgreSQL' : dialect === 'sqlite' ? 'SQLite' : 'MySQL'} 语句，支持多条语句以分号分隔，或点击右上角「导入 .sql 文件」执行备份恢复...`}
          style={{
            fontFamily: "'Cascadia Code', Consolas, monospace",
            fontSize: 13,
            background: '#0f172a',
            color: '#e2e8f0',
            borderRadius: 8,
            padding: 12,
          }}
        />
      </div>

      {errorMsg && <Alert type="error" showIcon message="SQL 执行错误" description={errorMsg} />}

      {result && (
        <div className="card-panel">
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              marginBottom: 10,
            }}
          >
            <Space>
              <Tag color="success">执行成功</Tag>
              <Typography.Text>{result.message}</Typography.Text>
              <Typography.Text type="secondary">耗时 {result.durationMs}ms</Typography.Text>
            </Space>
            {result.rows && result.rows.length > 0 && (
              <Button size="small" icon={<DownloadOutlined />} onClick={handleExportJson}>
                导出 JSON
              </Button>
            )}
          </div>

          {result.rows && result.columns && result.columns.length > 0 ? (
            <Table
              size="small"
              scroll={{ x: 'max-content' }}
              rowKey={(_, idx) => String(idx)}
              dataSource={result.rows}
              pagination={{ pageSize: 20, showSizeChanger: true }}
              columns={result.columns.map((col) => ({
                title: col,
                dataIndex: col,
                key: col,
                ellipsis: true,
                render: (val: unknown) =>
                  val === null || val === undefined ? (
                    <span className="null-pill">NULL</span>
                  ) : typeof val === 'object' ? (
                    JSON.stringify(val)
                  ) : (
                    String(val)
                  ),
              }))}
            />
          ) : (
            <Typography.Text type="secondary">
              非查询语句已提交完成，影响行数：{result.affectedRows ?? 0}
              {result.insertId ? `，自增 ID：${result.insertId}` : ''}
            </Typography.Text>
          )}
        </div>
      )}

      <SnippetsDrawer
        open={snippetsOpen}
        engine={dialect}
        initialContent={sql}
        onClose={() => setSnippetsOpen(false)}
        onApply={(content) => {
          setSql(content);
          setLoadedFile(null);
        }}
      />

      <SqlPreviewModal
        open={confirmOpen}
        title={
          loadedFile
            ? `生产环境确认执行恢复脚本：${loadedFile.fileName}`
            : `生产环境确认执行 SQL 语句`
        }
        sql={sql.length > 4000 ? `${sql.slice(0, 4000)}\n\n-- ... (脚本共 ${sql.length} 字符，此处仅展示前 4000 字符)` : sql}
        env={activeConn?.env}
        danger
        confirmKeyword={activeDatabase || activeConn?.name || 'PROD'}
        confirmText="确认在生产环境执行"
        loading={running}
        onCancel={() => setConfirmOpen(false)}
        onConfirm={() => executeSqlNow(sql.trim())}
      />
    </Space>
  );
};
