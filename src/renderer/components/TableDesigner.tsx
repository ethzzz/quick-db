import React, { useEffect, useMemo, useState } from 'react';
import {
  Alert,
  Button,
  Checkbox,
  Col,
  Divider,
  Empty,
  Input,
  Modal,
  Row,
  Select,
  Space,
  Table,
  Tabs,
  Tag,
  Tooltip,
  Typography,
  message,
} from 'antd';
import {
  ArrowDownOutlined,
  ArrowUpOutlined,
  CheckOutlined,
  CodeOutlined,
  DeleteOutlined,
  FileAddOutlined,
  PlusOutlined,
  ReloadOutlined,
  SearchOutlined,
  ThunderboltOutlined,
} from '@ant-design/icons';
import type {
  ColumnDef,
  IndexDef,
  IndexType,
  SqlDialect,
  TableSchema,
} from '@shared/types';
import {
  COLUMN_PRESETS,
  MYSQL_COMMON_TYPES,
  MYSQL_TYPE_DEFAULT_LENGTH,
  PG_COLUMN_PRESETS,
  PG_COMMON_TYPES,
  SQLITE_COLUMN_PRESETS,
  SQLITE_COMMON_TYPES,
  TABLE_TEMPLATES,
} from '@shared/templates';
import { inferColumnsFromJson } from '@shared/schemaCodegen';
import { buildAlterTableSql, buildCreateTableSql, toSqlDialect } from '@shared/sqlBuilder';
import { getApi, unwrap } from '@renderer/api/client';
import { useAppStore } from '@renderer/store/useAppStore';
import { SqlPreviewModal } from './SqlPreviewModal';
import { EntityCodeDrawer } from './EntityCodeDrawer';

let localKeySeq = 1;
const nextKey = (prefix: string) => `${prefix}_${Date.now()}_${localKeySeq++}`;

function createBlankSchema(database: string, dialect: SqlDialect): TableSchema {
  return {
    database,
    name: '',
    engine: dialect === 'postgres' ? 'public' : dialect === 'sqlite' ? 'SQLite' : 'InnoDB',
    charset: dialect === 'postgres' ? 'UTF8' : dialect === 'sqlite' ? 'UTF-8' : 'utf8mb4',
    collation: dialect === 'mysql' ? 'utf8mb4_unicode_ci' : '',
    comment: '',
    columns: [
      {
        key: nextKey('col'),
        name: 'id',
        type: dialect === 'postgres' ? 'BIGSERIAL' : dialect === 'sqlite' ? 'INTEGER' : 'BIGINT',
        length: '',
        nullable: false,
        primaryKey: true,
        autoIncrement: true,
        unsigned: dialect === 'mysql',
        comment: '主键ID',
      },
    ],
    indexes: [],
  };
}

function cloneSchema(schema: TableSchema): TableSchema {
  return {
    ...schema,
    columns: schema.columns.map((c) => ({ ...c })),
    indexes: schema.indexes.map((i) => ({ ...i, columns: [...i.columns] })),
  };
}

