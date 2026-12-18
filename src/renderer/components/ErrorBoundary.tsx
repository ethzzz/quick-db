import React from 'react';
import { Button, Result, Space, Typography, message } from 'antd';
import { CopyOutlined, ReloadOutlined } from '@ant-design/icons';

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
  errorStack: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = {
      hasError: false,
      errorMessage: '',
      errorStack: '',
    };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      errorMessage: error.message || '未知界面渲染异常',
      errorStack: error.stack || '',
    };
  }

  componentDidCatch(error: Error): void {
    console.error('[QuickDB ErrorBoundary]', error);
  }

  handleCopyError = async () => {
    const text = `${this.state.errorMessage}\n\n${this.state.errorStack}`;
    try {
      await navigator.clipboard.writeText(text);
      message.success('已复制错误信息，可直接用于排查反馈');
    } catch {
      message.warning('复制失败');
    }
  };

  render() {
    if (this.state.hasError) {
      return (
        <div
          style={{
            height: '100vh',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 24,
            background: 'var(--bg-app)',
          }}
        >
          <Result
            status="error"
            title="页面渲染遇到意外错误"
            subTitle="你的连接配置与远程数据库均安全不受影响，可以重新加载工作台恢复。"
            extra={
              <Space>
                <Button icon={<CopyOutlined />} onClick={() => void this.handleCopyError()}>
                  复制错误详情
                </Button>
                <Button
                  type="primary"
                  icon={<ReloadOutlined />}
                  onClick={() => window.location.reload()}
                >
                  重新加载 QuickDB
                </Button>
              </Space>
            }
          >
            <div style={{ maxWidth: 640, textAlign: 'left' }}>
              <Typography.Text type="danger" strong>
                {this.state.errorMessage}
              </Typography.Text>
              {this.state.errorStack && (
                <pre className="sql-code-box sql-code-box-compact" style={{ marginTop: 8 }}>
                  {this.state.errorStack}
                </pre>
              )}
            </div>
          </Result>
        </div>
      );
    }

    return this.props.children;
  }
}
