import React, { useCallback, useEffect, useState } from 'react';
import {
  Button,
  Card,
  Col,
  Empty,
  Progress,
  Row,
  Space,
  Spin,
  Statistic,
  Switch,
  Table,
  Tag,
  Typography,
  message,
} from 'antd';
import {
  DashboardOutlined,
  DatabaseOutlined,
  ReloadOutlined,
  ThunderboltOutlined,
} from '@ant-design/icons';
import type { RedisDbInfo, RedisServerStats } from '@shared/types';
import { getApi, unwrap } from '@renderer/api/client';
import { useAppStore } from '@renderer/store/useAppStore';

function formatUptime(seconds: number): string {
  const days = Math.floor(seconds / 86400);
  const hours = Math.floor((seconds % 86400) / 3600);
  const mins = Math.floor((seconds % 3600) / 60);
  if (days > 0) return `${days} 天 ${hours} 小时`;
  if (hours > 0) return `${hours} 小时 ${mins} 分钟`;
  return `${mins} 分钟 ${seconds % 60} 秒`;
}

export const RedisDashboard: React.FC = () => {
  const { activeConnectionId, selectRedisDb, setActiveTab } = useAppStore();
  const [stats, setStats] = useState<RedisServerStats | null>(null);
  const [loading, setLoading] = useState(false);
  const [autoRefresh, setAutoRefresh] = useState(false);

  const loadStats = useCallback(async () => {
    if (!activeConnectionId) return;
    setLoading(true);
    try {
      const res = await unwrap(getApi().redis.getServerStats(activeConnectionId));
      setStats(res);
    } catch (err) {
      message.error(err instanceof Error ? err.message : '读取 Redis 监控信息失败');
    } finally {
      setLoading(false);
    }
  }, [activeConnectionId]);

  useEffect(() => {
    void loadStats();
  }, [loadStats]);

  useEffect(() => {
    if (!autoRefresh) return;
    const timer = window.setInterval(() => {
      void loadStats();
    }, 5000);
    return () => window.clearInterval(timer);
  }, [autoRefresh, loadStats]);

  if (!activeConnectionId) {
    return (
      <div className="card-panel">
        <Empty description="请先选择 Redis 连接" />
      </div>
    );
  }

  const totalKeys = stats?.dbs.reduce((sum, d) => sum + d.keys, 0) ?? 0;

  return (
    <Spin spinning={loading && !stats}>
      <Space direction="vertical" style={{ width: '100%' }} size={12}>
        {/* Header */}
        <div className="card-panel">
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: 10,
            }}
          >
            <Space wrap>
              <Tag color="volcano" icon={<DashboardOutlined />} style={{ fontSize: 13 }}>
                Redis 服务实时监控
              </Tag>
              {stats && (
                <>
                  <Tag color="blue">Redis {stats.version}</Tag>
                  <Tag>{stats.mode}</Tag>
                  <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                    运行时长：{formatUptime(stats.uptimeSeconds)}
                  </Typography.Text>
                </>
              )}
            </Space>

            <Space>
              <Space size={6}>
                <Switch size="small" checked={autoRefresh} onChange={setAutoRefresh} />
                <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                  每 5 秒自动刷新
                </Typography.Text>
              </Space>
              <Button icon={<ReloadOutlined />} loading={loading} onClick={() => void loadStats()}>
                立即刷新
              </Button>
            </Space>
          </div>
        </div>

        {/* KPI Cards */}
        {stats && (
          <>
            <Row gutter={[12, 12]}>
              <Col xs={12} md={6}>
                <Card size="small" style={{ borderRadius: 10 }}>
                  <Statistic
                    title="已用内存 / 峰值"
                    value={stats.usedMemoryHuman}
                    suffix={
                      <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                        / {stats.usedMemoryPeakHuman}
                      </Typography.Text>
                    }
                  />
                </Card>
              </Col>
              <Col xs={12} md={6}>
                <Card size="small" style={{ borderRadius: 10 }}>
                  <Statistic
                    title="实时吞吐 (QPS)"
                    value={stats.instantaneousOpsPerSec}
                    prefix={<ThunderboltOutlined style={{ color: '#f59e0b' }} />}
                    suffix="ops/s"
                  />
                </Card>
              </Col>
              <Col xs={12} md={6}>
                <Card size="small" style={{ borderRadius: 10 }}>
                  <Statistic title="当前客户端连接数" value={stats.connectedClients} />
                </Card>
              </Col>
              <Col xs={12} md={6}>
                <Card size="small" style={{ borderRadius: 10 }}>
                  <Statistic
                    title="全部逻辑库总 Key 数"
                    value={totalKeys}
                    prefix={<DatabaseOutlined style={{ color: '#2563eb' }} />}
                  />
                </Card>
              </Col>
            </Row>

            <Row gutter={[12, 12]}>
              <Col xs={24} md={10}>
                <Card size="small" title="缓存命中率 (Keyspace Hit Rate)" style={{ height: '100%', borderRadius: 10 }}>
                  <Space direction="vertical" style={{ width: '100%' }} size={10}>
                    <Progress
                      percent={stats.hitRatePercent}
                      status={stats.hitRatePercent >= 80 ? 'success' : 'normal'}
                      strokeColor={stats.hitRatePercent >= 80 ? '#10b981' : '#f59e0b'}
                    />
                    <Row gutter={12}>
                      <Col span={12}>
                        <Statistic title="命中次数 (Hits)" value={stats.keyspaceHits} />
                      </Col>
                      <Col span={12}>
                        <Statistic title="未命中 (Misses)" value={stats.keyspaceMisses} />
                      </Col>
                    </Row>
                    <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                      累计处理命令：{stats.totalCommandsProcessed.toLocaleString()} · 系统：{stats.os}
                    </Typography.Text>
                  </Space>
                </Card>
              </Col>

              <Col xs={24} md={14}>
                <Card size="small" title="各逻辑库 Key 分布（点击快捷进入）" style={{ height: '100%', borderRadius: 10 }}>
                  <Table<RedisDbInfo>
                    size="small"
                    rowKey="db"
                    pagination={{ pageSize: 6, size: 'small' }}
                    dataSource={stats.dbs.filter((d) => d.keys > 0 || d.db < 4)}
                    columns={[
                      {
                        title: '逻辑库',
                        dataIndex: 'db',
                        width: 90,
                        render: (db: number) => <Tag color="orange">DB {db}</Tag>,
                      },
                      {
                        title: 'Key 数量',
                        dataIndex: 'keys',
                        sorter: (a, b) => a.keys - b.keys,
                      },
                      {
                        title: '带过期时间 Key 数',
                        dataIndex: 'expires',
                      },
                      {
                        title: '操作',
                        width: 100,
                        render: (_, row) => (
                          <Button
                            type="link"
                            size="small"
                            onClick={async () => {
                              await selectRedisDb(row.db);
                              setActiveTab('redis-keys');
                            }}
                          >
                            浏览 Keys
                          </Button>
                        ),
                      },
                    ]}
                  />
                </Card>
              </Col>
            </Row>
          </>
        )}
      </Space>
    </Spin>
  );
};
