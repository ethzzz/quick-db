import React, { useEffect, useState } from 'react';
import {
  Alert,
  Button,
  Col,
  Form,
  Input,
  InputNumber,
  Modal,
  Radio,
  Row,
  Select,
  Space,
  Switch,
  Tag,
  message,
} from 'antd';
import { ApiOutlined, CheckCircleOutlined, CloseCircleOutlined } from '@ant-design/icons';
import type {
  ConnectionInput,
  ConnectionProfile,
  ConnectionTestResult,
  DataSourceType,
  EnvironmentTag,
} from '@shared/types';
import { getApi, unwrap } from '@renderer/api/client';

interface ConnectionModalProps {
  open: boolean;
  editing?: ConnectionProfile | null;
  onCancel: () => void;
  onSaved: (saved: ConnectionProfile) => void;
}

const ENV_OPTIONS: { value: EnvironmentTag; label: string; color: string }[] = [
  { value: 'local', label: '本地 Local', color: 'blue' },
  { value: 'dev', label: '开发 Dev', color: 'cyan' },
  { value: 'test', label: '测试 Test', color: 'purple' },
  { value: 'staging', label: '预发 Staging', color: 'orange' },
  { value: 'prod', label: '生产 Prod', color: 'red' },
];

export const ConnectionModal: React.FC<ConnectionModalProps> = ({
  open,
  editing,
  onCancel,
  onSaved,
}) => {
  const [form] = Form.useForm<ConnectionInput>();
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<ConnectionTestResult | null>(null);
  const dsType = Form.useWatch('type', form) ?? 'mysql';

  useEffect(() => {
    if (!open) return;
    setTestResult(null);
    if (editing) {
      form.setFieldsValue({
        id: editing.id,
        name: editing.name,
        type: editing.type,
        env: editing.env,
        host: editing.host,
        port: editing.port,
        username: editing.username,
        password: editing.password,
        database: editing.database ?? '',
        charset: editing.charset ?? 'utf8mb4',
        ssl: editing.ssl ?? false,
        allowPublicKeyRetrieval: editing.allowPublicKeyRetrieval ?? false,
        redisDb: editing.redisDb ?? 0,
      });
    } else {
      form.resetFields();
      form.setFieldsValue({
        name: '',
        type: 'mysql',
        env: 'local',
        host: '127.0.0.1',
        port: 3306,
        username: 'root',
        password: '',
        database: '',
        charset: 'utf8mb4',
        ssl: false,
        allowPublicKeyRetrieval: false,
        redisDb: 0,
      });
    }
  }, [open, editing, form]);

  const handleTypeChange = (nextType: DataSourceType) => {
    setTestResult(null);
    const currentPort = form.getFieldValue('port');
    if (nextType === 'redis' && (!currentPort || currentPort === 3306)) {
      form.setFieldValue('port', 6379);
    } else if (nextType === 'mysql' && (!currentPort || currentPort === 6379)) {
      form.setFieldValue('port', 3306);
    }
  };

  const handleTest = async () => {
    try {
      const values = await form.validateFields();
      setTesting(true);
      setTestResult(null);
      const res = await unwrap(getApi().connections.test(values));
      setTestResult(res);
    } catch (err) {
      if (err instanceof Error) {
        message.error(err.message);
      }
    } finally {
      setTesting(false);
    }
  };

  const handleSubmit = async () => {
    try {
      const values = await form.validateFields();
      setSaving(true);
      const saved = await unwrap(
        getApi().connections.save({
          ...values,
          id: editing?.id,
        })
      );
      message.success(editing ? '连接配置已更新' : '已新增连接配置');
      onSaved(saved);
    } catch (err) {
      if (err instanceof Error) {
        message.error(err.message);
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open={open}
      title={editing ? `编辑连接：${editing.name}` : '新建数据源连接'}
      width={620}
      onCancel={onCancel}
      footer={
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <Button icon={<ApiOutlined />} loading={testing} onClick={handleTest}>
            测试连接
          </Button>
          <Space>
            <Button onClick={onCancel}>取消</Button>
            <Button type="primary" loading={saving} onClick={handleSubmit}>
              保存连接
            </Button>
          </Space>
        </div>
      }
    >
      <Form form={form} layout="vertical" size="middle">
        <Form.Item label="数据源类型" name="type" rules={[{ required: true }]}>
          <Radio.Group
            optionType="button"
            buttonStyle="solid"
            onChange={(e) => handleTypeChange(e.target.value)}
          >
            <Radio.Button value="mysql">MySQL</Radio.Button>
            <Radio.Button value="redis">Redis</Radio.Button>
          </Radio.Group>
        </Form.Item>

        <Row gutter={12}>
          <Col span={14}>
            <Form.Item
              label="连接名称"
              name="name"
              rules={[{ required: true, message: '请输入易识别的连接名称，如 本地开发库' }]}
            >
              <Input placeholder="例如：本地 MySQL / 测试环境业务库" />
            </Form.Item>
          </Col>
          <Col span={10}>
            <Form.Item label="环境标签" name="env" rules={[{ required: true }]}>
              <Select
                options={ENV_OPTIONS.map((opt) => ({
                  value: opt.value,
                  label: (
                    <Tag color={opt.color} style={{ margin: 0 }}>
                      {opt.label}
                    </Tag>
                  ),
                }))}
              />
            </Form.Item>
          </Col>
        </Row>

        <Row gutter={12}>
          <Col span={16}>
            <Form.Item
              label="主机地址 (Host)"
              name="host"
              rules={[{ required: true, message: '请输入主机地址' }]}
            >
              <Input placeholder="127.0.0.1 或数据库域名" />
            </Form.Item>
          </Col>
          <Col span={8}>
            <Form.Item
              label="端口 (Port)"
              name="port"
              rules={[{ required: true, message: '请输入端口' }]}
            >
              <InputNumber style={{ width: '100%' }} min={1} max={65535} />
            </Form.Item>
          </Col>
        </Row>

        <Row gutter={12}>
          <Col span={12}>
            <Form.Item
              label="用户名"
              name="username"
              rules={[{ required: dsType === 'mysql', message: '请输入用户名' }]}
            >
              <Input placeholder={dsType === 'mysql' ? 'root' : 'default (可选)'} />
            </Form.Item>
          </Col>
          <Col span={12}>
            <Form.Item label="密码（本地系统级加密存储）" name="password">
              <Input.Password placeholder="输入密码" />
            </Form.Item>
          </Col>
        </Row>

        {dsType === 'mysql' ? (
          <>
            <Row gutter={12}>
              <Col span={14}>
                <Form.Item label="默认数据库（可选）" name="database">
                  <Input placeholder="留空则连接后列出全部库" />
                </Form.Item>
              </Col>
              <Col span={10}>
                <Form.Item label="字符集" name="charset">
                  <Select
                    options={[
                      { value: 'utf8mb4', label: 'utf8mb4' },
                      { value: 'utf8', label: 'utf8' },
                      { value: 'latin1', label: 'latin1' },
                    ]}
                  />
                </Form.Item>
              </Col>
            </Row>
            <Row gutter={12}>
              <Col span={10}>
                <Form.Item
                  label="启用 SSL / TLS"
                  name="ssl"
                  valuePropName="checked"
                  tooltip="推荐优先开启；MySQL 8 使用 caching_sha2_password 认证时开启 SSL 可安全完成握手"
                >
                  <Switch />
                </Form.Item>
              </Col>
              <Col span={14}>
                <Form.Item
                  label="允许公钥获取 (allowPublicKeyRetrieval)"
                  name="allowPublicKeyRetrieval"
                  valuePropName="checked"
                  tooltip="若 MySQL 8 未开启 SSL 且报 caching_sha2_password 公钥错误，在本地/内网可信环境开启此项"
                >
                  <Switch />
                </Form.Item>
              </Col>
            </Row>
          </>
        ) : (
          <Row gutter={12}>
            <Col span={12}>
              <Form.Item label="默认 DB 索引 (0-15)" name="redisDb">
                <InputNumber min={0} max={63} style={{ width: '100%' }} />
              </Form.Item>
            </Col>
            <Col span={12}>
              <Form.Item label="启用 TLS / SSL" name="ssl" valuePropName="checked">
                <Switch />
              </Form.Item>
            </Col>
          </Row>
        )}

        {testResult && (
          <Alert
            style={{ marginTop: 6 }}
            type={testResult.ok ? 'success' : 'error'}
            showIcon
            icon={testResult.ok ? <CheckCircleOutlined /> : <CloseCircleOutlined />}
            message={
              testResult.ok
                ? `${testResult.message}（耗时 ${testResult.latencyMs}ms）`
                : `连接失败：${testResult.message}`
            }
          />
        )}
      </Form>
    </Modal>
  );
};
