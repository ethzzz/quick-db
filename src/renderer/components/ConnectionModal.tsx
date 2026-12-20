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
  Tabs,
  Tag,
  Typography,
  message,
} from 'antd';
import {
  ApiOutlined,
  CheckCircleOutlined,
  CloseCircleOutlined,
  FileAddOutlined,
  FolderOpenOutlined,
  LockOutlined,
} from '@ant-design/icons';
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

const DEFAULT_PORT: Record<DataSourceType, number> = {
  mysql: 3306,
  postgres: 5432,
  sqlite: 0,
  redis: 6379,
};

const DEFAULT_USER: Record<DataSourceType, string> = {
  mysql: 'root',
  postgres: 'postgres',
  sqlite: '',
  redis: '',
};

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
  const [activeSubTab, setActiveSubTab] = useState('general');

  const dsType = Form.useWatch('type', form) ?? 'mysql';
  const sshEnabled = Form.useWatch(['ssh', 'enabled'], form) ?? false;
  const sshAuthType = Form.useWatch(['ssh', 'authType'], form) ?? 'password';

  useEffect(() => {
    if (!open) return;
    setTestResult(null);
    setActiveSubTab('general');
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
        filePath: editing.filePath ?? '',
        charset:
          editing.charset ??
          (editing.type === 'postgres' ? 'UTF8' : editing.type === 'sqlite' ? 'UTF-8' : 'utf8mb4'),
        ssl: editing.ssl ?? false,
        allowPublicKeyRetrieval: editing.allowPublicKeyRetrieval ?? false,
        redisDb: editing.redisDb ?? 0,
        ssh: {
          enabled: editing.ssh?.enabled ?? false,
          host: editing.ssh?.host ?? '',
          port: editing.ssh?.port ?? 22,
          username: editing.ssh?.username ?? 'root',
          authType: editing.ssh?.authType ?? 'password',
          password: editing.ssh?.password ?? '',
          privateKeyPath: editing.ssh?.privateKeyPath ?? '',
          privateKey: editing.ssh?.privateKey ?? '',
          passphrase: editing.ssh?.passphrase ?? '',
        },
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
        filePath: '',
        charset: 'utf8mb4',
        ssl: false,
        allowPublicKeyRetrieval: false,
        redisDb: 0,
        ssh: {
          enabled: false,
          host: '',
          port: 22,
          username: 'root',
          authType: 'password',
          password: '',
          privateKeyPath: '',
          privateKey: '',
          passphrase: '',
        },
      });
    }
  }, [open, editing, form]);

  const handleTypeChange = (nextType: DataSourceType) => {
    setTestResult(null);
    const currentPort = form.getFieldValue('port');
    const currentUser = form.getFieldValue('username');
    if (!currentPort || Object.values(DEFAULT_PORT).includes(currentPort)) {
      form.setFieldValue('port', DEFAULT_PORT[nextType]);
    }
    if (!currentUser || Object.values(DEFAULT_USER).includes(currentUser)) {
      form.setFieldValue('username', DEFAULT_USER[nextType]);
    }
    if (nextType === 'postgres') {
      form.setFieldValue('charset', 'UTF8');
    } else if (nextType === 'sqlite') {
      form.setFieldValue('charset', 'UTF-8');
      form.setFieldValue('host', 'local');
      form.setFieldValue(['ssh', 'enabled'], false);
      setActiveSubTab('general');
    } else if (nextType === 'mysql') {
      form.setFieldValue('charset', 'utf8mb4');
      if (form.getFieldValue('host') === 'local') {
        form.setFieldValue('host', '127.0.0.1');
      }
    } else if (nextType === 'redis') {
      if (form.getFieldValue('host') === 'local') {
        form.setFieldValue('host', '127.0.0.1');
      }
    }
  };

  const handlePickSqliteFile = async (mode: 'open' | 'create') => {
    try {
      const res = await unwrap(getApi().system.pickSqliteFile(mode));
      if (!res.canceled && res.filePath) {
        form.setFieldValue('filePath', res.filePath);
        const currentName = String(form.getFieldValue('name') ?? '').trim();
        if (!currentName) {
          const base = res.filePath.split(/[\\/]/).pop() || 'local.db';
          form.setFieldValue('name', base);
        }
      }
    } catch (err) {
      message.error(err instanceof Error ? err.message : '选择 SQLite 文件失败');
    }
  };

  const handlePickPrivateKey = async () => {
    try {
      const res = await unwrap(getApi().system.pickPrivateKeyFile());
      if (!res.canceled && res.filePath) {
        form.setFieldValue(['ssh', 'privateKeyPath'], res.filePath);
      }
    } catch (err) {
      message.error(err instanceof Error ? err.message : '选择私钥文件失败');
    }
  };

  const validateWithTabSwitch = async (): Promise<ConnectionInput> => {
    try {
      return await form.validateFields();
    } catch (err: unknown) {
      const errorFields = (err as { errorFields?: { name?: (string | number)[] }[] })?.errorFields;
      if (Array.isArray(errorFields) && errorFields.length > 0) {
        const hasSshError = errorFields.some((f) => f.name?.[0] === 'ssh');
        const hasGeneralError = errorFields.some((f) => f.name?.[0] !== 'ssh');
        if (hasSshError && !hasGeneralError) {
          setActiveSubTab('ssh');
        } else if (hasGeneralError && !hasSshError) {
          setActiveSubTab('general');
        }
      }
      throw err;
    }
  };

  const normalizePayload = (values: ConnectionInput): ConnectionInput => {
    if (values.type === 'sqlite') {
      return {
        ...values,
        host: 'local',
        port: 0,
        username: '',
        password: '',
        database: 'main',
        ssh: undefined,
      };
    }
    return values;
  };

  const handleTest = async () => {
    try {
      const values = normalizePayload(await validateWithTabSwitch());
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
      const values = normalizePayload(await validateWithTabSwitch());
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
      width={660}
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
            <Radio.Button value="postgres">PostgreSQL</Radio.Button>
            <Radio.Button value="sqlite">SQLite (本地文件)</Radio.Button>
            <Radio.Button value="redis">Redis</Radio.Button>
          </Radio.Group>
        </Form.Item>

        <Tabs
          activeKey={activeSubTab}
          onChange={setActiveSubTab}
          size="small"
          style={{ marginBottom: 4 }}
          items={[
            {
              key: 'general',
              label: '常规连接配置',
              children: (
                <>
                  <Row gutter={12}>
                    <Col span={14}>
                      <Form.Item
                        label="连接名称"
                        name="name"
                        rules={[{ required: true, message: '请输入易识别的连接名称' }]}
                      >
                        <Input placeholder="例如：本地 PostgreSQL / 线上跳板机业务库" />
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

                  {dsType === 'sqlite' ? (
                    <>
                      <Form.Item
                        label="SQLite 数据库文件路径（.db / .sqlite / .sqlite3）"
                        required
                      >
                        <Space.Compact style={{ width: '100%' }}>
                          <Form.Item
                            name="filePath"
                            noStyle
                            rules={[{ required: true, message: '请选择或新建本地 SQLite 数据库文件' }]}
                          >
                            <Input placeholder="例如：D:\data\app.db" />
                          </Form.Item>
                          <Button
                            icon={<FolderOpenOutlined />}
                            onClick={() => void handlePickSqliteFile('open')}
                          >
                            选择文件
                          </Button>
                          <Button
                            icon={<FileAddOutlined />}
                            onClick={() => void handlePickSqliteFile('create')}
                          >
                            新建 .db
                          </Button>
                        </Space.Compact>
                      </Form.Item>
                      <Alert
                        type="info"
                        showIcon
                        message="零服务依赖：直接打开本机任意 .db / .sqlite 文件，若指定路径文件尚未存在，连接或测试时将自动初始化创建。"
                      />
                    </>
                  ) : (
                    <>
                      <Row gutter={12}>
                        <Col span={16}>
                          <Form.Item
                            label="目标数据库主机 (Host)"
                            name="host"
                            rules={[{ required: true, message: '请输入主机地址' }]}
                          >
                            <Input placeholder="127.0.0.1 或内网数据库地址" />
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
                            rules={[{ required: dsType !== 'redis', message: '请输入用户名' }]}
                          >
                            <Input
                              placeholder={
                                dsType === 'mysql'
                                  ? 'root'
                                  : dsType === 'postgres'
                                    ? 'postgres'
                                    : 'default (可选)'
                              }
                            />
                          </Form.Item>
                        </Col>
                        <Col span={12}>
                          <Form.Item label="密码（系统级加密存储）" name="password">
                            <Input.Password placeholder="输入密码" />
                          </Form.Item>
                        </Col>
                      </Row>
                    </>
                  )}

                  {dsType === 'mysql' && (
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
                  )}

                  {dsType === 'postgres' && (
                    <Row gutter={12}>
                      <Col span={14}>
                        <Form.Item
                          label="默认数据库（留空默认连 postgres）"
                          name="database"
                        >
                          <Input placeholder="postgres 或业务数据库名" />
                        </Form.Item>
                      </Col>
                      <Col span={10}>
                        <Form.Item label="启用 SSL / TLS" name="ssl" valuePropName="checked">
                          <Switch />
                        </Form.Item>
                      </Col>
                    </Row>
                  )}

                  {dsType === 'redis' && (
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
                </>
              ),
            },
            ...(dsType === 'sqlite'
              ? []
              : [
                  {
                    key: 'ssh',
                    label: (
                      <Space size={4}>
                        <LockOutlined />
                        <span>SSH 隧道（跳板机）</span>
                        {sshEnabled && (
                          <Tag color="green" style={{ margin: 0, fontSize: 10 }}>
                            已启用
                          </Tag>
                        )}
                      </Space>
                    ),
                    children: (
                      <>
                        <Form.Item
                          label="启用 SSH 隧道转发（适用于内网 / 云服务器跳板机直连）"
                          name={['ssh', 'enabled']}
                          valuePropName="checked"
                        >
                          <Switch />
                        </Form.Item>

                        {!sshEnabled ? (
                          <Alert
                            type="info"
                            showIcon
                            message="开启后，QuickDB 会自动通过 SSH 跳板机建立加密端口转发，无缝支持 MySQL、PostgreSQL 和 Redis。"
                          />
                        ) : (
                          <>
                            <Row gutter={12}>
                              <Col span={16}>
                                <Form.Item
                                  label="SSH 跳板机地址 (SSH Host)"
                                  name={['ssh', 'host']}
                                  rules={[{ required: sshEnabled, message: '请输入 SSH 跳板机地址' }]}
                                >
                                  <Input placeholder="jump.example.com 或公网 IP" />
                                </Form.Item>
                              </Col>
                              <Col span={8}>
                                <Form.Item label="SSH 端口" name={['ssh', 'port']}>
                                  <InputNumber style={{ width: '100%' }} min={1} max={65535} />
                                </Form.Item>
                              </Col>
                            </Row>

                            <Row gutter={12}>
                              <Col span={12}>
                                <Form.Item
                                  label="SSH 用户名"
                                  name={['ssh', 'username']}
                                  rules={[{ required: sshEnabled, message: '请输入 SSH 用户名' }]}
                                >
                                  <Input placeholder="root / ubuntu / ec2-user" />
                                </Form.Item>
                              </Col>
                              <Col span={12}>
                                <Form.Item label="认证方式" name={['ssh', 'authType']}>
                                  <Radio.Group optionType="button" buttonStyle="solid">
                                    <Radio.Button value="password">密码认证</Radio.Button>
                                    <Radio.Button value="privateKey">私钥认证</Radio.Button>
                                  </Radio.Group>
                                </Form.Item>
                              </Col>
                            </Row>

                            {sshAuthType === 'password' ? (
                              <Form.Item label="SSH 登录密码（本地 DPAPI 加密）" name={['ssh', 'password']}>
                                <Input.Password placeholder="输入 SSH 密码" />
                              </Form.Item>
                            ) : (
                              <>
                                <Form.Item label="私钥文件路径（如 id_rsa / id_ed25519 / .pem）">
                                  <Space.Compact style={{ width: '100%' }}>
                                    <Form.Item name={['ssh', 'privateKeyPath']} noStyle>
                                      <Input placeholder="C:\Users\you\.ssh\id_ed25519" />
                                    </Form.Item>
                                    <Button
                                      icon={<FolderOpenOutlined />}
                                      onClick={() => void handlePickPrivateKey()}
                                    >
                                      选择文件
                                    </Button>
                                  </Space.Compact>
                                </Form.Item>
                                <Form.Item
                                  label="私钥口令 Passphrase（如私钥无密码可留空）"
                                  name={['ssh', 'passphrase']}
                                >
                                  <Input.Password placeholder="可选：输入私钥解密口令" />
                                </Form.Item>
                                <Typography.Text type="secondary" style={{ fontSize: 11 }}>
                                  提示：开启 SSH 隧道后，“常规连接配置”里的主机地址请填写跳板机视角能访问的目标数据库内网地址（如 127.0.0.1 或内网 RDS 域名）。
                                </Typography.Text>
                              </>
                            )}
                          </>
                        )}
                      </>
                    ),
                  },
                ]),
          ]}
        />

        {testResult && (
          <Alert
            style={{ marginTop: 10 }}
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
