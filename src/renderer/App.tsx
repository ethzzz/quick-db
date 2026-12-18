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
  BulbOutlined,
  CodeOutlined,
  DatabaseOutlined,
  ExperimentOutlined,
  HistoryOutlined,
  KeyOutlined,
  MoonOutlined,
  PlusOutlined,
  SettingOutlined,
  TableOutlined,
  ThunderboltOutlined,
  ToolOutlined,
} from '@ant-design/icons';
import type { ConnectionProfile, EnvironmentTag } from '@shared/types';
import { useAppStore, type WorkspaceTab } from '@renderer/store/useAppStore';
import { SidebarExplorer } from '@renderer/components/SidebarExplorer';
import { ConnectionModal } from '@renderer/components/ConnectionModal';
import { SettingsModal } from '@renderer/components/SettingsModal';
import { TableDesigner } from '@renderer/components/TableDesigner';
import { MockDataGenerator } from '@renderer/components/MockDataGenerator';
import { DataBrowser } from '@renderer/components/DataBrowser';
import { SqlConsole } from '@renderer/components/SqlConsole';
import { OperationHistory } from '@renderer/components/OperationHistory';
import { RedisKeyBrowser } from '@renderer/components/RedisKeyBrowser';
import { RedisMockGenerator } from '@renderer/components/RedisMockGenerator';
import { RedisConsole } from '@renderer/components/RedisConsole';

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
    activeTable,
    activeRedisDb,
    activeRedisKey,
    activeTab,
    historyLogs,
    settings,
    appInfo,
    init,
    refreshConnections,
    selectConnection,
    setActiveTab,
    openCreateTableDesigner,
    triggerCreateRedisKey,
    updateSettings,
  } = useAppStore();

  const [connModalOpen, setConnModalOpen] = useState(false);
  const [editingConn, setEditingConn] = useState<ConnectionProfile | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);

  useEffect(() => {
    void init();
  }, [init]);

  // Global keyboard shortcuts (Ctrl+, Settings, Ctrl+N New Connection)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === ',') {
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

  const renderWelcome = () => (
    <div className="workspace-content">
      <div style={{ maxWidth: 960, margin: '24px auto' }}>
        <Card style={{ borderRadius: 14, marginBottom: 16 }}>
          <Space direction="vertical" size={12} style={{ width: '100%' }}>
            <Space wrap>
              <Tag color="blue" icon={<ThunderboltOutlined />}>
                点选表单式多数据源开发工作台
              </Tag>
              <Tag color="geekblue">MySQL 完整支持</Tag>
              <Tag color="volcano">Redis 完整支持</Tag>
              <Tag color="green">100% 本地安全加密</Tag>
            </Space>
            <Typography.Title level={3} style={{ margin: 0 }}>
              欢迎使用 QuickDB
            </Typography.Title>
            <Typography.Paragraph type="secondary" style={{ fontSize: 14, marginBottom: 6 }}>
              告别繁琐的手写 DDL / Redis CLI 与多层级弹窗：通过表单点选、一键字段模板和智能批量造数，
              提交前随时预览生成的标准 SQL 或 Redis 命令，快速完成日常后端开发与联调操作。
            </Typography.Paragraph>
            <Space wrap>
              <Button type="primary" size="large" icon={<PlusOutlined />} onClick={handleOpenNewConn}>
                立即新建 MySQL / Redis 连接 (Ctrl+N)
              </Button>
              <Button size="large" icon={<HistoryOutlined />} onClick={() => setActiveTab('history')}>
                查看操作日志 ({historyLogs.length})
              </Button>
              <Button size="large" icon={<SettingOutlined />} onClick={() => setSettingsOpen(true)}>
                偏好设置与备份 (Ctrl+,)
              </Button>
            </Space>
          </Space>
        </Card>

        <Row gutter={[14, 14]}>
          <Col xs={24} md={8}>
            <Card size="small" title="1. MySQL 点选建表 / 改表" style={{ height: '100%', borderRadius: 10 }}>
              内置用户/订单/字典表模板，一键添加主键、时间戳、软删字段，自动计算 ALTER TABLE 差异并预览 SQL。
            </Card>
          </Col>
          <Col xs={24} md={8}>
            <Card size="small" title="2. 智能批量造测试数据" style={{ height: '100%', borderRadius: 10 }}>
              MySQL 自动匹配姓名/手机/金额/日期分批事务写入；Redis 支持 5 大类型与防雪崩随机 TTL Pipeline 批量写入。
            </Card>
          </Col>
          <Col xs={24} md={8}>
            <Card size="small" title="3. Redis 前缀树与表单编辑" style={{ height: '100%', borderRadius: 10 }}>
              支持按冒号树形分组折叠、String/JSON 一键格式化、Hash/List/Set/ZSet 表格化编辑、快捷 TTL 与 CLI 控制台。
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

      <div className="workspace-content">
        {activeTab === 'data' && <DataBrowser />}
        {activeTab === 'designer' && <TableDesigner />}
        {activeTab === 'mock' && <MockDataGenerator />}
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

      <div className="workspace-content">
        {activeTab === 'redis-keys' && <RedisKeyBrowser />}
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
            v{appInfo?.version ?? '1.2.0'}
          </Tag>
        </div>

        {/* Active Context Breadcrumb */}
        <Space size={8} style={{ flex: 1, justifyContent: 'center', minWidth: 0 }}>
          {activeConn ? (
            <>
              <Tag color={activeConn.type === 'mysql' ? 'geekblue' : 'volcano'} style={{ margin: 0 }}>
                {activeConn.type.toUpperCase()}
              </Tag>
              <Tag color={ENV_COLOR[activeConn.env]} style={{ margin: 0 }}>
                {activeConn.env.toUpperCase()}
              </Tag>
              <Typography.Text strong>{activeConn.name}</Typography.Text>

              {activeConn.type === 'mysql' && activeDatabase && (
                <>
                  <Typography.Text type="secondary">/</Typography.Text>
                  <Tag color="geekblue" style={{ margin: 0 }}>
                    {activeDatabase}
                  </Tag>
                </>
              )}
              {activeConn.type === 'mysql' && activeTable && (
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
              未选择数据源连接 · 点击左侧新建 MySQL 或 Redis 连接开始使用
            </Typography.Text>
          )}
        </Space>

        <Space size={8}>
          {activeConn?.type === 'mysql' && activeDatabase && (
            <Button
              type="primary"
              ghost
              size="small"
              icon={<PlusOutlined />}
              onClick={openCreateTableDesigner}
            >
              新建表
            </Button>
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
              操作日志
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
          ) : activeConn.type === 'mysql' ? (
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
    </div>
  );
};
