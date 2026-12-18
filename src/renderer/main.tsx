import React, { useEffect, useState } from 'react';
import ReactDOM from 'react-dom/client';
import { ConfigProvider, theme } from 'antd';
import zhCN from 'antd/locale/zh_CN';
import 'antd/dist/reset.css';
import '@renderer/styles/global.css';
import { App } from '@renderer/App';
import { ErrorBoundary } from '@renderer/components/ErrorBoundary';
import { useAppStore } from '@renderer/store/useAppStore';

const RootApp: React.FC = () => {
  const themeMode = useAppStore((s) => s.settings.themeMode);
  const [systemDark, setSystemDark] = useState<boolean>(() =>
    window.matchMedia('(prefers-color-scheme: dark)').matches
  );

  useEffect(() => {
    const mql = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = (e: MediaQueryListEvent) => setSystemDark(e.matches);
    mql.addEventListener('change', onChange);
    return () => mql.removeEventListener('change', onChange);
  }, []);

  const isDark = themeMode === 'dark' || (themeMode === 'system' && systemDark);

  useEffect(() => {
    document.documentElement.dataset.theme = isDark ? 'dark' : 'light';
  }, [isDark]);

  return (
    <ConfigProvider
      locale={zhCN}
      theme={{
        algorithm: isDark ? theme.darkAlgorithm : theme.defaultAlgorithm,
        token: {
          colorPrimary: isDark ? '#3b82f6' : '#2563eb',
          borderRadius: 7,
          fontSize: 13,
          ...(isDark
            ? {
                colorBgBase: '#0b1120',
                colorBgContainer: '#111827',
                colorBgElevated: '#1e293b',
                colorBorder: '#1f2937',
                colorBorderSecondary: '#1f2937',
              }
            : {}),
        },
      }}
    >
      <ErrorBoundary>
        <App />
      </ErrorBoundary>
    </ConfigProvider>
  );
};

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <RootApp />
  </React.StrictMode>
);
