import React, { useMemo, useState } from 'react';
import {
  Button,
  Drawer,
  Empty,
  Form,
  Input,
  Modal,
  Popconfirm,
  Space,
  Tag,
  Typography,
  message,
} from 'antd';
import {
  BookOutlined,
  CopyOutlined,
  DeleteOutlined,
  PlayCircleOutlined,
  PlusOutlined,
  SearchOutlined,
} from '@ant-design/icons';
import type { SnippetItem } from '@shared/types';
import { useAppStore } from '@renderer/store/useAppStore';

interface SnippetsDrawerProps {
  open: boolean;
  engine: 'mysql' | 'postgres' | 'sqlite' | 'redis';
  initialContent?: string;
  onClose: () => void;
  onApply: (content: string) => void;
}

export const SnippetsDrawer: React.FC<SnippetsDrawerProps> = ({
  open,
  engine,
  initialContent,
  onClose,
  onApply,
}) => {
  const { snippets, saveSnippet, deleteSnippet } = useAppStore();
  const [search, setSearch] = useState('');
  const [createOpen, setCreateOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form] = Form.useForm();

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return snippets.filter((s) => {
      if (s.engine !== engine) return false;
      if (!q) return true;
      return (
        s.title.toLowerCase().includes(q) ||
        s.content.toLowerCase().includes(q) ||
        (s.description ?? '').toLowerCase().includes(q)
      );
    });
  }, [snippets, engine, search]);

  const openSaveDialog = (prefill?: string) => {
    form.resetFields();
    form.setFieldsValue({
      title: '',
      description: '',
      content: prefill ?? initialContent ?? '',
    });
    setCreateOpen(true);
  };

  const handleSave = async () => {
    try {
      const vals = await form.validateFields();
      setSaving(true);
      await saveSnippet({
        title: vals.title,
        description: vals.description,
        content: vals.content,
        engine,
      });
      message.success('已保存到常用命令收藏夹');
      setCreateOpen(false);
    } catch (err) {
      if (err instanceof Error) message.error(err.message);
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (item: SnippetItem) => {
    await deleteSnippet(item.id);
    message.success('已删除收藏');
  };

  return (
    <>
      <Drawer
        open={open}
        onClose={onClose}
        width={520}
        title={
          <Space>
            <BookOutlined />
            <span>
              {engine === 'redis'
                ? 'Redis 常用命令收藏夹'
                : engine === 'postgres'
                  ? 'PostgreSQL 常用 SQL 收藏夹'
                  : 'MySQL 常用 SQL 收藏夹'}
            </span>
          </Space>
        }
        extra={
          <Button type="primary" size="small" icon={<PlusOutlined />} onClick={() => openSaveDialog()}>
            收藏当前语句
          </Button>
        }
      >
        <Space direction="vertical" style={{ width: '100%' }} size={12}>
          <Input
            allowClear
            prefix={<SearchOutlined style={{ color: 'var(--text-muted)' }} />}
            placeholder="搜索收藏标题、说明或语句内容..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />

          {filtered.length === 0 ? (
            <Empty
              image={Empty.PRESENTED_IMAGE_SIMPLE}
              description="暂无匹配的收藏语句，点击右上角保存常用 SQL / 命令"
            />
          ) : (
            filtered.map((item) => (
              <div key={item.id} className="card-panel" style={{ padding: 12 }}>
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: 8,
                    marginBottom: 6,
                  }}
                >
                  <Space size={6}>
                    <Tag color={engine === 'mysql' ? 'blue' : 'volcano'} style={{ margin: 0 }}>
                      {engine.toUpperCase()}
                    </Tag>
                    <Typography.Text strong>{item.title}</Typography.Text>
                  </Space>
                  <Space size={2}>
                    <Button
                      type="primary"
                      size="small"
                      ghost
                      icon={<PlayCircleOutlined />}
                      onClick={() => {
                        onApply(item.content);
                        onClose();
                        message.success(`已填入「${item.title}」`);
                      }}
                    >
                      填入
                    </Button>
                    <Button
                      type="text"
                      size="small"
                      icon={<CopyOutlined />}
                      onClick={async () => {
                        await navigator.clipboard.writeText(item.content);
                        message.success('已复制');
                      }}
                    />
                    <Popconfirm title="删除这条收藏？" onConfirm={() => void handleDelete(item)}>
                      <Button type="text" size="small" danger icon={<DeleteOutlined />} />
                    </Popconfirm>
                  </Space>
                </div>
                {item.description && (
                  <Typography.Text
                    type="secondary"
                    style={{ display: 'block', fontSize: 12, marginBottom: 6 }}
                  >
                    {item.description}
                  </Typography.Text>
                )}
                <pre className="sql-code-box sql-code-box-compact">{item.content}</pre>
              </div>
            ))
          )}
        </Space>
      </Drawer>

      <Modal
        open={createOpen}
        title="保存到常用命令收藏夹"
        confirmLoading={saving}
        onCancel={() => setCreateOpen(false)}
        onOk={() => void handleSave()}
        okText="保存收藏"
      >
        <Form form={form} layout="vertical">
          <Form.Item
            label="收藏名称"
            name="title"
            rules={[{ required: true, message: '请输入易识别的标题' }]}
          >
            <Input placeholder="例如：查近7天新增订单统计" />
          </Form.Item>
          <Form.Item label="说明（可选）" name="description">
            <Input placeholder="补充用途说明" />
          </Form.Item>
          <Form.Item
            label="语句内容"
            name="content"
            rules={[{ required: true, message: '请输入语句内容' }]}
          >
            <Input.TextArea
              rows={5}
              style={{ fontFamily: "'Cascadia Code', Consolas, monospace" }}
            />
          </Form.Item>
        </Form>
      </Modal>
    </>
  );
};
