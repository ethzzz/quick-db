import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Button,
  Checkbox,
  Drawer,
  Dropdown,
  Empty,
  Form,
  Input,
  InputNumber,
  Modal,
  Select,
  Space,
  Table,
  Tag,
  Tooltip,
  Typography,
  message,
} from 'antd';
import {
  CheckOutlined,
  CodeOutlined,
  CopyOutlined,
  DeleteOutlined,
  DownloadOutlined,
  EditOutlined,
  ExperimentOutlined,
  FilterOutlined,
  FormOutlined,
  PlusOutlined,
  ReloadOutlined,
  RollbackOutlined,
  SearchOutlined,
  StopOutlined,
  UploadOutlined,
} from '@ant-design/icons';
import type { MenuProps } from 'antd';
import type { ColumnDef, FilterCondition, FilterOperator } from '@shared/types';
import {
  buildCsvExport,
  buildInsertSqlExport,
  buildJsonExport,
} from '@shared/exportHelpers';
import {
  buildBatchUpdateColumnSql,
  buildDeleteRowsSql,
  buildInsertRowSql,
  buildUpdateRowSql,
  toSqlDialect,
} from '@shared/sqlBuilder';
import { getApi, unwrap } from '@renderer/api/client';
import { useAppStore } from '@renderer/store/useAppStore';
import { SqlPreviewModal } from './SqlPreviewModal';
import { DataImportModal } from './DataImportModal';
import { EntityCodeDrawer } from './EntityCodeDrawer';

const OPERATORS: FilterOperator[] = [
  '=',
  '!=',
  'LIKE',
  'NOT LIKE',
  '>',
  '>=',
  '<',
  '<=',
  'IN',
  'IS NULL',
  'IS NOT NULL',
];

const NUMERIC_TYPES = new Set([
  'TINYINT',
  'SMALLINT',
  'MEDIUMINT',
  'INT',
  'INTEGER',
  'BIGINT',
  'DECIMAL',
  'FLOAT',
  'DOUBLE',
]);

const NULL_SENTINEL = '__QUICKDB_NULL__';

