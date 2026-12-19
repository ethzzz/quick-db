import React, { useEffect, useState } from 'react';
import { Alert, Button, Empty, Input, Space, Tag, Typography, message } from 'antd';
import {
  BookOutlined,
  ClearOutlined,
  CopyOutlined,
  PlayCircleOutlined,
  ThunderboltOutlined,
} from '@ant-design/icons';
import type { RedisCommandResult } from '@shared/types';
import { getApi, unwrap } from '@renderer/api/client';
import { useAppStore } from '@renderer/store/useAppStore';
import { SnippetsDrawer } from './SnippetsDrawer';

const SNIPPETS = [
  { label: 'PING', cmd: 'PING' },
  { label: 'DBSIZE', cmd: 'DBSIZE' },
  { label: 'INFO server', cmd: 'INFO server' },
  { label: 'INFO memory', cmd: 'INFO memory' },
  { label: 'SCAN 前 20 个', cmd: 'SCAN 0 COUNT 20' },
  { label: 'CLIENT LIST', cmd: 'CLIENT LIST' },
];

export const RedisConsole: React.FC = () => {
  const {
    activeConnectionId,
    activeRedisDb,
    pendingRedisCommand,
    consumePendingRedisCommand,
    refreshRedisKeys,
    refreshRedisDbs,
    refreshHistory,
  } = useAppStore();

  const [commandLine, setCommandLine] = useState('INFO server');
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<RedisCommandResult | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [snippetsOpen, setSnippetsOpen] = useState(false);

  useEffect(() => {
    if (pendingRedisCommand) {
      setCommandLine(pendingRedisCommand);
      consumePendingRedisCommand();
    }
  }, [pendingRedisCommand, consumePendingRedisCommand]);

  if (!activeConnectionId) {
    return (
      <div className="card-panel">
        <Empty description="请先在左侧选择一个 Redis 连接" />
      </div>
    );
  }

  const handleRun = async (overrideCmd?: string) => {
    const cmd = (overrideCmd ?? commandLine).trim();
    if (!cmd) {
      message.warning('请输入 Redis 命令');
      return;
    }
    setRunning(true);
    setErrorMsg(null);
    try {
      const res = await unwrap(
        getApi().redis.executeCommand({
          connectionId: activeConnectionId,
          db: activeRedisDb,
          commandLine: cmd,
        })
      );
      setResult(res);
      message.success(`命令执行成功（${res.durationMs}ms）`);
      await refreshHistory();
      if (/^(set|hset|lpush|rpush|sadd|zadd|del|unlink|expire|persist|rename|flush)/i.test(cmd)) {
        await refreshRedisDbs();
        await refreshRedisKeys();
      }
    } catch (err) {
      setResult(null);
      setErrorMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setRunning(false);
    }
  };

  return (
    <Space direction="vertical" style={{ width: '100%' }} size={12}>
      <div className="card-panel">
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
            <Typography.Text strong>Redis 命令控制台</Typography.Text>
            <Tag color="volcano">DB {activeRedisDb}</Tag>
            {SNIPPETS.map((s) => (
              <Button
                key={s.label}
                size="small"
                icon={<ThunderboltOutlined />}
                onClick={() => {
                  setCommandLine(s.cmd);
                  void handleRun(s.cmd);
                }}
              >
                {s.label}
              </Button>
            ))}
          </Space>

          <Space>
            <Button icon={<BookOutlined />} onClick={() => setSnippetsOpen(true)}>
              命令收藏夹
            </Button>
            <Button icon={<ClearOutlined />} onClick={() => setCommandLine('')}>
              清空
            </Button>
            <Button
              type="primary"
              icon={<PlayCircleOutlined />}
              loading={running}
              onClick={() => void handleRun()}
            >
              执行命令 (Ctrl+Enter)
            </Button>
          </Space>
        </div>

        <Input.TextArea
          rows={4}
          value={commandLine}
          onChange={(e) => setCommandLine(e.target.value)}
          onKeyDown={(e) => {
            if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
              e.preventDefault();
              void handleRun();
            }
          }}
          placeholder='例如：SET user:1 "{\"name\":\"Alice\"}" EX 300 或 HGETALL user:1'
          style={{
            fontFamily: "'Cascadia Code', Consolas, monospace",
            fontSize: 13,
            background: '#0f172a',
            color: '#e2e8f0',
            borderRadius: 8,
            padding: 12,
          }}
        />
      </div>

      {errorMsg && <Alert type="error" showIcon message="命令执行失败" description={errorMsg} />}

      {result && (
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
              <Tag color="success">执行成功</Tag>
              <Typography.Text code>{result.command}</Typography.Text>
              <Typography.Text type="secondary">耗时 {result.durationMs}ms</Typography.Text>
            </Space>
            <Button
              size="small"
              icon={<CopyOutlined />}
              onClick={async () => {
                await navigator.clipboard.writeText(result.output);
                message.success('已复制输出结果');
              }}
            >
              复制输出
            </Button>
          </div>
          <pre className="sql-code-box" style={{ maxHeight: 420 }}>
            {result.output}
          </pre>
        </div>
      )}
      <SnippetsDrawer
        open={snippetsOpen}
        engine="redis"
        initialContent={commandLine}
        onClose={() => setSnippetsOpen(false)}
        onApply={(content) => setCommandLine(content)}
      />
    </Space>
  );
};
