import React, { useEffect, useState } from 'react';
import { Alert, Button, Collapse, Input, Modal, Space, Tag, Typography, message } from 'antd';
import { CopyOutlined, PlayCircleOutlined, WarningOutlined } from '@ant-design/icons';
import type { EnvironmentTag } from '@shared/types';

interface SqlPreviewModalProps {
  open: boolean;
  title: string;
  sql: string;
  rollbackHint?: string;
  warnings?: string[];
  env?: EnvironmentTag;
  confirmText?: string;
  confirmKeyword?: string;
  danger?: boolean;
  loading?: boolean;
  onCancel: () => void;
  onConfirm: () => Promise<void> | void;
}

export const SqlPreviewModal: React.FC<SqlPreviewModalProps> = ({
  open,
  title,
  sql,
  rollbackHint,
  warnings = [],
  env,
  confirmText = '确认提交并执行',
  confirmKeyword,
  danger = false,
  loading = false,
  onCancel,
  onConfirm,
}) => {
  const isProd = env === 'prod';
  const requireTypedConfirm = isProd && danger;
  const expectedPhrase = confirmKeyword?.trim() || 'CONFIRM';
  const [typedConfirm, setTypedConfirm] = useState('');

  useEffect(() => {
    if (open) {
      setTypedConfirm('');
    }
  }, [open]);

  const confirmDisabled = requireTypedConfirm && typedConfirm.trim() !== expectedPhrase;

  const handleCopy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      message.success('已复制到剪贴板');
    } catch {
      message.warning('复制失败，请手动选中复制');
    }
  };

  return (
    <Modal
      open={open}
      title={
        <Space>
          <span>{title}</span>
          {isProd && (
            <Tag color="red" icon={<WarningOutlined />}>
              生产环境 (PROD)
            </Tag>
          )}
        </Space>
      }
      width={760}
      onCancel={onCancel}
      footer={
        <Space>
          <Button icon={<CopyOutlined />} onClick={() => handleCopy(sql)}>
            复制语句
          </Button>
          <Button onClick={onCancel} disabled={loading}>
            取消
          </Button>
          <Button
            type="primary"
            danger={danger || isProd}
            icon={<PlayCircleOutlined />}
            loading={loading}
            disabled={confirmDisabled}
            onClick={onConfirm}
          >
            {confirmText}
          </Button>
        </Space>
      }
    >
      <Space direction="vertical" style={{ width: '100%' }} size={12}>
        {isProd && (
          <Alert
            type="error"
            showIcon
            message={
              requireTypedConfirm
                ? '生产环境高危破坏性操作保护：请仔细核对下方语句并输入确认词后方可提交！'
                : '当前连接标记为生产环境 (PROD)，请仔细核对以下即将执行的语句！'
            }
          />
        )}

        {warnings.length > 0 && (
          <Alert
            type="warning"
            showIcon
            message="变更注意事项"
            description={
              <ul style={{ margin: '4px 0 0 18px', padding: 0 }}>
                {warnings.map((w, idx) => (
                  <li key={idx}>{w}</li>
                ))}
              </ul>
            }
          />
        )}

        <div>
          <Typography.Text type="secondary" style={{ display: 'block', marginBottom: 6 }}>
            即将提交执行的语句 / 命令：
          </Typography.Text>
          <pre className="sql-code-box">{sql}</pre>
        </div>

        {requireTypedConfirm && (
          <div className="subtle-surface" style={{ padding: '10px 12px' }}>
            <Typography.Text strong type="danger" style={{ display: 'block', marginBottom: 6 }}>
              二次安全校验：请输入 <Typography.Text code>{expectedPhrase}</Typography.Text> 以解锁执行按钮
            </Typography.Text>
            <Input
              status={typedConfirm && confirmDisabled ? 'error' : undefined}
              placeholder={`请输入 ${expectedPhrase}，按 Enter 确认提交`}
              value={typedConfirm}
              onChange={(e) => setTypedConfirm(e.target.value)}
              onPressEnter={() => {
                if (!confirmDisabled && !loading) {
                  void onConfirm();
                }
              }}
            />
          </div>
        )}

        {rollbackHint && (
          <Collapse
            size="small"
            items={[
              {
                key: 'rollback',
                label: '查看回滚参考 SQL（Rollback Hint）',
                extra: (
                  <Button
                    type="link"
                    size="small"
                    onClick={(e) => {
                      e.stopPropagation();
                      void handleCopy(rollbackHint);
                    }}
                  >
                    复制回滚 SQL
                  </Button>
                ),
                children: <pre className="sql-code-box sql-code-box-compact">{rollbackHint}</pre>,
              },
            ]}
          />
        )}
      </Space>
    </Modal>
  );
};
