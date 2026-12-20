import React, { useEffect, useMemo, useState } from 'react';
import { Empty, Input, Modal, Space, Tag, Typography } from 'antd';
import {
  BookOutlined,
  BulbOutlined,
  DatabaseOutlined,
  ExperimentOutlined,
  KeyOutlined,
  PlusOutlined,
  SearchOutlined,
  SettingOutlined,
  TableOutlined,
  ThunderboltOutlined,
} from '@ant-design/icons';
import { isRelationalType } from '@shared/sqlBuilder';
import { useAppStore } from '@renderer/store/useAppStore';

interface CommandPaletteModalProps {
  open: boolean;
  onClose: () => void;
  onOpenNewConnection: () => void;
  onOpenSettings: () => void;
}

interface PaletteItem {
  id: string;
  group: string;
  label: string;
  subLabel?: string;
  tag?: string;
  tagColor?: string;
  icon: React.ReactNode;
  action: () => void | Promise<void>;
}

export const CommandPaletteModal: React.FC<CommandPaletteModalProps> = ({
  open,
  onClose,
  onOpenNewConnection,
  onOpenSettings,
}) => {
  const {
    connections,
    activeConnectionId,
    databases,
    activeDatabase,
    tables,
    redisKeys,
    activeRedisDb,
    snippets,
    settings,
    selectConnection,
    selectDatabase,
    selectTable,
    selectRedisKey,
    openCreateTableDesigner,
    triggerCreateRedisKey,
    setActiveTab,
    updateSettings,
    replayInSqlConsole,
    replayInRedisConsole,
  } = useAppStore();

  const [query, setQuery] = useState('');
  const [selectedIdx, setSelectedIdx] = useState(0);

  const activeConn = connections.find((c) => c.id === activeConnectionId);

  useEffect(() => {
    if (open) {
      setQuery('');
      setSelectedIdx(0);
    }
  }, [open]);

  const allItems = useMemo<PaletteItem[]>(() => {
    const list: PaletteItem[] = [];

    // 1. Quick Actions
    list.push(
      {
        id: 'act:new-conn',
        group: '快捷操作',
        label: '新建 MySQL / PostgreSQL / SQLite / Redis 连接',
        subLabel: '快捷键 Ctrl+N',
        icon: <PlusOutlined />,
        action: onOpenNewConnection,
      },
      {
        id: 'act:theme',
        group: '快捷操作',
        label: settings.themeMode === 'dark' ? '切换为浅色主题' : '切换为深色主题',
        icon: <BulbOutlined />,
        action: () =>
          void updateSettings({ themeMode: settings.themeMode === 'dark' ? 'light' : 'dark' }),
      },
      {
        id: 'act:settings',
        group: '快捷操作',
        label: '打开偏好设置、备份与自动更新',
        subLabel: '快捷键 Ctrl+,',
        icon: <SettingOutlined />,
        action: onOpenSettings,
      }
    );

    if (isRelationalType(activeConn?.type) && activeDatabase) {
      list.push(
        {
          id: 'act:create-table',
          group: '快捷操作',
          label: `在 ${activeDatabase} 中新建数据表`,
          icon: <ThunderboltOutlined />,
          action: openCreateTableDesigner,
        },
        {
          id: 'act:schema-diff',
          group: '快捷操作',
          label: '打开跨环境表结构对比与同步 (Schema Diff)',
          icon: <ThunderboltOutlined />,
          action: () => setActiveTab('diff'),
        },
        {
          id: 'act:er-diagram',
          group: '快捷操作',
          label: `查看 ${activeDatabase} 可视化 ER 关系图`,
          icon: <TableOutlined />,
          action: () => setActiveTab('er'),
        },
        {
          id: 'act:mysql-mock',
          group: '快捷操作',
          label: '打开智能批量造测试数据',
          icon: <ExperimentOutlined />,
          action: () => setActiveTab('mock'),
        }
      );
    }

    if (activeConn?.type === 'redis') {
      list.push(
        {
          id: 'act:redis-new-key',
          group: '快捷操作',
          label: `在 DB ${activeRedisDb} 中新增 Redis Key`,
          icon: <PlusOutlined />,
          action: triggerCreateRedisKey,
        },
        {
          id: 'act:redis-dashboard',
          group: '快捷操作',
          label: '打开 Redis 服务状态监控仪表盘',
          icon: <ThunderboltOutlined />,
          action: () => setActiveTab('redis-dashboard'),
        },
        {
          id: 'act:redis-mock',
          group: '快捷操作',
          label: '打开 Redis 智能批量造测试 Key',
          icon: <ExperimentOutlined />,
          action: () => setActiveTab('redis-mock'),
        }
      );
    }

    // 2. Tables in active MySQL / PostgreSQL / SQLite database
    if (isRelationalType(activeConn?.type)) {
      for (const t of tables) {
        list.push({
          id: `tbl:${t.name}`,
          group: `数据表 (${activeDatabase})`,
          label: t.name,
          subLabel: t.comment || `${t.rows} 行`,
          tag: 'TABLE',
          tagColor: 'blue',
          icon: <TableOutlined />,
          action: () => void selectTable(t.name, 'data'),
        });
      }
      for (const d of databases) {
        list.push({
          id: `db:${d.name}`,
          group: '数据库',
          label: d.name,
          subLabel: `${d.tableCount ?? 0} 张表`,
          tag: 'DB',
          tagColor: 'geekblue',
          icon: <DatabaseOutlined />,
          action: () => void selectDatabase(d.name),
        });
      }
    }

    // 3. Keys in active Redis DB
    if (activeConn?.type === 'redis') {
      for (const k of redisKeys) {
        list.push({
          id: `rkey:${k.key}`,
          group: `Redis Keys (DB ${activeRedisDb})`,
          label: k.key,
          tag: k.type.toUpperCase(),
          tagColor: 'orange',
          icon: <KeyOutlined />,
          action: () => void selectRedisKey(k.key),
        });
      }
    }

    // 4. Saved Snippets
    for (const s of snippets) {
      if (activeConn && s.engine !== activeConn.type) continue;
      list.push({
        id: `snip:${s.id}`,
        group: '常用收藏命令',
        label: s.title,
        subLabel: s.content.slice(0, 60),
        tag: s.engine.toUpperCase(),
        tagColor: s.engine === 'redis' ? 'volcano' : 'cyan',
        icon: <BookOutlined />,
        action: () => {
          if (s.engine === 'redis') replayInRedisConsole(s.content);
          else replayInSqlConsole(s.content);
        },
      });
    }

    // 5. Connections
    for (const c of connections) {
      list.push({
        id: `conn:${c.id}`,
        group: '切换数据源连接',
        label: c.name,
        subLabel: c.type === 'sqlite' ? c.filePath || '本地 SQLite 文件' : `${c.host}:${c.port}`,
        tag: `${c.type.toUpperCase()} · ${c.env}`,
        tagColor:
          c.type === 'mysql'
            ? 'geekblue'
            : c.type === 'postgres'
              ? 'purple'
              : c.type === 'sqlite'
                ? 'cyan'
                : 'volcano',
        icon: <DatabaseOutlined />,
        action: () => void selectConnection(c.id),
      });
    }

    return list;
  }, [
    connections,
    activeConn,
    databases,
    activeDatabase,
    tables,
    redisKeys,
    activeRedisDb,
    snippets,
    settings.themeMode,
    onOpenNewConnection,
    onOpenSettings,
    openCreateTableDesigner,
    triggerCreateRedisKey,
    setActiveTab,
    updateSettings,
    selectConnection,
    selectDatabase,
    selectTable,
    selectRedisKey,
    replayInSqlConsole,
    replayInRedisConsole,
  ]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return allItems.slice(0, 24);
    return allItems
      .filter(
        (item) =>
          item.label.toLowerCase().includes(q) ||
          (item.subLabel ?? '').toLowerCase().includes(q) ||
          item.group.toLowerCase().includes(q)
      )
      .slice(0, 30);
  }, [allItems, query]);

  useEffect(() => {
    setSelectedIdx(0);
  }, [query]);

  const runItem = (item?: PaletteItem) => {
    if (!item) return;
    onClose();
    void item.action();
  };

  return (
    <Modal
      open={open}
      onCancel={onClose}
      footer={null}
      closable={false}
      width={620}
      styles={{ body: { padding: 12 } }}
    >
      <Input
        autoFocus
        size="large"
        allowClear
        prefix={<SearchOutlined style={{ color: 'var(--text-muted)' }} />}
        placeholder="输入关键字快速跳转表、Redis Key、连接、收藏命令或操作... (↑↓ 选择，Enter 执行)"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') {
            e.preventDefault();
            setSelectedIdx((i) => Math.min(filtered.length - 1, i + 1));
          } else if (e.key === 'ArrowUp') {
            e.preventDefault();
            setSelectedIdx((i) => Math.max(0, i - 1));
          } else if (e.key === 'Enter') {
            e.preventDefault();
            runItem(filtered[selectedIdx]);
          }
        }}
      />

      <div style={{ maxHeight: 380, overflowY: 'auto', marginTop: 10 }}>
        {filtered.length === 0 ? (
          <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="没有匹配的结果" />
        ) : (
          filtered.map((item, idx) => {
            const active = idx === selectedIdx;
            return (
              <div
                key={item.id}
                className={`sidebar-item ${active ? 'active' : ''}`}
                style={{ padding: '8px 10px' }}
                onMouseEnter={() => setSelectedIdx(idx)}
                onClick={() => runItem(item)}
              >
                <Space size={10} style={{ minWidth: 0, flex: 1 }}>
                  <span style={{ opacity: 0.8 }}>{item.icon}</span>
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div
                      style={{
                        fontSize: 13,
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {item.label}
                    </div>
                    {item.subLabel && (
                      <Typography.Text
                        type="secondary"
                        style={{
                          fontSize: 11,
                          display: 'block',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        {item.subLabel}
                      </Typography.Text>
                    )}
                  </div>
                </Space>

                <Space size={6} style={{ flexShrink: 0 }}>
                  {item.tag && (
                    <Tag color={item.tagColor} style={{ margin: 0, fontSize: 10 }}>
                      {item.tag}
                    </Tag>
                  )}
                  <Typography.Text type="secondary" style={{ fontSize: 11 }}>
                    {item.group}
                  </Typography.Text>
                </Space>
              </div>
            );
          })
        )}
      </div>
    </Modal>
  );
};
