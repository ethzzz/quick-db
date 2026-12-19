import React, { useMemo, useState } from 'react';
import { Button, Drawer, Space, Switch, Tabs, Typography, message } from 'antd';
import { CodeOutlined, CopyOutlined, DownloadOutlined } from '@ant-design/icons';
import type { TableSchema } from '@shared/types';
import {
  generateEntityCode,
  toPascalCase,
  type EntityCodeLang,
} from '@shared/schemaCodegen';

interface EntityCodeDrawerProps {
  open: boolean;
  schema: TableSchema | null;
  onClose: () => void;
}

const LANG_EXT: Record<EntityCodeLang, string> = {
  typescript: 'ts',
  go: 'go',
  java: 'java',
  python: 'py',
};

export const EntityCodeDrawer: React.FC<EntityCodeDrawerProps> = ({ open, schema, onClose }) => {
  const [lang, setLang] = useState<EntityCodeLang>('typescript');
  const [camelCaseFields, setCamelCaseFields] = useState(true);
  const [includeOrmTags, setIncludeOrmTags] = useState(true);

  const code = useMemo(() => {
    if (!schema) return '';
    return generateEntityCode(schema, lang, { camelCaseFields, includeOrmTags });
  }, [schema, lang, camelCaseFields, includeOrmTags]);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      message.success('已复制实体代码到剪贴板');
    } catch {
      message.warning('复制失败');
    }
  };

  const handleDownload = () => {
    if (!schema) return;
    const fileName = `${toPascalCase(schema.name || 'Entity')}.${LANG_EXT[lang]}`;
    const blob = new Blob([code], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    a.click();
    URL.revokeObjectURL(url);
    message.success(`已导出 ${fileName}`);
  };

  return (
    <Drawer
      open={open}
      onClose={onClose}
      width={640}
      title={
        <Space>
          <CodeOutlined />
          <span>一键生成后端实体代码 — {schema?.name || '未命名表'}</span>
        </Space>
      }
      extra={
        <Space>
          <Button icon={<DownloadOutlined />} onClick={handleDownload}>
            下载文件
          </Button>
          <Button type="primary" icon={<CopyOutlined />} onClick={() => void handleCopy()}>
            复制代码
          </Button>
        </Space>
      }
    >
      <Space direction="vertical" style={{ width: '100%' }} size={12}>
        <Tabs
          activeKey={lang}
          onChange={(k) => setLang(k as EntityCodeLang)}
          style={{ marginBottom: 0 }}
          items={[
            { key: 'typescript', label: 'TypeScript Interface' },
            { key: 'go', label: 'Go Struct (GORM)' },
            { key: 'java', label: 'Java Entity (Lombok)' },
            { key: 'python', label: 'Python Pydantic' },
          ]}
        />

        <Space wrap size={16}>
          <Space size={6}>
            <Switch size="small" checked={camelCaseFields} onChange={setCamelCaseFields} />
            <Typography.Text type="secondary" style={{ fontSize: 12 }}>
              字段转小驼峰 (camelCase)
            </Typography.Text>
          </Space>
          {lang === 'go' && (
            <Space size={6}>
              <Switch size="small" checked={includeOrmTags} onChange={setIncludeOrmTags} />
              <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                包含 db / gorm 标签
              </Typography.Text>
            </Space>
          )}
        </Space>

        <pre className="sql-code-box" style={{ maxHeight: 540 }}>
          {code}
        </pre>
      </Space>
    </Drawer>
  );
};