function parseEnumValues(col?: ColumnDef): string[] {
  if (!col || col.type.toUpperCase() !== 'ENUM' || !col.length) return [];
  return col.length
    .split(',')
    .map((v) => v.trim().replace(/^['"]|['"]$/g, ''))
    .filter(Boolean);
}

function isBoolColumn(col?: ColumnDef): boolean {
  if (!col) return false;
  const upper = col.type.toUpperCase();
  return upper === 'BOOLEAN' || upper === 'BOOL';
}

function formatCellValue(val: unknown): string {
  if (val === null || val === undefined) return '';
  if (typeof val === 'object') return JSON.stringify(val);
  return String(val);
}

export const DataBrowser: React.FC = () => {
  const {
    connections,
    activeConnectionId,
    activeDatabase,
    activeTable,
    activeTableSchema,
    settings,
    dataRefreshTick,
    setActiveTab,
    refreshHistory,
    refreshTables,
  } = useAppStore();

  const activeConn = connections.find((c) => c.id === activeConnectionId);
  const dialect = toSqlDialect(activeConn?.type);

  const [rows, setRows] = useState<Record<string, unknown>[]>([]);
  const [columns, setColumns] = useState<string[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(settings.defaultPageSize || 20);
  const [orderBy, setOrderBy] = useState<string | undefined>(undefined);
  const [orderDir, setOrderDir] = useState<'ASC' | 'DESC'>('ASC');
  const [filters, setFilters] = useState<FilterCondition[]>([]);
  const [lastQuerySql, setLastQuerySql] = useState('');
  const [durationMs, setDurationMs] = useState(0);
  const [loading, setLoading] = useState(false);

  const [selectedRowKeys, setSelectedRowKeys] = useState<React.Key[]>([]);

  // Row Form Drawer state (Insert / Edit / Duplicate)
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerMode, setDrawerMode] = useState<'insert' | 'edit'>('insert');
  const [editingRow, setEditingRow] = useState<Record<string, unknown> | null>(null);
  const [nullFlags, setNullFlags] = useState<Record<string, boolean>>({});
  const [rowForm] = Form.useForm();

  // Pending SQL preview confirmation
  const [pendingAction, setPendingAction] = useState<{
    title: string;
    sql: string;
    rollbackHint?: string;
    category: 'INSERT_ROW' | 'UPDATE_ROW' | 'DELETE_ROWS' | 'BATCH_UPDATE';
    summary: string;
    danger?: boolean;
    clearInlineEdits?: boolean;
  } | null>(null);
  const [executing, setExecuting] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [codeDrawerOpen, setCodeDrawerOpen] = useState(false);

  // Double-click inline cell edit state: rowKey -> { colName: newValue }
  const [editingCell, setEditingCell] = useState<{ rowKey: string; colName: string } | null>(null);
  const [editingDraftValue, setEditingDraftValue] = useState<string>('');
  const [inlineEdits, setInlineEdits] = useState<Record<string, Record<string, unknown>>>({});

  // Batch column update modal state
  const [batchColModalOpen, setBatchColModalOpen] = useState(false);
  const [batchColName, setBatchColName] = useState<string>('');
  const [batchColValue, setBatchColValue] = useState<string>('');
  const [batchColSetNull, setBatchColSetNull] = useState(false);

  const prevTableCtxRef = useRef<string>('');

  const fetchRows = useCallback(
    async (opts?: {
      nextPage?: number;
      nextPageSize?: number;
      nextFilters?: FilterCondition[];
      nextOrderBy?: string | null;
    }) => {
      if (!activeConnectionId || !activeDatabase || !activeTable) return;
      const targetPage = opts?.nextPage ?? page;
      const targetSize = opts?.nextPageSize ?? pageSize;
      const targetFilters = opts?.nextFilters ?? filters;
      const targetOrderBy = opts?.nextOrderBy === null ? undefined : (opts?.nextOrderBy ?? orderBy);

      setLoading(true);
      try {
        const res = await unwrap(
          getApi().mysql.queryRows({
            connectionId: activeConnectionId,
            database: activeDatabase,
            table: activeTable,
            page: targetPage,
            pageSize: targetSize,
            orderBy: targetOrderBy,
            orderDir,
            filters: targetFilters.filter(
              (f) =>
                f.column &&
                (f.operator === 'IS NULL' || f.operator === 'IS NOT NULL' || f.value !== '')
            ),
          })
        );
        setRows(res.rows);
        setColumns(res.columns);
        setTotal(res.total);
        setLastQuerySql(res.sql);
        setDurationMs(res.durationMs);
        setSelectedRowKeys([]);
        setInlineEdits({});
        setEditingCell(null);
      } catch (err) {
        message.error(err instanceof Error ? err.message : '加载表数据失败');
      } finally {
        setLoading(false);
      }
    },
    [activeConnectionId, activeDatabase, activeTable, page, pageSize, orderBy, orderDir, filters]
  );

  // Atomically reset pagination/filters when switching tables without issuing a stale-filter query
  useEffect(() => {
    const ctxKey = `${activeConnectionId ?? ''}::${activeDatabase ?? ''}::${activeTable ?? ''}`;
    if (prevTableCtxRef.current !== ctxKey) {
      prevTableCtxRef.current = ctxKey;
      setPage(1);
      setOrderBy(undefined);
      setFilters([]);
      setSelectedRowKeys([]);
      if (activeConnectionId && activeDatabase && activeTable) {
        void fetchRows({ nextPage: 1, nextFilters: [], nextOrderBy: null });
      }
      return;
    }
    void fetchRows();
  }, [activeConnectionId, activeDatabase, activeTable, fetchRows, dataRefreshTick]);

  const rowKeyFn = useCallback(
    (record: Record<string, unknown>, idx?: number) => {
      const pkCols = activeTableSchema?.columns.filter((c) => c.primaryKey) ?? [];
      if (pkCols.length > 0) {
        return pkCols.map((c) => String(record[c.name] ?? '')).join('::');
      }
      return String(idx ?? JSON.stringify(record));
    },
    [activeTableSchema]
  );

  const selectedRows = useMemo(() => {
    const keySet = new Set(selectedRowKeys.map(String));
    return rows.filter((r, idx) => keySet.has(rowKeyFn(r, idx)));
  }, [rows, selectedRowKeys, rowKeyFn]);

  if (!activeConnectionId || !activeDatabase || !activeTable || !activeTableSchema) {
    return (
      <div className="card-panel">
        <Empty description="请在左侧选择一张数据表，即可通过表单便捷进行筛选、新增、修改与批量删除" />
      </div>
    );
  }

  const addFilter = () => {
    const firstCol = activeTableSchema.columns[0]?.name ?? '';
    setFilters((prev) => [
      ...prev,
      { id: String(Date.now() + Math.random()), column: firstCol, operator: '=', value: '' },
    ]);
  };

  const updateFilter = (id: string, patch: Partial<FilterCondition>) => {
    setFilters((prev) => prev.map((f) => (f.id === id ? { ...f, ...patch } : f)));
  };

  const removeFilter = (id: string) => {
    const next = filters.filter((f) => f.id !== id);
    setFilters(next);
    setPage(1);
    void fetchRows({ nextPage: 1, nextFilters: next });
  };

  const openInsertDrawer = (sourceRow?: Record<string, unknown>) => {
    setDrawerMode('insert');
    setEditingRow(null);
    const initialVals: Record<string, unknown> = {};
    const nextNulls: Record<string, boolean> = {};

    for (const col of activeTableSchema.columns) {
      if (col.autoIncrement) {
        initialVals[col.name] = undefined;
      } else if (sourceRow) {
        const val = sourceRow[col.name];
        if (val === null) {
          nextNulls[col.name] = true;
          initialVals[col.name] = undefined;
        } else {
          initialVals[col.name] = typeof val === 'object' ? JSON.stringify(val) : val;
        }
      } else if (col.defaultValue !== undefined && !col.defaultExpression) {
        initialVals[col.name] = col.defaultValue;
      } else {
        initialVals[col.name] = undefined;
      }
    }

    setNullFlags(nextNulls);
    rowForm.resetFields();
    rowForm.setFieldsValue(initialVals);
    setDrawerOpen(true);
  };

  const openEditDrawer = (row: Record<string, unknown>) => {
    setDrawerMode('edit');
    setEditingRow(row);
    const initialVals: Record<string, unknown> = {};
    const nextNulls: Record<string, boolean> = {};

    for (const col of activeTableSchema.columns) {
      const val = row[col.name];
      if (val === null || val === undefined) {
        nextNulls[col.name] = true;
        initialVals[col.name] = undefined;
      } else {
        initialVals[col.name] = typeof val === 'object' ? JSON.stringify(val) : val;
      }
    }
    setNullFlags(nextNulls);
    rowForm.resetFields();
    rowForm.setFieldsValue(initialVals);
    setDrawerOpen(true);
  };

  const handlePrepareRowSubmit = async () => {
    const formValues = rowForm.getFieldsValue();
    const payload: Record<string, unknown> = {};

    for (const col of activeTableSchema.columns) {
      if (nullFlags[col.name]) {
        payload[col.name] = null;
        continue;
      }
      const raw = formValues[col.name];
      if (drawerMode === 'insert') {
        if (raw === undefined || raw === '') {
          // Omit auto_increment or fields with default expressions so MySQL fills them
          if (col.autoIncrement || col.defaultExpression || col.defaultValue !== undefined) {
            continue;
          }
          if (col.nullable) {
            payload[col.name] = null;
            continue;
          }
        }
      }
      payload[col.name] = raw;
    }

    if (drawerMode === 'insert') {
      const built = buildInsertRowSql(
        activeDatabase,
        activeTable,
        payload,
        activeTableSchema.columns,
        dialect
      );
      setPendingAction({
        title: `确认表单新增记录到 ${activeTable}`,
        sql: built.sql,
        rollbackHint: built.rollbackHint,
        category: 'INSERT_ROW',
        summary: `新增 1 条记录到 ${activeTable}`,
      });
    } else if (editingRow) {
      const built = buildUpdateRowSql(
        activeDatabase,
        activeTable,
        editingRow,
        payload,
        activeTableSchema.columns,
        dialect
      );
      if (!built.hasChanges) {
        message.info('当前表单没有任何字段被修改');
        return;
      }
      setPendingAction({
        title: `确认更新 ${activeTable} 记录`,
        sql: built.sql,
        rollbackHint: built.rollbackHint,
        category: 'UPDATE_ROW',
        summary: `更新 ${activeTable} 的 1 条记录`,
      });
    }
  };

  const handlePrepareDelete = (targetRows: Record<string, unknown>[]) => {
    if (targetRows.length === 0) return;
    const built = buildDeleteRowsSql(
      activeDatabase,
      activeTable,
      targetRows,
      activeTableSchema.columns,
      dialect
    );
    setPendingAction({
      title: `确认删除 ${targetRows.length} 条数据`,
      sql: built.sql,
      rollbackHint: built.rollbackHint,
      category: 'DELETE_ROWS',
      summary: `从 ${activeTable} 删除 ${targetRows.length} 条记录`,
      danger: true,
    });
  };

  const handleExecutePending = async () => {
    if (!pendingAction) return;
    setExecuting(true);
    try {
      await unwrap(
        getApi().mysql.executeSql({
          connectionId: activeConnectionId,
          database: activeDatabase,
          table: activeTable,
          sql: pendingAction.sql,
          category: pendingAction.category,
          summary: pendingAction.summary,
          rollbackHint: pendingAction.rollbackHint,
        })
      );
      message.success('操作执行成功');
      if (pendingAction.clearInlineEdits) {
        setInlineEdits({});
        setEditingCell(null);
      }
      setPendingAction(null);
      setDrawerOpen(false);
      setBatchColModalOpen(false);
      await fetchRows();
      await refreshTables();
      await refreshHistory();
    } catch (err) {
      message.error(err instanceof Error ? err.message : 'SQL 执行失败');
    } finally {
      setExecuting(false);
    }
  };

  const inlineEditCellCount = Object.values(inlineEdits).reduce(
    (sum, cols) => sum + Object.keys(cols).length,
    0
  );

  const runWithUnsavedGuard = (action: () => void) => {
    if (inlineEditCellCount === 0) {
      action();
      return;
    }
    Modal.confirm({
      title: `当前有 ${inlineEditCellCount} 处未提交的单元格修改`,
      content: '翻页、排序或刷新将清空尚未提交的原地编辑改动，是否确认放弃这些修改？',
      okText: '放弃修改并继续',
      okType: 'danger',
      cancelText: '返回提交',
      onOk: action,
    });
  };

  const clearStagedCell = (rowKey: string, colName: string) => {
    setInlineEdits((prev) => {
      if (!prev[rowKey]) return prev;
      const rowMap = { ...prev[rowKey] };
      delete rowMap[colName];
      if (Object.keys(rowMap).length === 0) {
        const next = { ...prev };
        delete next[rowKey];
        return next;
      }
      return { ...prev, [rowKey]: rowMap };
    });
  };

  const stageCellValue = (
    rowKey: string,
    colName: string,
    originalVal: unknown,
    nextVal: unknown
  ) => {
    const origIsNull = originalVal === null || originalVal === undefined;
    const nextIsNull = nextVal === null || nextVal === undefined;
    if (origIsNull && nextIsNull) {
      clearStagedCell(rowKey, colName);
      return;
    }
    if (!origIsNull && !nextIsNull && formatCellValue(originalVal) === formatCellValue(nextVal)) {
      clearStagedCell(rowKey, colName);
      return;
    }
    setInlineEdits((prev) => ({
      ...prev,
      [rowKey]: {
        ...(prev[rowKey] ?? {}),
        [colName]: nextVal,
      },
    }));
  };

  const startInlineEdit = (rowKey: string, colName: string, currentVal: unknown) => {
    setEditingCell({ rowKey, colName });
    setEditingDraftValue(formatCellValue(currentVal));
  };

  const commitInlineDraft = (rowKey: string, colName: string, originalVal: unknown) => {
    setEditingCell(null);
    const meta = activeTableSchema.columns.find((c) => c.name === colName);
    const nextVal = editingDraftValue === '' && meta?.nullable ? null : editingDraftValue;
    stageCellValue(rowKey, colName, originalVal, nextVal);
  };

  const handlePrepareInlineSubmit = () => {
    const sqlList: string[] = [];
    const rollbackList: string[] = [];
    rows.forEach((row, idx) => {
      const rk = String(rowKeyFn(row, idx));
      const patch = inlineEdits[rk];
      if (!patch || Object.keys(patch).length === 0) return;
      const built = buildUpdateRowSql(
        activeDatabase,
        activeTable,
        row,
        patch,
        activeTableSchema.columns,
        dialect
      );
      if (built.hasChanges) {
        sqlList.push(built.sql);
        if (built.rollbackHint) rollbackList.push(built.rollbackHint);
      }
    });
    if (sqlList.length === 0) {
      message.info('没有检测到需要提交的单元格修改');
      return;
    }
    setPendingAction({
      title: `确认提交 ${inlineEditCellCount} 处单元格原地修改（共 ${sqlList.length} 行）`,
      sql: sqlList.join('\n\n'),
      rollbackHint: rollbackList.join('\n\n'),
      category: 'UPDATE_ROW',
      summary: `原地编辑更新 ${activeTable} 共 ${sqlList.length} 行 (${inlineEditCellCount} 处单元格)`,
      clearInlineEdits: true,
    });
  };

  const openBatchColumnModal = () => {
    const firstEditable =
      activeTableSchema.columns.find((c) => !c.primaryKey && !c.autoIncrement) ??
      activeTableSchema.columns[0];
    setBatchColName(firstEditable?.name ?? '');
    setBatchColValue('');
    setBatchColSetNull(false);
    setBatchColModalOpen(true);
  };

  const handlePrepareBatchColUpdate = () => {
    if (!batchColName || selectedRows.length === 0) return;
    const nextVal = batchColSetNull ? null : batchColValue;
    const built = buildBatchUpdateColumnSql(
      activeDatabase,
      activeTable,
      selectedRows,
      activeTableSchema.columns,
      batchColName,
      nextVal,
      dialect
    );
    setPendingAction({
      title: `确认批量修改 ${selectedRows.length} 行数据的「${batchColName}」列`,
      sql: built.sql,
      rollbackHint: built.rollbackHint,
      category: 'BATCH_UPDATE',
      summary: `批量更新 ${activeTable}.${batchColName}（共 ${selectedRows.length} 行）`,
    });
  };

  const renderFieldInput = (col: ColumnDef) => {
    const isNull = Boolean(nullFlags[col.name]);
    const upperType = col.type.toUpperCase();

    if (upperType === 'ENUM' && col.length) {
      const opts = col.length
        .split(',')
        .map((v) => v.trim().replace(/^['"]|['"]$/g, ''))
        .filter(Boolean);
      return (
        <Select
          disabled={isNull}
          allowClear
          placeholder="请选择枚举值"
          options={opts.map((o) => ({ value: o, label: o }))}
        />
      );
    }

    if (upperType === 'BOOLEAN' || upperType === 'BOOL') {
      return (
        <Select
          disabled={isNull}
          allowClear
          placeholder="选择布尔值"
          options={[
            { value: 'true', label: 'true (真)' },
            { value: 'false', label: 'false (假)' },
          ]}
        />
      );
    }

    if (NUMERIC_TYPES.has(upperType)) {
      return (
        <InputNumber
          disabled={isNull}
          stringMode
          style={{ width: '100%' }}
          placeholder={col.autoIncrement ? '留空自动递增' : `输入 ${upperType} 数值`}
        />
      );
    }

    if (['TEXT', 'MEDIUMTEXT', 'LONGTEXT', 'JSON'].includes(upperType)) {
      return (
        <Input.TextArea
          disabled={isNull}
          rows={3}
          placeholder={upperType === 'JSON' ? '{"key": "value"}' : '输入文本内容'}
        />
      );
    }

    return (
      <Input
        disabled={isNull}
        placeholder={
          col.defaultExpression
            ? `留空使用默认 ${col.defaultValue}`
            : upperType === 'DATETIME' || upperType === 'TIMESTAMP'
              ? 'YYYY-MM-DD HH:mm:ss'
              : upperType === 'DATE'
                ? 'YYYY-MM-DD'
                : `输入 ${col.name}`
        }
      />
    );
  };

  // Sync pageSize when user changes defaultPageSize in settings
  useEffect(() => {
    setPageSize(settings.defaultPageSize || 20);
  }, [settings.defaultPageSize]);

  const handleExportRows = (format: 'csv' | 'json' | 'sql') => {
    if (!activeDatabase || !activeTable || !activeTableSchema || rows.length === 0) {
      message.warning('当前页没有可导出的数据');
      return;
    }
    let content = '';
    let mime = 'text/plain;charset=utf-8';
    let ext = format;
    if (format === 'csv') {
      content = buildCsvExport(columns, rows);
      mime = 'text/csv;charset=utf-8';
    } else if (format === 'json') {
      content = buildJsonExport(rows);
      mime = 'application/json;charset=utf-8';
    } else {
      content = buildInsertSqlExport(
        activeDatabase,
        activeTable,
        activeTableSchema.columns,
        rows,
        dialect
      );
      mime = 'text/sql;charset=utf-8';
      ext = 'sql';
    }
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${activeTable}-p${page}-${Date.now()}.${ext}`;
    a.click();
    URL.revokeObjectURL(url);
    message.success(`已导出当前页 ${rows.length} 条数据 (${ext.toUpperCase()})`);
  };

  const colMetaMap = new Map(activeTableSchema.columns.map((c) => [c.name, c]));

  return (
    <Space direction="vertical" style={{ width: '100%' }} size={12}>
      {/* Toolbar + Visual Filter Builder */}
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
            <Button type="primary" icon={<PlusOutlined />} onClick={() => openInsertDrawer()}>
              表单新增数据
            </Button>
            <Button
              icon={<ExperimentOutlined />}
              onClick={() => setActiveTab('mock')}
            >
              批量造测试数据
            </Button>
            <Button icon={<UploadOutlined />} onClick={() => setImportOpen(true)}>
              导入 JSON / CSV
            </Button>
            <Button icon={<CodeOutlined />} onClick={() => setCodeDrawerOpen(true)}>
              生成实体代码
            </Button>
            <Button
              disabled={selectedRows.length === 0}
              icon={<EditOutlined />}
              onClick={openBatchColumnModal}
            >
              批量改列值 ({selectedRows.length})
            </Button>
            <Button
              danger
              disabled={selectedRows.length === 0}
              icon={<DeleteOutlined />}
              onClick={() => handlePrepareDelete(selectedRows)}
            >
              批量删除 ({selectedRows.length})
            </Button>
            <Button icon={<FilterOutlined />} onClick={addFilter}>
              添加筛选条件
            </Button>
            {inlineEditCellCount > 0 && (
              <>
                <Button
                  type="primary"
                  icon={<CheckOutlined />}
                  onClick={handlePrepareInlineSubmit}
                >
                  提交单元格改动 ({inlineEditCellCount})
                </Button>
                <Button
                  icon={<RollbackOutlined />}
                  onClick={() => {
                    setInlineEdits({});
                    setEditingCell(null);
                  }}
                >
                  撤销
                </Button>
              </>
            )}
          </Space>

          <Space>
            <Typography.Text type="secondary" style={{ fontSize: 12 }}>
              共 {total} 条 · 耗时 {durationMs}ms
            </Typography.Text>
            <Dropdown
              disabled={rows.length === 0}
              menu={{
                items: [
                  {
                    key: 'csv',
                    label: '导出为 CSV（Excel 兼容）',
                    onClick: () => handleExportRows('csv'),
                  },
                  {
                    key: 'json',
                    label: '导出为 JSON',
                    onClick: () => handleExportRows('json'),
                  },
                  {
                    key: 'sql',
                    label: '导出为 SQL INSERT 语句',
                    onClick: () => handleExportRows('sql'),
                  },
                ],
              }}
            >
              <Button icon={<DownloadOutlined />}>导出当前页</Button>
            </Dropdown>
            <Button
              icon={<ReloadOutlined />}
              loading={loading}
              onClick={() => runWithUnsavedGuard(() => void fetchRows())}
            >
              刷新
            </Button>
          </Space>
        </div>

        {/* Visual Filter Rows */}
        {filters.length > 0 && (
          <div
            style={{
              marginTop: 12,
              paddingTop: 10,
              borderTop: '1px solid var(--border-subtle)',
              display: 'flex',
              flexDirection: 'column',
              gap: 8,
            }}
          >
            {filters.map((f) => {
              const noValue = f.operator === 'IS NULL' || f.operator === 'IS NOT NULL';
              return (
                <Space key={f.id} wrap size={8}>
                  <Select
                    size="small"
                    style={{ width: 160 }}
                    value={f.column}
                    onChange={(v) => updateFilter(f.id, { column: v })}
                    options={activeTableSchema.columns.map((c) => ({
                      value: c.name,
                      label: c.name,
                    }))}
                  />
                  <Select
                    size="small"
                    style={{ width: 120 }}
                    value={f.operator}
                    onChange={(v) => updateFilter(f.id, { operator: v })}
                    options={OPERATORS.map((op) => ({ value: op, label: op }))}
                  />
                  {!noValue && (
                    <Input
                      size="small"
                      style={{ width: 240 }}
                      placeholder={f.operator === 'IN' ? '逗号分隔多个值，如 1,2,3' : '输入筛选值'}
                      value={f.value}
                      onChange={(e) => updateFilter(f.id, { value: e.target.value })}
                      onPressEnter={() => {
                        setPage(1);
                        void fetchRows({ nextPage: 1 });
                      }}
                    />
                  )}
                  <Button
                    type="text"
                    size="small"
                    danger
                    icon={<DeleteOutlined />}
                    onClick={() => removeFilter(f.id)}
                  />
                </Space>
              );
            })}
            <div>
              <Button
                type="primary"
                size="small"
                icon={<SearchOutlined />}
                onClick={() => {
                  setPage(1);
                  void fetchRows({ nextPage: 1 });
                }}
              >
                应用筛选查询
              </Button>
            </div>
          </div>
        )}
      </div>

      {/* Data Grid */}
      <div className="card-panel" style={{ padding: '10px 12px' }}>
        <Table<Record<string, unknown>>
          size="small"
          loading={loading}
          rowKey={rowKeyFn}
          dataSource={rows}
          scroll={{ x: 'max-content' }}
          rowSelection={{
            selectedRowKeys,
            onChange: setSelectedRowKeys,
          }}
          locale={{
            emptyText: (
              <Empty
                image={Empty.PRESENTED_IMAGE_SIMPLE}
                description={filters.length > 0 ? '没有符合筛选条件的记录' : '当前数据表暂无记录'}
              >
                {filters.length === 0 && (
                  <Space>
                    <Button type="primary" size="small" icon={<PlusOutlined />} onClick={() => openInsertDrawer()}>
                      表单新增一条
                    </Button>
                    <Button size="small" icon={<ExperimentOutlined />} onClick={() => setActiveTab('mock')}>
                      一键批量造测试数据
                    </Button>
                  </Space>
                )}
              </Empty>
            ),
          }}
          pagination={{
            current: page,
            pageSize,
            total,
            showSizeChanger: true,
            pageSizeOptions: ['10', '20', '50', '100'],
            showTotal: (t) => `共 ${t} 条记录`,
          }}
          onChange={(pagination, _filters, sorter) => {
            const applyChange = () => {
              setPage(pagination.current ?? 1);
              setPageSize(pagination.pageSize ?? 20);
              if (!Array.isArray(sorter) && sorter.field) {
                setOrderBy(sorter.order ? String(sorter.field) : undefined);
                setOrderDir(sorter.order === 'descend' ? 'DESC' : 'ASC');
              }
            };
            runWithUnsavedGuard(applyChange);
          }}
          columns={[
            ...columns.map((colName) => {
              const meta = colMetaMap.get(colName);
              return {
                title: (
                  <Tooltip title={meta ? `${meta.type}${meta.length ? `(${meta.length})` : ''} ${meta.comment || ''}` : colName}>
                    <Space size={4}>
                      <span>{colName}</span>
                      {meta?.primaryKey && <Tag color="gold" style={{ margin: 0, fontSize: 10 }}>PK</Tag>}
                    </Space>
                  </Tooltip>
                ),
                dataIndex: colName,
                key: colName,
                sorter: true,
                ellipsis: true,
                width: 160,
                render: (val: unknown, record: Record<string, unknown>, rowIdx: number) => {
                  const rk = String(rowKeyFn(record, rowIdx));
                  const hasEdit =
                    inlineEdits[rk] !== undefined &&
                    Object.prototype.hasOwnProperty.call(inlineEdits[rk], colName);
                  const displayVal = hasEdit ? inlineEdits[rk][colName] : val;
                  const isEditingThis =
                    editingCell?.rowKey === rk && editingCell?.colName === colName;

                  if (isEditingThis) {
                    const enumOpts = parseEnumValues(meta);
                    if (enumOpts.length > 0 || isBoolColumn(meta)) {
                      const baseOptions =
                        enumOpts.length > 0
                          ? enumOpts.map((o) => ({ value: o, label: o }))
                          : [
                              { value: 'true', label: 'true (真)' },
                              { value: 'false', label: 'false (假)' },
                            ];
                      const selectOptions = meta?.nullable
                        ? [...baseOptions, { value: NULL_SENTINEL, label: 'NULL (空值)' }]
                        : baseOptions;
                      const currentSelectVal =
                        displayVal === null || displayVal === undefined
                          ? meta?.nullable
                            ? NULL_SENTINEL
                            : undefined
                          : String(displayVal);
                      return (
                        <Select
                          autoFocus
                          defaultOpen
                          size="small"
                          style={{ width: '100%' }}
                          value={currentSelectVal}
                          options={selectOptions}
                          onChange={(picked) => {
                            const nextVal = picked === NULL_SENTINEL ? null : picked;
                            stageCellValue(rk, colName, val, nextVal);
                            setEditingCell(null);
                          }}
                          onBlur={() => setEditingCell(null)}
                          onKeyDown={(e) => {
                            if (e.key === 'Escape') {
                              e.stopPropagation();
                              setEditingCell(null);
                            }
                          }}
                        />
                      );
                    }

                    return (
                      <Input
                        autoFocus
                        size="small"
                        value={editingDraftValue}
                        onChange={(e) => setEditingDraftValue(e.target.value)}
                        onBlur={() => commitInlineDraft(rk, colName, val)}
                        onPressEnter={() => commitInlineDraft(rk, colName, val)}
                        onKeyDown={(e) => {
                          if (e.key === 'Escape') {
                            e.stopPropagation();
                            setEditingCell(null);
                          } else if (e.key === 'Tab') {
                            commitInlineDraft(rk, colName, val);
                          }
                        }}
                      />
                    );
                  }

                  const text =
                    displayVal === null || displayVal === undefined
                      ? null
                      : typeof displayVal === 'object'
                        ? JSON.stringify(displayVal)
                        : String(displayVal);

                  const cellMenuItems: MenuProps['items'] = [
                    {
                      key: 'edit',
                      label: '原地编辑单元格',
                      icon: <EditOutlined />,
                      onClick: ({ domEvent }) => {
                        domEvent.stopPropagation();
                        startInlineEdit(rk, colName, displayVal);
                      },
                    },
                    {
                      key: 'set_null',
                      label: meta?.nullable ? '设为 NULL' : '设为 NULL（该列不可为空）',
                      icon: <StopOutlined />,
                      disabled: !meta?.nullable,
                      onClick: ({ domEvent }) => {
                        domEvent.stopPropagation();
                        stageCellValue(rk, colName, val, null);
                      },
                    },
                    ...(hasEdit
                      ? [
                          {
                            key: 'revert',
                            label: '撤销此单元格修改',
                            icon: <RollbackOutlined />,
                            onClick: ({ domEvent }: { domEvent: React.MouseEvent | React.KeyboardEvent }) => {
                              domEvent.stopPropagation();
                              clearStagedCell(rk, colName);
                            },
                          },
                        ]
                      : []),
                    { type: 'divider' as const },
                    {
                      key: 'copy_cell',
                      label: '复制单元格内容',
                      icon: <CopyOutlined />,
                      onClick: ({ domEvent }) => {
                        domEvent.stopPropagation();
                        void navigator.clipboard.writeText(text ?? 'NULL');
                        message.success('已复制单元格内容');
                      },
                    },
                    {
                      key: 'copy_row',
                      label: '复制整行为 JSON',
                      icon: <CodeOutlined />,
                      onClick: ({ domEvent }) => {
                        domEvent.stopPropagation();
                        const merged = { ...record, ...(inlineEdits[rk] ?? {}) };
                        void navigator.clipboard.writeText(JSON.stringify(merged, null, 2));
                        message.success('已复制整行 JSON 数据');
                      },
                    },
                    { type: 'divider' as const },
                    {
                      key: 'edit_row',
                      label: '在抽屉表单中编辑此行',
                      icon: <FormOutlined />,
                      onClick: ({ domEvent }) => {
                        domEvent.stopPropagation();
                        openEditDrawer(record);
                      },
                    },
                  ];

                  return (
                    <Dropdown trigger={['contextMenu']} menu={{ items: cellMenuItems }}>
                      <div
                        className={`cell-editable ${hasEdit ? 'cell-edited' : ''}`}
                        onDoubleClick={() => startInlineEdit(rk, colName, displayVal)}
                        title="双击原地编辑 · 右键更多操作"
                      >
                        {text === null ? (
                          <span className="null-pill">NULL</span>
                        ) : (
                          <Tooltip title={text.length > 24 ? text : undefined}>
                            <span>{text}</span>
                          </Tooltip>
                        )}
                      </div>
                    </Dropdown>
                  );
                },
              };
            }),
            {
              title: '快捷操作',
              key: '__actions',
              fixed: 'right',
              width: 120,
              render: (_, row) => (
                <Space size={2}>
                  <Tooltip title="表单编辑">
                    <Button
                      type="text"
                      size="small"
                      icon={<EditOutlined />}
                      onClick={() => openEditDrawer(row)}
                    />
                  </Tooltip>
                  <Tooltip title="复制为新行">
                    <Button
                      type="text"
                      size="small"
                      icon={<CopyOutlined />}
                      onClick={() => openInsertDrawer(row)}
                    />
                  </Tooltip>
                  <Tooltip title="删除此行">
                    <Button
                      type="text"
                      size="small"
                      danger
                      icon={<DeleteOutlined />}
                      onClick={() => handlePrepareDelete([row])}
                    />
                  </Tooltip>
                </Space>
              ),
            },
          ]}
        />

        {lastQuerySql && (
          <div style={{ marginTop: 8, fontSize: 11, color: 'var(--text-muted)', fontFamily: 'monospace' }}>
            当前查询：{lastQuerySql}
          </div>
        )}
      </div>

      {/* Form-based Insert / Edit Drawer */}
      <Drawer
        open={drawerOpen}
        title={
          drawerMode === 'insert'
            ? `表单新增记录 — ${activeTable}`
            : `表单编辑记录 — ${activeTable}`
        }
        width={540}
        onClose={() => setDrawerOpen(false)}
        extra={
          <Space>
            <Button onClick={() => setDrawerOpen(false)}>取消</Button>
            <Button type="primary" onClick={handlePrepareRowSubmit}>
              预览 SQL 并提交
            </Button>
          </Space>
        }
      >
        <Form form={rowForm} layout="vertical" size="middle">
          {activeTableSchema.columns.map((col) => (
            <Form.Item
              key={col.name}
              label={
                <div
                  style={{
                    width: '100%',
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: 8,
                  }}
                >
                  <Space size={6}>
                    <Typography.Text strong>{col.name}</Typography.Text>
                    <Tag style={{ margin: 0, fontSize: 11, fontFamily: 'monospace' }}>
                      {col.type}
                      {col.length ? `(${col.length})` : ''}
                    </Tag>
                    {col.primaryKey && (
                      <Tag color="gold" style={{ margin: 0, fontSize: 11 }}>
                        PK
                      </Tag>
                    )}
                    {col.autoIncrement && (
                      <Tag color="blue" style={{ margin: 0, fontSize: 11 }}>
                        自增
                      </Tag>
                    )}
                  </Space>
                  {col.nullable && (
                    <Checkbox
                      checked={Boolean(nullFlags[col.name])}
                      onChange={(e) =>
                        setNullFlags((prev) => ({ ...prev, [col.name]: e.target.checked }))
                      }
                    >
                      设为 NULL
                    </Checkbox>
                  )}
                </div>
              }
              name={col.name}
              extra={col.comment || undefined}
            >
              {renderFieldInput(col)}
            </Form.Item>
          ))}
        </Form>
      </Drawer>

      <SqlPreviewModal
        open={Boolean(pendingAction)}
        title={pendingAction?.title ?? ''}
        sql={pendingAction?.sql ?? ''}
        rollbackHint={pendingAction?.rollbackHint}
        env={activeConn?.env}
        danger={pendingAction?.danger}
        loading={executing}
        onCancel={() => setPendingAction(null)}
        onConfirm={handleExecutePending}
      />

      <DataImportModal
        open={importOpen}
        connectionId={activeConnectionId}
        schema={activeTableSchema}
        onCancel={() => setImportOpen(false)}
        onImported={() => {
          setImportOpen(false);
          void fetchRows();
          void refreshTables();
          void refreshHistory();
        }}
      />

      <EntityCodeDrawer
        open={codeDrawerOpen}
        schema={activeTableSchema}
        onClose={() => setCodeDrawerOpen(false)}
      />

      {/* Batch Update Column Modal */}
      <Modal
        open={batchColModalOpen}
        title={`批量修改选中 ${selectedRows.length} 行的指定列值`}
        onCancel={() => setBatchColModalOpen(false)}
        onOk={handlePrepareBatchColUpdate}
        okText="预览 UPDATE SQL"
      >
        <Space direction="vertical" style={{ width: '100%' }} size={12}>
          <div>
            <Typography.Text strong style={{ display: 'block', marginBottom: 6 }}>
              选择要批量修改的字段：
            </Typography.Text>
            <Select
              style={{ width: '100%' }}
              showSearch
              value={batchColName}
              onChange={(v) => {
                setBatchColName(v);
                setBatchColSetNull(false);
              }}
              options={activeTableSchema.columns.map((c) => ({
                value: c.name,
                label: `${c.name} (${c.type}${c.comment ? ` · ${c.comment}` : ''})`,
              }))}
            />
          </div>

          <div>
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                marginBottom: 6,
              }}
            >
              <Typography.Text strong>目标新值：</Typography.Text>
              {activeTableSchema.columns.find((c) => c.name === batchColName)?.nullable && (
                <Checkbox
                  checked={batchColSetNull}
                  onChange={(e) => setBatchColSetNull(e.target.checked)}
                >
                  统一设为 NULL
                </Checkbox>
              )}
            </div>
            {(() => {
              const batchMeta = activeTableSchema.columns.find((c) => c.name === batchColName);
              const enumOpts = parseEnumValues(batchMeta);
              if (enumOpts.length > 0 || isBoolColumn(batchMeta)) {
                const opts =
                  enumOpts.length > 0
                    ? enumOpts.map((o) => ({ value: o, label: o }))
                    : [
                        { value: 'true', label: 'true (真)' },
                        { value: 'false', label: 'false (假)' },
                      ];
                return (
                  <Select
                    style={{ width: '100%' }}
                    disabled={batchColSetNull}
                    placeholder="请选择要批量写入的值"
                    value={batchColValue || undefined}
                    onChange={(v) => setBatchColValue(v)}
                    options={opts}
                  />
                );
              }
              return (
                <Input
                  disabled={batchColSetNull}
                  placeholder="输入要批量写入的新值，例如 1 / completed"
                  value={batchColValue}
                  onChange={(e) => setBatchColValue(e.target.value)}
                  onPressEnter={handlePrepareBatchColUpdate}
                />
              );
            })()}
          </div>
        </Space>
      </Modal>
    </Space>
  );
};
