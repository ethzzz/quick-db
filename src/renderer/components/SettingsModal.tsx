import React, { useEffect, useState } from 'react';
import {
  Alert,
  Button,
  Checkbox,
  Divider,
  Modal,
  Progress,
  Radio,
  Select,
  Space,
  Tag,
  Typography,
  message,
} from 'antd';
import {
  CloudDownloadOutlined,
  ExportOutlined,
  FolderOpenOutlined,
  ImportOutlined,
  ReloadOutlined,
  SafetyCertificateOutlined,
  SettingOutlined,
} from '@ant-design/icons';
import type { ThemeMode, UpdaterStatus } from '@shared/types';
import { getApi, unwrap } from '@renderer/api/client';
import { useAppStore } from '@renderer/store/useAppStore';

interface SettingsModalProps {
  open: boolean;
  onClose: () => void;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({ open, onClose }) => {
  const { settings, appInfo, updateSettings, refreshConnections } = useAppStore();

  const [exportIncludePwd, setExportIncludePwd] = useState(false);
  const [busyTransfer, setBusyTransfer] = useState(false);
  const [updaterStatus, setUpdaterStatus] = useState<UpdaterStatus>({ state: 'idle' });
  const [checkingUpdate, setCheckingUpdate] = useState(false);

  useEffect(() => {
    if (!open) return;
    let unsubscribe: (() => void) | undefined;
    try {
      unsubscribe = getApi().updater.onStatus((status) => {
        setUpdaterStatus(status);
      });
    } catch {
      // ignore outside Electron
    }
    return () => {
      unsubscribe?.();
    };
  }, [open]);

  const handleExport = async () => {
    setBusyTransfer(true);
    try {
      const res = await unwrap(getApi().connections.exportJson(exportIncludePwd));
      if (!res.canceled) {
        message.success(`已导出 ${res.count ?? 0} 个连接到 ${res.filePath}`);
      }
    } catch (err) {
      message.error(err instanceof Error ? err.message : '导出连接配置失败');
    } finally {
      setBusyTransfer(false);
    }
  };

  const handleImport = async () => {
    setBusyTransfer(true);
    try {
      const res = await unwrap(getApi().connections.importJson());
      if (!res.canceled) {
        message.success(`导入完成：新增 ${res.imported ?? 0} 个连接，跳过重复 ${res.skipped ?? 0} 个`);
        await refreshConnections();
      }
    } catch (err) {
      message.error(err instanceof Error ? err.message : '导入连接配置失败');
    } finally {
      setBusyTransfer(false);
    }
  };

  const handleCheckUpdate = async () => {
    setCheckingUpdate(true);
    try {
      const status = await unwrap(getApi().updater.check());
      setUpdaterStatus(status);
    } catch (err) {
      setUpdaterStatus({
        state: 'error',
        message: err instanceof Error ? err.message : '检查更新失败',
      });
    } finally {
      setCheckingUpdate(false);
    }
  };

  return (
    <Modal
      open={open}
      onCancel={onClose}
      footer={
        <Button type="primary" onClick={onClose}>
          完成
        </Button>
      }
      width={620}
      title={
        <Space>
          <SettingOutlined />
          <span>偏好设置与发布管理</span>
        </Space>
      }
    >
      <Space direction="vertical" style={{ width: '100%' }} size={14}>
        {/* Appearance */}
        <div>
          <Typography.Text strong style={{ display: 'block', marginBottom: 8 }}>
            外观主题
          </Typography.Text>
          <Radio.Group
            optionType="button"
            buttonStyle="solid"
            value={settings.themeMode}
            onChange={(e) => void updateSettings({ themeMode: e.target.value as ThemeMode })}
          >
            <Radio.Button value="light">浅色模式</Radio.Button>
            <Radio.Button value="dark">深色模式</Radio.Button>
            <Radio.Button value="system">跟随系统</Radio.Button>
          </Radio.Group>
        </div>

        {/* Workspace Defaults */}
        <div>
          <Typography.Text strong style={{ display: 'block', marginBottom: 8 }}>
            默认工作区偏好
          </Typography.Text>
          <Space wrap size={16}>
            <Space>
              <Typography.Text type="secondary">MySQL 默认每页条数：</Typography.Text>
              <Select
                size="small"
                style={{ width: 92 }}
                value={settings.defaultPageSize}
                onChange={(v) => void updateSettings({ defaultPageSize: v })}
                options={[
                  { value: 10, label: '10 条' },
                  { value: 20, label: '20 条' },
                  { value: 50, label: '50 条' },
                  { value: 100, label: '100 条' },
                ]}
              />
            </Space>
            <Space>
              <Typography.Text type="secondary">Redis 树形分组分隔符：</Typography.Text>
              <Select
                size="small"
                style={{ width: 92 }}
                value={settings.redisKeySeparator}
                onChange={(v) => void updateSettings({ redisKeySeparator: v })}
                options={[
                  { value: ':', label: '冒号 (:)' },
                  { value: '/', label: '斜杠 (/)' },
                  { value: '_', label: '下划线 (_)' },
                  { value: '.', label: '点号 (.)' },
                ]}
              />
            </Space>
          </Space>
        </div>

        <Divider style={{ margin: '4px 0' }} />

        {/* Connection Backup / Migration */}
        <div>
          <Typography.Text strong style={{ display: 'block', marginBottom: 8 }}>
            连接配置备份与迁移
          </Typography.Text>
          <Space direction="vertical" style={{ width: '100%' }} size={8}>
            <Space wrap>
              <Button icon={<ExportOutlined />} loading={busyTransfer} onClick={() => void handleExport()}>
                导出连接 JSON
              </Button>
              <Button icon={<ImportOutlined />} loading={busyTransfer} onClick={() => void handleImport()}>
                导入连接 JSON
              </Button>
              <Button
                icon={<FolderOpenOutlined />}
                onClick={() => void getApi().system.openDataDir()}
              >
                打开本地配置目录
              </Button>
            </Space>
            <Checkbox
              checked={exportIncludePwd}
              onChange={(e) => setExportIncludePwd(e.target.checked)}
            >
              <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                导出时包含密码（默认关闭以防泄露，仅在个人换机迁移时勾选）
              </Typography.Text>
            </Checkbox>
          </Space>
        </div>

        <Divider style={{ margin: '4px 0' }} />

        {/* Software Update */}
        <div>
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              marginBottom: 8,
            }}
          >
            <Space>
              <Typography.Text strong>版本与自动更新</Typography.Text>
              <Tag color="blue">v{appInfo?.version ?? '1.2.0'}</Tag>
              <Tag>MIT Open Source</Tag>
            </Space>

