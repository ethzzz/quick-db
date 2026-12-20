import React, { useEffect, useState } from 'react';
import {
  Alert,
  Button,
  Checkbox,
  Divider,
  InputNumber,
  Modal,
  Radio,
  Space,
  Tabs,
  Tag,
  Typography,
  message,
} from 'antd';
import {
  CopyOutlined,
  DownloadOutlined,
  FileMarkdownOutlined,
  FileTextOutlined,
  Html5Outlined,
} from '@ant-design/icons';
import type { SqlDialect, TableSummary } from '@shared/types';
import { buildHtmlDictionary, buildMarkdownDictionary } from '@shared/docExporter';
import { getApi, unwrap } from '@renderer/api/client';
import { useAppStore } from '@renderer/store/useAppStore';

interface DataDictionaryModalProps {
  open: boolean;
  connectionId: string;
  database: string;
  dialect: SqlDialect;
  tables: TableSummary[];
  initialTables?: string[];
  initialTab?: 'dictionary' | 'sql_backup';
  onClose: () => void;
}

export const DataDictionaryModal: React.FC<DataDictionaryModalProps> = ({
  open,
  connectionId,
  database,
  dialect,
  tables,
  initialTables,
  initialTab = 'dictionary',
  onClose,
}) => {
  const { refreshHistory } = useAppStore();
  const [tab, setTab] = useState<'dictionary' | 'sql_backup'>(initialTab);
  const [selectedTables, setSelectedTables] = useState<string[]>([]);

  // Dictionary options
  const [docFormat, setDocFormat] = useState<'markdown' | 'html'>('html');
  const [exportingDoc, setExportingDoc] = useState(false);
  const [markdownPreview, setMarkdownPreview] = useState('');

  // SQL dump options
  const [includeDrop, setIncludeDrop] = useState(true);
  const [includeDdl, setIncludeDdl] = useState(true);
  const [includeData, setIncludeData] = useState(true);
  const [maxRowsPerTable, setMaxRowsPerTable] = useState(2000);
  const [exportingSql, setExportingSql] = useState(false);

  useEffect(() => {
    if (!open) return;
    setTab(initialTab);
    setMarkdownPreview('');
    if (initialTables && initialTables.length > 0) {
      setSelectedTables(initialTables);
    } else {
      setSelectedTables(tables.map((t) => t.name));
    }
  }, [open, initialTables, initialTab, tables]);

  const allTableNames = tables.map((t) => t.name);
  const allChecked =
    allTableNames.length > 0 && selectedTables.length === allTableNames.length;
  const indeterminate =
    selectedTables.length > 0 && selectedTables.length < allTableNames.length;

  const handleToggleAll = (checked: boolean) => {
    setSelectedTables(checked ? allTableNames : []);
  };

  const handleExportDictionary = async (copyOnly = false) => {
    if (selectedTables.length === 0) {
      message.warning('请至少选择 1 张数据表');
      return;
    }
    setExportingDoc(true);
    try {
      const schemas = await unwrap(
        getApi().mysql.getDatabaseSchemas(connectionId, database, selectedTables)
      );
      const md = buildMarkdownDictionary(database, schemas, dialect);
      setMarkdownPreview(md);

      if (copyOnly) {
        await navigator.clipboard.writeText(md);
        message.success(`已复制 ${schemas.length} 张表的 Markdown 数据字典到剪贴板`);
        return;
      }

      const isHtml = docFormat === 'html';
      const content = isHtml ? buildHtmlDictionary(database, schemas, dialect) : md;
      const dateStr = new Date().toISOString().slice(0, 10);
      const res = await unwrap(
        getApi().system.saveTextFile({
          title: isHtml ? '导出交互式 HTML 数据字典' : '导出 Markdown 数据字典',
          defaultName: `${database}-dictionary-${dateStr}.${isHtml ? 'html' : 'md'}`,
          content,
          filterName: isHtml ? 'HTML 网页文档' : 'Markdown 文档',
          extensions: [isHtml ? 'html' : 'md'],
        })
      );
      if (!res.canceled) {
        message.success(`已导出 ${schemas.length} 张表的数据字典到 ${res.filePath}`);
      }
    } catch (err) {
      message.error(err instanceof Error ? err.message : '导出数据字典失败');
    } finally {
      setExportingDoc(false);
    }
  };

  const handleExportSqlDump = async () => {
    if (selectedTables.length === 0) {
      message.warning('请至少选择 1 张数据表');
      return;
    }
    if (!includeDdl && !includeData) {
      message.warning('请至少勾选「表结构 DDL」或「表数据 INSERT」之一');
      return;
    }
    setExportingSql(true);
    try {
      const res = await unwrap(
        getApi().mysql.exportSqlDump({
          connectionId,
          database,
          tables: selectedTables,
          includeDrop,
          includeDdl,
          includeData,
          maxRowsPerTable,
        })
      );
      if (!res.canceled) {
        message.success(
          `SQL 备份导出成功：${res.tableCount} 张表${includeData ? `，共 ${res.rowCount} 行数据` : ''} (${res.durationMs}ms)`
        );
        await refreshHistory();
      }
    } catch (err) {
      message.error(err instanceof Error ? err.message : '导出 SQL 备份失败');
    } finally {
      setExportingSql(false);
    }
  };

  return (
    <Modal
      open={open}
      onCancel={onClose}
      footer={null}
      width={720}
      title={
        <Space>
          <FileTextOutlined />
          <span>数据字典与 SQL 备份导出 — {database}</span>
          <Tag
            color={
              dialect === 'postgres' ? 'purple' : dialect === 'sqlite' ? 'cyan' : 'geekblue'
            }
          >
            {dialect === 'postgres' ? 'PostgreSQL' : dialect === 'sqlite' ? 'SQLite' : 'MySQL'}
          </Tag>
        </Space>
      }
    >
      <Space direction="vertical" style={{ width: '100%' }} size={12}>
        {/* Table Selection Box */}
        <div className="subtle-surface" style={{ padding: '10px 12px' }}>
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              marginBottom: 8,
            }}
          >
            <Checkbox
              indeterminate={indeterminate}
              checked={allChecked}
              onChange={(e) => handleToggleAll(e.target.checked)}
            >
              <Typography.Text strong>
                选择导出范围（已选 {selectedTables.length} / {allTableNames.length} 张表）
              </Typography.Text>
            </Checkbox>
          </div>
          <div style={{ maxHeight: 130, overflowY: 'auto' }}>
            <Checkbox.Group
              style={{ width: '100%' }}
              value={selectedTables}
              onChange={(vals) => setSelectedTables(vals as string[])}
            >
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px 14px' }}>
                {tables.map((t) => (
                  <Checkbox key={t.name} value={t.name}>
                    <span style={{ fontFamily: 'monospace', fontSize: 12.5 }}>{t.name}</span>
                  </Checkbox>
                ))}
              </div>
            </Checkbox.Group>
          </div>
        </div>

        <Tabs
          activeKey={tab}
          onChange={(k) => setTab(k as 'dictionary' | 'sql_backup')}
          items={[
            {
              key: 'dictionary',
              label: (
                <Space size={6}>
                  <FileMarkdownOutlined />
                  <span>数据字典文档 (Markdown / HTML)</span>
                </Space>
              ),
              children: (
                <Space direction="vertical" style={{ width: '100%' }} size={12}>
                  <div>
                    <Typography.Text strong style={{ display: 'block', marginBottom: 8 }}>
                      选择文档格式：
                    </Typography.Text>
                    <Radio.Group
                      optionType="button"
                      buttonStyle="solid"
                      value={docFormat}
                      onChange={(e) => setDocFormat(e.target.value)}
                    >
                      <Radio.Button value="html">
                        <Space size={4}>
                          <Html5Outlined />
                          <span>独立交互网页 (.html，带侧边目录与实时搜索)</span>
                        </Space>
                      </Radio.Button>
                      <Radio.Button value="markdown">
                        <Space size={4}>
                          <FileMarkdownOutlined />
                          <span>Markdown 文档 (.md，适合 Git / Wiki)</span>
                        </Space>
                      </Radio.Button>
                    </Radio.Group>
                  </div>

                  <Space>
                    <Button
                      type="primary"
                      icon={<DownloadOutlined />}
                      loading={exportingDoc}
                      onClick={() => void handleExportDictionary(false)}
                    >
                      导出 {docFormat === 'html' ? 'HTML' : 'Markdown'} 数据字典
                    </Button>
                    <Button
                      icon={<CopyOutlined />}
                      loading={exportingDoc}
                      onClick={() => void handleExportDictionary(true)}
                    >
                      一键复制 Markdown
                    </Button>
                  </Space>

                  {markdownPreview && (
                    <div>
                      <Typography.Text
                        type="secondary"
                        style={{ display: 'block', marginBottom: 4, fontSize: 12 }}
                      >
                        Markdown 预览（前 25 行）：
                      </Typography.Text>
                      <pre className="sql-code-box sql-code-box-compact">
                        {markdownPreview.split('\n').slice(0, 25).join('\n')}
                      </pre>
                    </div>
                  )}
                </Space>
              ),
            },
            {
              key: 'sql_backup',
              label: (
                <Space size={6}>
                  <DownloadOutlined />
                  <span>整表 / 整库 SQL 备份脚本 (.sql)</span>
                </Space>
              ),
              children: (
                <Space direction="vertical" style={{ width: '100%' }} size={12}>
                  <Space direction="vertical" size={8}>
                    <Checkbox checked={includeDdl} onChange={(e) => setIncludeDdl(e.target.checked)}>
                      包含建表结构 DDL（CREATE TABLE + 索引 + 注释）
                    </Checkbox>
                    <Checkbox
                      checked={includeDrop}
                      onChange={(e) => setIncludeDrop(e.target.checked)}
                    >
                      每张表前添加 <code>DROP TABLE IF EXISTS</code> 语句
                    </Checkbox>
                    <Checkbox
                      checked={includeData}
                      onChange={(e) => setIncludeData(e.target.checked)}
                    >
                      包含表数据（分批 <code>INSERT INTO</code> 语句）
                    </Checkbox>
                  </Space>

                  {includeData && (
                    <Space>
                      <Typography.Text type="secondary">单表最多导出行数上限：</Typography.Text>
                      <InputNumber
                        size="small"
                        min={10}
                        max={20000}
                        step={500}
                        style={{ width: 110 }}
                        value={maxRowsPerTable}
                        onChange={(v) => setMaxRowsPerTable(v ?? 2000)}
                        addonAfter="行"
                      />
                    </Space>
                  )}

                  <Divider style={{ margin: '4px 0' }} />

                  <Alert
                    type="info"
                    showIcon
                    message="生成的 .sql 备份文件采用标准方言语法，可直接通过 QuickDB 控制台或官方命令行导入恢复。"
                  />

                  <Button
                    type="primary"
                    icon={<DownloadOutlined />}
                    loading={exportingSql}
                    onClick={() => void handleExportSqlDump()}
                  >
                    生成并保存 .sql 备份文件 ({selectedTables.length} 张表)
                  </Button>
                </Space>
              ),
            },
          ]}
        />
      </Space>
    </Modal>
  );
};
