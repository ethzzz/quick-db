import React, { useEffect, useState } from 'react';
import {
  Badge,
  Button,
  Card,
  Col,
  Row,
  Space,
  Tabs,
  Tag,
  Tooltip,
  Typography,
} from 'antd';
import {
  ApartmentOutlined,
  BulbOutlined,
  CodeOutlined,
  DashboardOutlined,
  DatabaseOutlined,
  DiffOutlined,
  ExperimentOutlined,
  FileTextOutlined,
  HistoryOutlined,
  KeyOutlined,
  MoonOutlined,
  PlusOutlined,
  SearchOutlined,
  SettingOutlined,
  TableOutlined,
  ThunderboltOutlined,
  ToolOutlined,
} from '@ant-design/icons';
import type { ConnectionProfile, EnvironmentTag } from '@shared/types';
import { isRelationalType, toSqlDialect } from '@shared/sqlBuilder';
import { useAppStore, type WorkspaceTab } from '@renderer/store/useAppStore';
import { SidebarExplorer } from '@renderer/components/SidebarExplorer';
import { ConnectionModal } from '@renderer/components/ConnectionModal';
import { SettingsModal } from '@renderer/components/SettingsModal';
import { CommandPaletteModal } from '@renderer/components/CommandPaletteModal';
import { DataDictionaryModal } from '@renderer/components/DataDictionaryModal';
import { TableDesigner } from '@renderer/components/TableDesigner';
import { MockDataGenerator } from '@renderer/components/MockDataGenerator';
import { DataBrowser } from '@renderer/components/DataBrowser';
import { SchemaDiffPanel } from '@renderer/components/SchemaDiffPanel';
import { ErDiagramPanel } from '@renderer/components/ErDiagramPanel';
import { SqlConsole } from '@renderer/components/SqlConsole';
import { OperationHistory } from '@renderer/components/OperationHistory';
import { RedisKeyBrowser } from '@renderer/components/RedisKeyBrowser';
import { RedisMockGenerator } from '@renderer/components/RedisMockGenerator';
import { RedisConsole } from '@renderer/components/RedisConsole';
import { RedisDashboard } from '@renderer/components/RedisDashboard';

const ENV_COLOR: Record<EnvironmentTag, string> = {
  local: 'blue',
  dev: 'cyan',
  test: 'purple',
  staging: 'orange',
  prod: 'red',
};