            <Space>
              <Button
                size="small"
                icon={<ReloadOutlined />}
                loading={checkingUpdate || updaterStatus.state === 'checking'}
                onClick={() => void handleCheckUpdate()}
              >
                检查更新
              </Button>
              {updaterStatus.state === 'available' && (
                <Button
                  size="small"
                  type="primary"
                  icon={<CloudDownloadOutlined />}
                  onClick={() => void getApi().updater.download()}
                >
                  下载 v{updaterStatus.version}
                </Button>
              )}
              {updaterStatus.state === 'downloaded' && (
                <Button
                  size="small"
                  type="primary"
                  onClick={() => void getApi().updater.install()}
                >
                  立即重启安装
                </Button>
              )}
            </Space>
          </div>

          {updaterStatus.state !== 'idle' && updaterStatus.message && (
            <Alert
              type={
                updaterStatus.state === 'error'
                  ? 'error'
                  : updaterStatus.state === 'available' || updaterStatus.state === 'downloaded'
                    ? 'success'
                    : 'info'
              }
              showIcon
              message={updaterStatus.message}
              description={
                updaterStatus.state === 'downloading' ? (
                  <Progress percent={updaterStatus.percent ?? 0} size="small" />
                ) : undefined
              }
            />
          )}
        </div>

        {/* Privacy & Local Security */}
        <Alert
          type="info"
          showIcon
          icon={<SafetyCertificateOutlined />}
          message="本地隐私与安全承诺"
          description={
            <Typography.Text type="secondary" style={{ fontSize: 12 }}>
              QuickDB 100% 本地直连你的数据库，不收集任何遥测数据，不经过任何第三方服务器。
              所有密码均通过 Windows DPAPI 系统级加密保存于：{appInfo?.userDataPath ?? '%APPDATA%\\QuickDB'}
            </Typography.Text>
          }
        />
      </Space>
    </Modal>
  );
};
