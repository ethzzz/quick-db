import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  Button,
  Input,
  Modal,
  Radio,
  Select,
  Space,
  Table,
  Tag,
  Typography,
  message,
} from 'antd';
import { CheckOutlined, FileTextOutlined, UploadOutlined } from '@ant-design/icons';
import type { TableSchema } from '@shared/types';
import { parseImportData, toSnakeCase } from '@shared/schemaCodegen';
import { getApi, unwrap } from '@renderer/api/client';

interface DataImportModalProps {
  open: boolean;
  connectionId: string;
  schema: TableSchema;
  onCancel: () => void;
  onImported: (count: number) => void;
}

export const DataImportModal: React.FC<DataImportModalProps> = ({
  open,
  connectionId,
  schema,
  onCancel,
  onImported,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [format, setFormat] = useState<'json' | 'csv'>('json');
  const [rawText, setRawText] = useState('');
  const [headers, setHeaders] = useState<string[]>([]);
  const [parsedRows, setParsedRows] = useState<Record<string, unknown>[]>([]);
  const [mapping, setMapping] = useState<Record<string, string>>({});
  const [parseError, setParseError] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);

  // Clear stale import buffer when reopening or switching target table
  useEffect(() => {
    if (open) {
      setRawText('');
      setHeaders([]);
      setParsedRows([]);
      setMapping({});
      setParseError(null);
    }
  }, [open, schema.database, schema.name]);

  const tableColNames = useMemo(() => schema.columns.map((c) => c.name), [schema]);

  const handleParse = (textToParse?: string, nextFormat?: 'json' | 'csv') => {
    const src = textToParse ?? rawText;
    const fmt = nextFormat ?? format;
    setParseError(null);
    try {
      const res = parseImportData(src, fmt);
      setHeaders(res.headers);
      setParsedRows(res.rows);

      // Auto-map source headers to MySQL table columns (exact or snake_case match)
      const colLowerMap = new Map(tableColNames.map((n) => [n.toLowerCase(), n]));
      const autoMap: Record<string, string> = {};
      for (const h of res.headers) {
        const direct = colLowerMap.get(h.toLowerCase());
        const snaked = colLowerMap.get(toSnakeCase(h));
        if (direct) autoMap[h] = direct;
        else if (snaked) autoMap[h] = snaked;
        else autoMap[h] = '__SKIP__';
      }
      setMapping(autoMap);
      message.success(`解析成功：共 ${res.rows.length} 行，${res.headers.length} 列`);
    } catch (err) {
      setHeaders([]);
      setParsedRows([]);
      setParseError(err instanceof Error ? err.message : '解析失败');
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const detectedFormat: 'json' | 'csv' = file.name.toLowerCase().endsWith('.csv') ? 'csv' : 'json';
    setFormat(detectedFormat);
    const reader = new FileReader();
    reader.onload = () => {
      const content = String(reader.result ?? '');
      setRawText(content);
      handleParse(content, detectedFormat);
    };
    reader.readAsText(file, 'utf8');
    e.target.value = '';
  };

  const mappedRows = useMemo(() => {
    if (parsedRows.length === 0) return [];
    const activeEntries = Object.entries(mapping).filter(([, target]) => target && target !== '__SKIP__');
    if (activeEntries.length === 0) return [];

    return parsedRows.map((srcRow) => {
      const out: Record<string, unknown> = {};
      for (const [srcCol, targetCol] of activeEntries) {
        out[targetCol] = srcRow[srcCol] === undefined ? null : srcRow[srcCol];
      }
      return out;
    });
  }, [parsedRows, mapping]);

  const handleSubmitImport = async () => {
    if (mappedRows.length === 0) {
      message.warning('请先解析数据并至少映射 1 个目标字段');
      return;
    }
    setImporting(true);
    try {
      const res = await unwrap(
        getApi().mysql.batchImportRows({
          connectionId,
          database: schema.database,
          table: schema.name,
          rows: mappedRows,
          chunkSize: 200,
        })
      );
      message.success(`成功导入 ${res.insertedRows} 条记录（分 ${res.chunkCount} 批事务提交，耗时 ${res.durationMs}ms）`);
      onImported(res.insertedRows);
    } catch (err) {
      message.error(err instanceof Error ? err.message : '批量导入失败，事务已回滚');
    } finally {
      setImporting(false);
    }
  };

  return (
    <Modal
      open={open}
      title={`批量导入 JSON / CSV 到 ${schema.database}.${schema.name}`}
      width={780}
      onCancel={onCancel}
      footer={
        <Space>
          <Button onClick={onCancel}>取消</Button>
          <Button
            type="primary"
            icon={<CheckOutlined />}
            loading={importing}
            disabled={mappedRows.length === 0}
            onClick={() => void handleSubmitImport()}
          >
            确认事务导入 ({mappedRows.length} 条)
          </Button>
        </Space>
      }
    >
      <Space direction="vertical" style={{ width: '100%' }} size={12}>
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: 8,
          }}
        >
          <Radio.Group
            optionType="button"
            buttonStyle="solid"
            size="small"
            value={format}
            onChange={(e) => setFormat(e.target.value)}
          >
            <Radio.Button value="json">JSON 数组 / 对象</Radio.Button>
            <Radio.Button value="csv">CSV（首行表头）</Radio.Button>
          </Radio.Group>

          <Space>
            <input
              ref={fileInputRef}
              type="file"
              accept=".json,.csv,.txt"
              style={{ display: 'none' }}
              onChange={handleFileChange}
            />
            <Button
              size="small"
              icon={<UploadOutlined />}
              onClick={() => fileInputRef.current?.click()}
            >
              选择本地 .json / .csv 文件
            </Button>
            <Button
              size="small"
              type="primary"
              ghost
              icon={<FileTextOutlined />}
              onClick={() => handleParse()}
            >
              解析并自动映射字段
            </Button>
          </Space>
        </div>

        <Input.TextArea
          rows={5}
          value={rawText}
          onChange={(e) => setRawText(e.target.value)}
          placeholder={
            format === 'json'
              ? '粘贴 JSON 数组，如 [{"username": "alice", "phone": "13800138000"}]'
              : '粘贴 CSV 文本（首行为列名），如:\nusername,phone\nalice,13800138000'
          }
          style={{ fontFamily: "'Cascadia Code', Consolas, monospace", fontSize: 12 }}
        />

        {parseError && <Alert type="error" showIcon message={parseError} />}

        {headers.length > 0 && (
          <>
            <Typography.Text strong>
              字段列映射（共解析 {parsedRows.length} 条，支持自动驼峰转下划线匹配）：
            </Typography.Text>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
              {headers.map((h) => (
                <Space
                  key={h}
                  size={6}
                  className="subtle-surface"
                  style={{ padding: '4px 8px' }}
                >
                  <Tag style={{ margin: 0, fontFamily: 'monospace' }}>{h}</Tag>
                  <span>→</span>
                  <Select
                    size="small"
                    style={{ width: 150 }}
                    value={mapping[h] ?? '__SKIP__'}
                    onChange={(val) => setMapping((prev) => ({ ...prev, [h]: val }))}
                    options={[
                      { value: '__SKIP__', label: '（跳过不导入）' },
                      ...tableColNames.map((n) => ({ value: n, label: n })),
                    ]}
                  />
                </Space>
              ))}
            </div>

            {mappedRows.length > 0 && (
              <div>
                <Typography.Text type="secondary" style={{ display: 'block', marginBottom: 6, fontSize: 12 }}>
                  映射结果预览（前 5 条）：
                </Typography.Text>
                <Table
                  size="small"
                  pagination={false}
                  scroll={{ x: 'max-content' }}
                  rowKey={(_, i) => String(i)}
                  dataSource={mappedRows.slice(0, 5)}
                  columns={Object.keys(mappedRows[0]).map((k) => ({
                    title: k,
                    dataIndex: k,
                    key: k,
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
              </div>
            )}
          </>
        )}
      </Space>
    </Modal>
  );
};