export const App: React.FC = () => {
  const {
    connections,
    activeConnectionId,
    activeDatabase,
    tables,
    activeTable,
    activeRedisDb,
    activeRedisKey,
    openMySqlTabs,
    openRedisTabs,
    activeTab,
    historyLogs,
    settings,
    appInfo,
    init,
    refreshConnections,
    selectConnection,
    selectDatabase,
    selectTable,
    selectRedisDb,
    selectRedisKey,
    closeMySqlTab,
    closeRedisTab,
    clearPinnedTabs,
    setActiveTab,
    openCreateTableDesigner,
    triggerCreateRedisKey,
    updateSettings,
  } = useAppStore();

  const [connModalOpen, setConnModalOpen] = useState(false);
  const [editingConn, setEditingConn] = useState<ConnectionProfile | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [topDocExportOpen, setTopDocExportOpen] = useState(false);

  useEffect(() => {
    void init();
  }, [init]);

  // Global keyboard shortcuts (Ctrl+K Palette, Ctrl+, Settings, Ctrl+N New Connection)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((v) => !v);
      } else if ((e.ctrlKey || e.metaKey) && e.key === ',') {
        e.preventDefault();
        setSettingsOpen(true);
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'n' && !e.shiftKey) {
        const tag = (e.target as HTMLElement | null)?.tagName;
        if (tag !== 'INPUT' && tag !== 'TEXTAREA') {
          e.preventDefault();
          setEditingConn(null);
          setConnModalOpen(true);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const activeConn = connections.find((c) => c.id === activeConnectionId) ?? null;

  const handleOpenNewConn = () => {
    setEditingConn(null);
    setConnModalOpen(true);
  };

  const handleEditConn = (conn: ConnectionProfile) => {
    setEditingConn(conn);
    setConnModalOpen(true);
  };

  const handleConnSaved = async (saved: ConnectionProfile) => {
    setConnModalOpen(false);
    setEditingConn(null);
    await refreshConnections();
    await selectConnection(saved.id);
  };

  const handleCycleTheme = () => {
    const next = settings.themeMode === 'dark' ? 'light' : 'dark';
    void updateSettings({ themeMode: next });
  };

  const handleSwitchMySqlPinnedTab = async (database: string, table: string) => {
    if (activeDatabase !== database) {
      await selectDatabase(database);
    }
    await selectTable(table);
  };

  const handleSwitchRedisPinnedTab = async (db: number, key: string) => {
    if (activeRedisDb !== db) {
      await selectRedisDb(db);
    }
    await selectRedisKey(key);
  };

  const renderWelcome = () => (
    <div className="workspace-content">
      <div style={{ maxWidth: 960, margin: '24px auto' }}>
        <Card style={{ borderRadius: 14, marginBottom: 16 }}>
          <Space direction="vertical" size={12} style={{ width: '100%' }}>
            <Space wrap>
              <Tag color="blue" icon={<ThunderboltOutlined />}>
                点选表单式多数据源开发工作台
              </Tag>
              <Tag color="geekblue">MySQL</Tag>
              <Tag color="purple">PostgreSQL</Tag>
              <Tag color="cyan">SQLite</Tag>
              <Tag color="volcano">Redis</Tag>
              <Tag color="green">SSH 隧道 + 本地加密</Tag>
            </Space>
            <Typography.Title level={3} style={{ margin: 0 }}>
              欢迎使用 QuickDB
            </Typography.Title>
            <Typography.Paragraph type="secondary" style={{ fontSize: 14, marginBottom: 6 }}>
              告别繁琐的手写 DDL / Redis CLI 与多层级弹窗：支持点选建表改表、JSON 反推建表、智能批量造数、
              跨库 Schema Diff 同步、真实外键 ER 图、数据字典/SQL 备份恢复与 Redis 实时监控，每次提交前实时预览完整语句与回滚参考。
            </Typography.Paragraph>
            <Space wrap>
              <Button type="primary" size="large" icon={<PlusOutlined />} onClick={handleOpenNewConn}>
                新建 MySQL / PostgreSQL / SQLite / Redis 连接 (Ctrl+N)
              </Button>
              <Button size="large" icon={<SearchOutlined />} onClick={() => setPaletteOpen(true)}>
                快捷命令面板 (Ctrl+K)
              </Button>
              <Button size="large" icon={<SettingOutlined />} onClick={() => setSettingsOpen(true)}>
                偏好设置与备份 (Ctrl+,)
              </Button>
            </Space>
          </Space>
        </Card>

        <Row gutter={[14, 14]}>
          <Col xs={24} md={8}>
            <Card size="small" title="1. 关系型全链路开发" style={{ height: '100%', borderRadius: 10 }}>
              统一支持 MySQL / PostgreSQL / SQLite：点选建表改表、JSON 反推、4 语言实体代码生成、批量造数、表格双击编辑与批量改列。
            </Card>
          </Col>
          <Col xs={24} md={8}>
            <Card size="small" title="2. 架构治理与运维闭环" style={{ height: '100%', borderRadius: 10 }}>
              跨环境 Schema Diff 对比同步与审批脚本导出、真实外键可视化 ER 图（SVG 导出）、Markdown/HTML 数据字典与 .sql 备份恢复。
            </Card>
          </Col>
          <Col xs={24} md={8}>
            <Card size="small" title="3. Redis 与安全护栏" style={{ height: '100%', borderRadius: 10 }}>
              Redis 实时监控、前缀树形批处理与五种类型编辑；支持 SSH 跳板机、DPAPI 本地加密、深浅色主题与 prod 生产二次确认。
            </Card>
          </Col>
        </Row>
      </div>
    </div>
  );

  const renderMySqlWorkspace = () => (
    <>
      <div className="workspace-tabbar">
        <Tabs
          activeKey={activeTab}
          onChange={(k) => setActiveTab(k as WorkspaceTab)}
          style={{ marginBottom: 0 }}
          items={[
            {
              key: 'data',
              label: (
                <Space size={6}>
                  <TableOutlined />
                  <span>数据浏览与表单 CRUD</span>
                </Space>
              ),
            },
            {
              key: 'designer',
              label: (
                <Space size={6}>
                  <ToolOutlined />
                  <span>建表 / 改表设计器</span>
                </Space>
              ),
            },
            {
              key: 'mock',
              label: (
                <Space size={6}>
                  <ExperimentOutlined />
                  <span>批量造测试数据</span>
                </Space>
              ),
            },
            {
              key: 'diff',
              label: (
                <Space size={6}>
                  <DiffOutlined />
                  <span>结构对比与同步</span>
                </Space>
              ),
            },
            {
              key: 'er',
              label: (
                <Space size={6}>
                  <ApartmentOutlined />
                  <span>ER 关系图</span>
                </Space>
              ),
            },
            {
              key: 'sql',
              label: (
                <Space size={6}>
                  <CodeOutlined />
                  <span>SQL 控制台</span>
                </Space>
              ),
            },
            {
              key: 'history',
              label: (
                <Space size={6}>
                  <HistoryOutlined />
                  <span>操作历史与回滚参考</span>
                </Space>
              ),
            },
          ]}
        />
      </div>

      {openMySqlTabs.length > 0 && (
        <div className="pinned-tabs-bar">
          {openMySqlTabs.map((item) => {
            const isActive = activeDatabase === item.database && activeTable === item.table;
            return (
              <div
                key={`${item.database}.${item.table}`}
                className={`pinned-tab-chip ${isActive ? 'active' : ''}`}
                onClick={() => void handleSwitchMySqlPinnedTab(item.database, item.table)}
              >
                <TableOutlined style={{ fontSize: 11 }} />
                <span>
                  {item.database === activeDatabase
                    ? item.table
                    : `${item.database}.${item.table}`}
                </span>
                <button
                  type="button"
                  className="pinned-tab-close"
                  title="关闭标签"
                  onClick={(e) => {
                    e.stopPropagation();
                    void closeMySqlTab(item.database, item.table);
                  }}
                >
                  ×
                </button>
              </div>
            );
          })}
          {openMySqlTabs.length > 1 && (
            <Button
              type="link"
              size="small"
              style={{ fontSize: 11, padding: '0 4px', marginLeft: 'auto' }}
              onClick={clearPinnedTabs}
            >
              关闭全部
            </Button>
          )}
        </div>
      )}

      <div className="workspace-content">
        {activeTab === 'data' && <DataBrowser />}
        {activeTab === 'designer' && <TableDesigner />}
        {activeTab === 'mock' && <MockDataGenerator />}
        {activeTab === 'diff' && <SchemaDiffPanel />}
        {activeTab === 'er' && <ErDiagramPanel />}
        {activeTab === 'sql' && <SqlConsole />}
        {activeTab === 'history' && <OperationHistory />}
      </div>
    </>
  );

  const renderRedisWorkspace = () => (
    <>
      <div className="workspace-tabbar">
        <Tabs
          activeKey={activeTab}
          onChange={(k) => setActiveTab(k as WorkspaceTab)}
          style={{ marginBottom: 0 }}
          items={[
            {
              key: 'redis-keys',
              label: (
                <Space size={6}>
                  <KeyOutlined />
                  <span>Key 浏览与表单编辑</span>
                </Space>
              ),
            },
            {
              key: 'redis-dashboard',
              label: (
                <Space size={6}>
                  <DashboardOutlined />
                  <span>服务监控仪表盘</span>
                </Space>
              ),
            },
            {
              key: 'redis-mock',
              label: (
                <Space size={6}>
                  <ExperimentOutlined />
                  <span>批量造测试 Key</span>
                </Space>
              ),
            },
            {
              key: 'redis-console',
              label: (
                <Space size={6}>
                  <CodeOutlined />
                  <span>Redis 命令控制台</span>
                </Space>
              ),
            },
            {
              key: 'history',
              label: (
                <Space size={6}>
                  <HistoryOutlined />
                  <span>操作历史与回滚参考</span>
                </Space>
              ),
            },
          ]}
        />
      </div>

      {openRedisTabs.length > 0 && (
        <div className="pinned-tabs-bar">
          {openRedisTabs.map((item) => {
            const isActive = activeRedisDb === item.db && activeRedisKey === item.key;
            return (
              <div
                key={`${item.db}::${item.key}`}
                className={`pinned-tab-chip ${isActive ? 'active' : ''}`}
                onClick={() => void handleSwitchRedisPinnedTab(item.db, item.key)}
              >
                <KeyOutlined style={{ fontSize: 11 }} />
                <span style={{ fontFamily: 'monospace' }}>
                  {item.db === activeRedisDb ? item.key : `[DB${item.db}] ${item.key}`}
                </span>
                <button
                  type="button"
                  className="pinned-tab-close"
                  title="关闭标签"
                  onClick={(e) => {
                    e.stopPropagation();
                    void closeRedisTab(item.db, item.key);
                  }}
                >
                  ×
                </button>
              </div>
            );
          })}
          {openRedisTabs.length > 1 && (
            <Button
              type="link"
              size="small"
              style={{ fontSize: 11, padding: '0 4px', marginLeft: 'auto' }}
              onClick={clearPinnedTabs}
            >
              关闭全部
            </Button>
          )}
        </div>
      )}

      <div className="workspace-content">
        {activeTab === 'redis-keys' && <RedisKeyBrowser />}
        {activeTab === 'redis-dashboard' && <RedisDashboard />}
        {activeTab === 'redis-mock' && <RedisMockGenerator />}
        {activeTab === 'redis-console' && <RedisConsole />}
        {activeTab === 'history' && <OperationHistory />}
      </div>
    </>
  );

  return (
    <div className="app-shell">
      {/* Top Bar */}
      <header className="app-topbar">
        <div className="app-brand">
          <span className="app-brand-badge">
            <DatabaseOutlined />
          </span>
          <span>QuickDB</span>
          <Tag color="blue" style={{ fontWeight: 500, marginLeft: 2 }}>
            v{appInfo?.version ?? '1.6.1'}
          </Tag>
        </div>

        {/* Active Context Breadcrumb */}
        <Space size={8} style={{ flex: 1, justifyContent: 'center', minWidth: 0 }}>
          {activeConn ? (
            <>
              <Tag
                color={
                  activeConn.type === 'mysql'
                    ? 'geekblue'
                    : activeConn.type === 'postgres'
                      ? 'purple'
                      : activeConn.type === 'sqlite'
                        ? 'cyan'
                        : 'volcano'
                }
                style={{ margin: 0 }}
              >
                {activeConn.type === 'postgres'
                  ? 'POSTGRES'
                  : activeConn.type === 'sqlite'
                    ? 'SQLITE'
                    : activeConn.type.toUpperCase()}
              </Tag>
              {activeConn.ssh?.enabled && (
                <Tag color="green" style={{ margin: 0 }}>
                  SSH
                </Tag>
              )}
              <Tag color={ENV_COLOR[activeConn.env]} style={{ margin: 0 }}>
                {activeConn.env.toUpperCase()}
              </Tag>
              <Typography.Text strong>{activeConn.name}</Typography.Text>

              {isRelationalType(activeConn.type) && activeDatabase && (
                <>
                  <Typography.Text type="secondary">/</Typography.Text>
                  <Tag color="geekblue" style={{ margin: 0 }}>
                    {activeDatabase}
                  </Tag>
                </>
              )}
              {isRelationalType(activeConn.type) && activeTable && (
                <>
                  <Typography.Text type="secondary">/</Typography.Text>
                  <Typography.Text strong style={{ color: 'var(--accent)' }}>
                    {activeTable}
                  </Typography.Text>
                </>
              )}

              {activeConn.type === 'redis' && (
                <>
                  <Typography.Text type="secondary">/</Typography.Text>
                  <Tag color="orange" style={{ margin: 0 }}>
                    DB {activeRedisDb}
                  </Tag>
                </>
              )}
              {activeConn.type === 'redis' && activeRedisKey && (
                <>
                  <Typography.Text type="secondary">/</Typography.Text>
                  <Typography.Text
                    strong
                    style={{
                      color: '#ea580c',
                      maxWidth: 260,
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                      display: 'inline-block',
                    }}
                  >
                    {activeRedisKey}
                  </Typography.Text>
                </>
              )}
            </>
          ) : (
            <Typography.Text type="secondary" style={{ fontSize: 13 }}>
              未选择数据源连接 · 按 Ctrl+K 快搜或点击左侧新建连接
            </Typography.Text>
          )}
        </Space>

        <Space size={8}>
          <Tooltip title="快速跳转表、Key、连接、收藏命令或操作 (Ctrl+K)">
            <Button
              size="small"
              icon={<SearchOutlined />}
              onClick={() => setPaletteOpen(true)}
            >
              快搜 Ctrl+K
            </Button>
          </Tooltip>
          {isRelationalType(activeConn?.type) && activeDatabase && (
            <>
              <Button
                size="small"
                icon={<FileTextOutlined />}
                onClick={() => setTopDocExportOpen(true)}
              >
                字典 / 备份
              </Button>
              <Button
                type="primary"
                ghost
                size="small"
                icon={<PlusOutlined />}
                onClick={openCreateTableDesigner}
              >
                新建表
              </Button>
            </>
          )}
          {activeConn?.type === 'redis' && (
            <Button
              type="primary"
              ghost
              size="small"
              icon={<PlusOutlined />}
              onClick={triggerCreateRedisKey}
            >
              新增 Key
            </Button>
          )}
          <Badge count={historyLogs.length} size="small" overflowCount={99}>
            <Button
              size="small"
              icon={<HistoryOutlined />}
              onClick={() => setActiveTab('history')}
            >
              日志
            </Button>
          </Badge>
          <Tooltip title={settings.themeMode === 'dark' ? '切换浅色主题' : '切换深色主题'}>
            <Button
              size="small"
              icon={settings.themeMode === 'dark' ? <BulbOutlined /> : <MoonOutlined />}
              onClick={handleCycleTheme}
            />
          </Tooltip>
          <Tooltip title="偏好设置与自动更新 (Ctrl+,)">
            <Button
              size="small"
              icon={<SettingOutlined />}
              onClick={() => setSettingsOpen(true)}
            />
          </Tooltip>
        </Space>
      </header>

      {/* Body */}
      <div className="app-body">
        <SidebarExplorer
          onOpenNewConnection={handleOpenNewConn}
          onEditConnection={handleEditConn}
        />

        <main className="app-main">
          {!activeConn ? (
            activeTab === 'history' ? (
              <div className="workspace-content">
                <OperationHistory />
              </div>
            ) : (
              renderWelcome()
            )
          ) : isRelationalType(activeConn.type) ? (
            renderMySqlWorkspace()
          ) : (
            renderRedisWorkspace()
          )}
        </main>
      </div>

      <ConnectionModal
        open={connModalOpen}
        editing={editingConn}
        onCancel={() => {
          setConnModalOpen(false);
          setEditingConn(null);
        }}
        onSaved={(saved) => void handleConnSaved(saved)}
      />

      <SettingsModal open={settingsOpen} onClose={() => setSettingsOpen(false)} />

      <CommandPaletteModal
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        onOpenNewConnection={handleOpenNewConn}
        onOpenSettings={() => setSettingsOpen(true)}
      />

      {activeConnectionId &&
        activeDatabase &&
        isRelationalType(activeConn?.type) && (
          <DataDictionaryModal
            open={topDocExportOpen}
            connectionId={activeConnectionId}
            database={activeDatabase}
            dialect={toSqlDialect(activeConn?.type)}
            tables={tables}
            onClose={() => setTopDocExportOpen(false)}
          />
        )}
    </div>
  );
};