export const TableDesigner: React.FC = () => {
  const {
    connections,
    activeConnectionId,
    activeDatabase,
    activeTable,
    activeTableSchema,
    designerMode,
    loadingSchema,
    refreshTables,
    selectTable,
    refreshActiveSchema,
    refreshHistory,
    openCreateTableDesigner,
  } = useAppStore();

  const activeConn = connections.find((c) => c.id === activeConnectionId);
  const dialect: SqlDialect = toSqlDialect(activeConn?.type);
  const activePresets =
    dialect === 'postgres'
      ? PG_COLUMN_PRESETS
      : dialect === 'sqlite'
        ? SQLITE_COLUMN_PRESETS
        : COLUMN_PRESETS;
  const activeTypeGroups =
    dialect === 'postgres'
      ? PG_COMMON_TYPES
      : dialect === 'sqlite'
        ? SQLITE_COMMON_TYPES
        : MYSQL_COMMON_TYPES;
  const [draft, setDraft] = useState<TableSchema | null>(null);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [colSearch, setColSearch] = useState('');
  const [codeDrawerOpen, setCodeDrawerOpen] = useState(false);

  // JSON-to-Table modal state
  const [jsonModalOpen, setJsonModalOpen] = useState(false);
  const [jsonInput, setJsonInput] = useState(
    '{\n  "orderNo": "ORD20260001",\n  "userId": 1001,\n  "totalAmount": 199.50,\n  "isPaid": true,\n  "payTime": "2026-12-18 12:30:00",\n  "remark": "示例订单"\n}'
  );
  const [jsonSnakeCase, setJsonSnakeCase] = useState(true);
  const [jsonAutoId, setJsonAutoId] = useState(true);
  const [jsonAutoTimestamps, setJsonAutoTimestamps] = useState(true);

  useEffect(() => {
    if (!activeDatabase) {
      setDraft(null);
      return;
    }
    if (designerMode === 'create') {
      setDraft(createBlankSchema(activeDatabase, dialect));
    } else if (activeTableSchema) {
      setDraft(cloneSchema(activeTableSchema));
    } else {
      setDraft(null);
    }
  }, [designerMode, activeDatabase, activeTableSchema, dialect]);

  const ddl = useMemo(() => {
    if (!draft) {
      return { sql: '', rollbackHint: '', hasChanges: false, warnings: [] };
    }
    if (designerMode === 'create') {
      return buildCreateTableSql(draft, dialect);
    }
    if (!activeTableSchema) {
      return { sql: '', rollbackHint: '', hasChanges: false, warnings: [] };
    }
    return buildAlterTableSql(activeTableSchema, draft, dialect);
  }, [draft, designerMode, activeTableSchema, dialect]);

  if (!activeConnectionId || !activeDatabase) {
    return (
      <div className="card-panel">
        <Empty description="请先在左侧选择 MySQL / PostgreSQL / SQLite 连接和数据库，即可可视化建表或修改表结构" />
      </div>
    );
  }

  if (designerMode === 'alter' && !activeTable) {
    return (
      <div className="card-panel" style={{ textAlign: 'center', padding: 48 }}>
        <Empty description="请在左侧选择一张表进行结构修改，或直接点击下方按钮新建数据表">
          <Button type="primary" icon={<PlusOutlined />} onClick={openCreateTableDesigner}>
            点选新建数据表
          </Button>
        </Empty>
      </div>
    );
  }

  if (!draft) {
    return (
      <div className="card-panel" style={{ padding: 48, textAlign: 'center' }}>
        <Typography.Text type="secondary">
          {loadingSchema ? '正在加载表结构...' : '等待表结构加载'}
        </Typography.Text>
      </div>
    );
  }

  const updateColumn = (key: string, patch: Partial<ColumnDef>) => {
    setDraft((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        columns: prev.columns.map((col) => {
          if (col.key !== key) return col;
          const updated = { ...col, ...patch };
          if (patch.type && patch.type !== col.type && patch.length === undefined) {
            updated.length = MYSQL_TYPE_DEFAULT_LENGTH[patch.type] ?? '';
          }
          if (patch.primaryKey) {
            updated.nullable = false;
          }
          if (patch.autoIncrement) {
            updated.primaryKey = true;
            updated.nullable = false;
          }
          return updated;
        }),
      };
    });
  };

  const addEmptyColumn = () => {
    setDraft((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        columns: [
          ...prev.columns,
          {
            key: nextKey('col'),
            name: '',
            type: dialect === 'sqlite' ? 'TEXT' : 'VARCHAR',
            length: dialect === 'sqlite' ? '' : '64',
            nullable: true,
            primaryKey: false,
            autoIncrement: false,
            unsigned: false,
            comment: '',
          },
        ],
      };
    });
  };

  const applyColumnPreset = (presetId: string) => {
    const preset = activePresets.find((p) => p.id === presetId);
    if (!preset) return;
    setDraft((prev) => {
      if (!prev) return prev;
      const existingNames = new Set(prev.columns.map((c) => c.name.toLowerCase()));
      const toAdd: ColumnDef[] = preset.columns
        .filter((c) => !existingNames.has(c.name.toLowerCase()))
        .map((c) => ({ ...c, key: nextKey('col') }));
      if (toAdd.length === 0) {
        message.info('这些模板字段已存在于当前表中');
        return prev;
      }
      return { ...prev, columns: [...prev.columns, ...toAdd] };
    });
  };

  const applyTableTemplate = (templateId: string) => {
    const tpl = TABLE_TEMPLATES.find((t) => t.id === templateId);
    if (!tpl || !activeDatabase) return;
    const mappedColumns: ColumnDef[] = tpl.columns.map((c) => {
      if (dialect === 'postgres') {
        let pgType = c.type;
        let pgLen = c.length ?? '';
        if (c.autoIncrement && pgType === 'BIGINT') pgType = 'BIGSERIAL';
        else if (c.autoIncrement && pgType === 'INT') pgType = 'SERIAL';
        else if (pgType === 'TINYINT') pgType = 'SMALLINT';
        else if (pgType === 'INT') pgType = 'INTEGER';
        else if (pgType === 'DATETIME') pgType = 'TIMESTAMPTZ';
        else if (pgType === 'DECIMAL') pgType = 'NUMERIC';
        if (pgType === 'BIGSERIAL' || pgType === 'SERIAL' || pgType === 'SMALLINT' || pgType === 'INTEGER') {
          pgLen = '';
        }
        return {
          ...c,
          type: pgType,
          length: pgLen,
          unsigned: false,
          onUpdateCurrentTimestamp: false,
          key: nextKey('col'),
        };
      }
      if (dialect === 'sqlite') {
        let sqType = 'TEXT';
        if (['BIGINT', 'INT', 'INTEGER', 'TINYINT', 'SMALLINT'].includes(c.type)) sqType = 'INTEGER';
        else if (['DECIMAL', 'NUMERIC'].includes(c.type)) sqType = 'NUMERIC';
        else if (['FLOAT', 'DOUBLE', 'REAL'].includes(c.type)) sqType = 'REAL';
        else if (['DATETIME', 'TIMESTAMP', 'DATE'].includes(c.type)) sqType = 'TEXT';
        return {
          ...c,
          type: sqType,
          length: '',
          unsigned: false,
          onUpdateCurrentTimestamp: false,
          key: nextKey('col'),
        };
      }
      return { ...c, key: nextKey('col') };
    });

    setDraft({
      database: activeDatabase,
      name: tpl.tableName,
      engine: dialect === 'postgres' ? 'public' : dialect === 'sqlite' ? 'SQLite' : 'InnoDB',
      charset: dialect === 'postgres' ? 'UTF8' : dialect === 'sqlite' ? 'UTF-8' : 'utf8mb4',
      collation: dialect === 'mysql' ? 'utf8mb4_unicode_ci' : '',
      comment: tpl.comment,
      columns: mappedColumns,
      indexes: tpl.indexes.map((i) => ({ ...i, key: nextKey('idx'), columns: [...i.columns] })),
    });
    message.success(`已套用「${tpl.label}」，可继续点选微调`);
  };

  const moveColumn = (colKey: string, delta: -1 | 1) => {
    setDraft((prev) => {
      if (!prev) return prev;
      const index = prev.columns.findIndex((c) => c.key === colKey);
      if (index < 0) return prev;
      const target = index + delta;
      if (target < 0 || target >= prev.columns.length) return prev;
      const nextCols = [...prev.columns];
      [nextCols[index], nextCols[target]] = [nextCols[target], nextCols[index]];
      return { ...prev, columns: nextCols };
    });
  };

  const removeColumn = (key: string) => {
    setDraft((prev) => {
      if (!prev) return prev;
      return { ...prev, columns: prev.columns.filter((c) => c.key !== key) };
    });
  };

  const addIndex = () => {
    setDraft((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        indexes: [
          ...prev.indexes,
          {
            key: nextKey('idx'),
            name: `idx_${prev.indexes.length + 1}`,
            type: 'INDEX',
            columns: [],
            comment: '',
          },
        ],
      };
    });
  };

  const updateIndex = (key: string, patch: Partial<IndexDef>) => {
    setDraft((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        indexes: prev.indexes.map((idx) => {
          if (idx.key !== key) return idx;
          const nextIdx = { ...idx, ...patch };
          // Auto-suggest index name if still default
          if (
            patch.columns &&
            patch.columns.length > 0 &&
            (!idx.originalName && (/^idx_\d+$/.test(idx.name) || idx.name === ''))
          ) {
            const prefix = nextIdx.type === 'UNIQUE' ? 'uk' : 'idx';
            nextIdx.name = `${prefix}_${patch.columns.join('_')}`.slice(0, 60);
          }
          return nextIdx;
        }),
      };
    });
  };

  const removeIndex = (key: string) => {
    setDraft((prev) => {
      if (!prev) return prev;
      return { ...prev, indexes: prev.indexes.filter((i) => i.key !== key) };
    });
  };

  const handleReset = () => {
    if (designerMode === 'create') {
      setDraft(createBlankSchema(activeDatabase, dialect));
    } else if (activeTableSchema) {
      setDraft(cloneSchema(activeTableSchema));
    }
    message.info('已重置未提交的改动');
  };

  const handleSubmitDdl = async () => {
    if (!ddl.hasChanges || !draft.name.trim()) return;
    setSubmitting(true);
    try {
      await unwrap(
        getApi().mysql.executeSql({
          connectionId: activeConnectionId,
          database: activeDatabase,
          table: draft.name.trim(),
          sql: ddl.sql,
          category: designerMode === 'create' ? 'CREATE_TABLE' : 'ALTER_TABLE',
          summary:
            designerMode === 'create'
              ? `新建数据表 ${draft.name.trim()}`
              : `修改表结构 ${draft.name.trim()}`,
          rollbackHint: ddl.rollbackHint,
        })
      );
      message.success(
        designerMode === 'create'
          ? `数据表 ${draft.name.trim()} 创建成功！`
          : `表结构 ${draft.name.trim()} 修改成功！`
      );
      setPreviewOpen(false);
      await refreshTables();
      await selectTable(draft.name.trim(), 'designer');
      await refreshActiveSchema();
      await refreshHistory();
    } catch (err) {
      message.error(err instanceof Error ? err.message : '执行 DDL 失败');
    } finally {
      setSubmitting(false);
    }
  };

  const handleApplyJsonInfer = () => {
    try {
      const res = inferColumnsFromJson(
        jsonInput,
        {
          convertSnakeCase: jsonSnakeCase,
          ensurePrimaryKeyId: jsonAutoId,
          appendTimestamps: jsonAutoTimestamps,
        },
        dialect
      );
      setDraft((prev) =>
        prev
          ? {
              ...prev,
              columns: res.columns.map((c) => ({ ...c, key: nextKey('col') })),
            }
          : prev
      );
      setJsonModalOpen(false);
      message.success(`已从 JSON 自动反推出 ${res.columns.length} 个字段，可继续微调`);
    } catch (err) {
      message.error(err instanceof Error ? err.message : 'JSON 格式解析失败');
    }
  };

  const columnNames = draft.columns.map((c) => c.name.trim()).filter(Boolean);
  const filteredColumns = colSearch.trim()
    ? draft.columns.filter(
        (c) =>
          c.name.toLowerCase().includes(colSearch.trim().toLowerCase()) ||
          (c.comment ?? '').toLowerCase().includes(colSearch.trim().toLowerCase())
      )
    : draft.columns;

  return (
    <Space direction="vertical" style={{ width: '100%' }} size={12}>
      {/* Header Bar */}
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
            <Tag color={designerMode === 'create' ? 'green' : 'blue'} style={{ fontSize: 13 }}>
              {designerMode === 'create' ? '新建数据表' : '修改表结构'}
            </Tag>
            <Typography.Text strong style={{ fontSize: 15 }}>
              {activeDatabase}.{draft.name || '(未命名表)'}
            </Typography.Text>
          </Space>

          <Space wrap>
            {designerMode === 'create' && (
              <Space size={6} wrap>
                <Button
                  size="small"
                  type="primary"
                  ghost
                  icon={<FileAddOutlined />}
                  onClick={() => setJsonModalOpen(true)}
                >
                  从 JSON 反推建表
                </Button>
                <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                  模板：
                </Typography.Text>
                {TABLE_TEMPLATES.map((tpl) => (
                  <Button
                    key={tpl.id}
                    size="small"
                    icon={<ThunderboltOutlined />}
                    onClick={() => applyTableTemplate(tpl.id)}
                  >
                    {tpl.label}
                  </Button>
                ))}
              </Space>
            )}
            <Button icon={<CodeOutlined />} onClick={() => setCodeDrawerOpen(true)}>
              生成实体代码
            </Button>
            <Button icon={<ReloadOutlined />} onClick={handleReset}>
              重置改动
            </Button>
            <Button
              type="primary"
              icon={<CheckOutlined />}
              disabled={!ddl.hasChanges}
              onClick={() => setPreviewOpen(true)}
            >
              {designerMode === 'create' ? '预览 SQL 并创建表' : '预览 SQL 并提交修改'}
            </Button>
          </Space>
        </div>

        {/* Table Meta Form */}
        <Row gutter={12}>
          <Col span={7}>
            <Typography.Text type="secondary" style={{ fontSize: 12 }}>
              表名 (Table Name)
            </Typography.Text>
            <Input
              style={{ marginTop: 4 }}
              placeholder="例如：biz_order"
              value={draft.name}
              onChange={(e) => setDraft({ ...draft, name: e.target.value })}
            />
          </Col>
          <Col span={8}>
            <Typography.Text type="secondary" style={{ fontSize: 12 }}>
              表注释 (Comment)
            </Typography.Text>
            <Input
              style={{ marginTop: 4 }}
              placeholder="例如：业务订单主表"
              value={draft.comment}
              onChange={(e) => setDraft({ ...draft, comment: e.target.value })}
            />
          </Col>
          {dialect === 'mysql' ? (
            <>
              <Col span={4}>
                <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                  存储引擎
                </Typography.Text>
                <Select
                  style={{ width: '100%', marginTop: 4 }}
                  value={draft.engine}
                  onChange={(val) => setDraft({ ...draft, engine: val })}
                  options={[
                    { value: 'InnoDB', label: 'InnoDB' },
                    { value: 'MyISAM', label: 'MyISAM' },
                    { value: 'MEMORY', label: 'MEMORY' },
                  ]}
                />
              </Col>
              <Col span={5}>
                <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                  字符集
                </Typography.Text>
                <Select
                  style={{ width: '100%', marginTop: 4 }}
                  value={draft.charset}
                  onChange={(val) =>
                    setDraft({
                      ...draft,
                      charset: val,
                      collation: val === 'utf8mb4' ? 'utf8mb4_unicode_ci' : `${val}_general_ci`,
                    })
                  }
                  options={[
                    { value: 'utf8mb4', label: 'utf8mb4' },
                    { value: 'utf8', label: 'utf8' },
                    { value: 'latin1', label: 'latin1' },
                  ]}
                />
              </Col>
            </>
          ) : dialect === 'sqlite' ? (
            <Col span={9}>
              <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                SQLite 信息
              </Typography.Text>
              <div style={{ marginTop: 8 }}>
                <Space size={6}>
                  <Tag color="cyan">SQLite</Tag>
                  <Tag>本地文件库 ({activeDatabase})</Tag>
                  <Tag>UTF-8</Tag>
                </Space>
              </div>
            </Col>
          ) : (
            <Col span={9}>
              <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                PostgreSQL 信息
              </Typography.Text>
              <div style={{ marginTop: 8 }}>
                <Space size={6}>
                  <Tag color="purple">PostgreSQL</Tag>
                  <Tag>Schema: {draft.engine || 'public'}</Tag>
                  <Tag>UTF8</Tag>
                </Space>
              </div>
            </Col>
          )}
        </Row>
      </div>

      {/* Columns & Indexes Editor */}
      <div className="card-panel">
        <Tabs
          defaultActiveKey="columns"
          items={[
            {
              key: 'columns',
              label: `字段设计 (${draft.columns.length})`,
              children: (
                <div>
                  {/* Point-and-click field presets */}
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
                      <Button type="primary" ghost size="small" icon={<PlusOutlined />} onClick={addEmptyColumn}>
                        新增字段
                      </Button>
                      <Divider type="vertical" />
                      <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                        常用字段一键添加：
                      </Typography.Text>
                      {activePresets.map((preset) => (
                        <Tooltip key={preset.id} title={preset.description}>
                          <Button size="small" onClick={() => applyColumnPreset(preset.id)}>
                            {preset.label}
                          </Button>
                        </Tooltip>
                      ))}
                    </Space>
                    <Input
                      size="small"
                      allowClear
                      style={{ width: 170 }}
                      prefix={<SearchOutlined style={{ color: 'var(--text-muted)' }} />}
                      placeholder="筛选字段名/注释..."
                      value={colSearch}
                      onChange={(e) => setColSearch(e.target.value)}
                    />
                  </div>

                  <Table<ColumnDef>
                    rowKey="key"
                    size="small"
                    pagination={false}
                    scroll={{ x: 1120 }}
                    dataSource={filteredColumns}
                    columns={[
                      {
                        title: '字段名',
                        width: 155,
                        render: (_, row) => (
                          <Input
                            size="small"
                            placeholder="column_name"
                            value={row.name}
                            onChange={(e) => updateColumn(row.key, { name: e.target.value })}
                          />
                        ),
                      },
                      {
                        title: '数据类型',
                        width: 135,
                        render: (_, row) => (
                          <Select
                            size="small"
                            showSearch
                            style={{ width: '100%' }}
                            value={row.type}
                            onChange={(val) => updateColumn(row.key, { type: val })}
                            options={activeTypeGroups.map((group) => ({
                              label: group.group,
                              options: group.types.map((t) => ({ value: t, label: t })),
                            }))}
                          />
                        ),
                      },
                      {
                        title: '长度 / 精度',
                        width: 105,
                        render: (_, row) => (
                          <Input
                            size="small"
                            placeholder="如 64 / 10,2"
                            value={row.length ?? ''}
                            onChange={(e) => updateColumn(row.key, { length: e.target.value })}
                          />
                        ),
                      },
                      {
                        title: '主键',
                        width: 52,
                        align: 'center',
                        render: (_, row) => (
                          <Checkbox
                            checked={row.primaryKey}
                            onChange={(e) => updateColumn(row.key, { primaryKey: e.target.checked })}
                          />
                        ),
                      },
                      {
                        title: '自增',
                        width: 52,
                        align: 'center',
                        render: (_, row) => (
                          <Checkbox
                            checked={row.autoIncrement}
                            onChange={(e) =>
                              updateColumn(row.key, { autoIncrement: e.target.checked })
                            }
                          />
                        ),
                      },
                      {
                        title: '可空',
                        width: 52,
                        align: 'center',
                        render: (_, row) => (
                          <Checkbox
                            checked={row.nullable}
                            disabled={row.primaryKey}
                            onChange={(e) => updateColumn(row.key, { nullable: e.target.checked })}
                          />
                        ),
                      },
                      ...(dialect === 'mysql'
                        ? [
                            {
                              title: '无符号',
                              width: 60,
                              align: 'center' as const,
                              render: (_: unknown, row: ColumnDef) => (
                                <Checkbox
                                  checked={row.unsigned}
                                  onChange={(e) =>
                                    updateColumn(row.key, { unsigned: e.target.checked })
                                  }
                                />
                              ),
                            },
                          ]
                        : []),
                      {
                        title: '默认值',
                        width: 150,
                        render: (_, row) => (
                          <Input
                            size="small"
                            placeholder="留空 / CURRENT_TIMESTAMP"
                            disabled={row.autoIncrement}
                            value={row.defaultValue ?? ''}
                            onChange={(e) =>
                              updateColumn(row.key, {
                                defaultValue: e.target.value,
                                defaultExpression: /^CURRENT_TIMESTAMP/i.test(e.target.value.trim()),
                              })
                            }
                          />
                        ),
                      },
                      {
                        title: '字段注释',
                        width: 180,
                        render: (_, row) => (
                          <Input
                            size="small"
                            placeholder="业务含义说明"
                            value={row.comment ?? ''}
                            onChange={(e) => updateColumn(row.key, { comment: e.target.value })}
                          />
                        ),
                      },
                      {
                        title: '操作',
                        width: 100,
                        fixed: 'right',
                        render: (_, row) => {
                          const realIdx = draft.columns.findIndex((c) => c.key === row.key);
                          const isSearching = colSearch.trim().length > 0;
                          return (
                            <Space size={2}>
                              <Button
                                type="text"
                                size="small"
                                icon={<ArrowUpOutlined />}
                                disabled={isSearching || realIdx <= 0}
                                onClick={() => moveColumn(row.key, -1)}
                              />
                              <Button
                                type="text"
                                size="small"
                                icon={<ArrowDownOutlined />}
                                disabled={isSearching || realIdx >= draft.columns.length - 1}
                                onClick={() => moveColumn(row.key, 1)}
                              />
                              <Button
                                type="text"
                                size="small"
                                danger
                                icon={<DeleteOutlined />}
                                onClick={() => removeColumn(row.key)}
                              />
                            </Space>
                          );
                        },
                      },
                    ]}
                  />
                </div>
              ),
            },
            {
              key: 'indexes',
              label: `索引管理 (${draft.indexes.length})`,
              children: (
                <div>
                  <Button
                    type="primary"
                    ghost
                    size="small"
                    icon={<PlusOutlined />}
                    style={{ marginBottom: 10 }}
                    onClick={addIndex}
                  >
                    新增索引
                  </Button>
                  <Table<IndexDef>
                    rowKey="key"
                    size="small"
                    pagination={false}
                    dataSource={draft.indexes}
                    locale={{ emptyText: '暂无二级索引，点击上方“新增索引”即可通过点选字段创建' }}
                    columns={[
                      {
                        title: '索引名称',
                        width: 200,
                        render: (_, row) => (
                          <Input
                            size="small"
                            value={row.name}
                            onChange={(e) => updateIndex(row.key, { name: e.target.value })}
                          />
                        ),
                      },
                      {
                        title: '索引类型',
                        width: 150,
                        render: (_, row) => (
                          <Select<IndexType>
                            size="small"
                            style={{ width: '100%' }}
                            value={row.type}
                            onChange={(val) => updateIndex(row.key, { type: val })}
                            options={[
                              { value: 'INDEX', label: '普通索引 (INDEX)' },
                              { value: 'UNIQUE', label: '唯一索引 (UNIQUE)' },
                              { value: 'FULLTEXT', label: '全文索引 (FULLTEXT)' },
                            ]}
                          />
                        ),
                      },
                      {
                        title: '包含字段（按顺序选择）',
                        render: (_, row) => (
                          <Select
                            mode="multiple"
                            size="small"
                            style={{ width: '100%' }}
                            placeholder="点选字段组成单列或联合索引"
                            value={row.columns}
                            onChange={(vals) => updateIndex(row.key, { columns: vals })}
                            options={columnNames.map((n) => ({ value: n, label: n }))}
                          />
                        ),
                      },
                      {
                        title: '索引注释',
                        width: 180,
                        render: (_, row) => (
                          <Input
                            size="small"
                            value={row.comment ?? ''}
                            onChange={(e) => updateIndex(row.key, { comment: e.target.value })}
                          />
                        ),
                      },
                      {
                        title: '删除',
                        width: 64,
                        render: (_, row) => (
                          <Button
                            type="text"
                            size="small"
                            danger
                            icon={<DeleteOutlined />}
                            onClick={() => removeIndex(row.key)}
                          />
                        ),
                      },
                    ]}
                  />
                </div>
              ),
            },
          ]}
        />
      </div>

      {/* Real-time DDL Preview */}
      <div className="card-panel">
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            marginBottom: 8,
          }}
        >
          <Space>
            <Typography.Text strong>实时 SQL 预览</Typography.Text>
            {ddl.hasChanges ? (
              <Tag color="processing">有待提交变更</Tag>
            ) : (
              <Tag>无变更</Tag>
            )}
          </Space>
          <Button
            type="primary"
            size="small"
            disabled={!ddl.hasChanges}
            onClick={() => setPreviewOpen(true)}
          >
            提交执行
          </Button>
        </div>

        {ddl.warnings.length > 0 && (
          <Alert
            type="warning"
            showIcon
            style={{ marginBottom: 8 }}
            message={ddl.warnings.join('；')}
          />
        )}
        <pre className="sql-code-box sql-code-box-compact">{ddl.sql}</pre>
      </div>

      <SqlPreviewModal
        open={previewOpen}
        title={designerMode === 'create' ? '确认创建数据表' : '确认修改表结构'}
        sql={ddl.sql}
        rollbackHint={ddl.rollbackHint}
        warnings={ddl.warnings}
        env={activeConn?.env}
        loading={submitting}
        onCancel={() => setPreviewOpen(false)}
        onConfirm={handleSubmitDdl}
      />

      <EntityCodeDrawer
        open={codeDrawerOpen}
        schema={draft}
        onClose={() => setCodeDrawerOpen(false)}
      />

      <Modal
        open={jsonModalOpen}
        title="粘贴 JSON 样例 → 自动反推 MySQL 表字段"
        width={640}
        onCancel={() => setJsonModalOpen(false)}
        onOk={handleApplyJsonInfer}
        okText="生成并填充到表设计器"
      >
        <Space direction="vertical" style={{ width: '100%' }} size={12}>
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>
            粘贴任意接口 JSON 对象或数组，QuickDB 将自动识别数值、金额、布尔、日期时间、嵌套 JSON 与字符串长度。
          </Typography.Text>
          <Input.TextArea
            rows={9}
            value={jsonInput}
            onChange={(e) => setJsonInput(e.target.value)}
            style={{ fontFamily: "'Cascadia Code', Consolas, monospace", fontSize: 12.5 }}
          />
          <Space wrap size={16}>
            <Checkbox checked={jsonSnakeCase} onChange={(e) => setJsonSnakeCase(e.target.checked)}>
              驼峰字段名转下划线 (userId → user_id)
            </Checkbox>
            <Checkbox checked={jsonAutoId} onChange={(e) => setJsonAutoId(e.target.checked)}>
              无主键时自动补充自增 id
            </Checkbox>
            <Checkbox
              checked={jsonAutoTimestamps}
              onChange={(e) => setJsonAutoTimestamps(e.target.checked)}
            >
              自动补充 created_at / updated_at
            </Checkbox>
          </Space>
        </Space>
      </Modal>
    </Space>
  );
};
