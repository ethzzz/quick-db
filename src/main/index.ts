import { app, BrowserWindow, dialog, Menu, nativeTheme, shell } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { registerIpcHandlers } from '@main/ipc/handlers';
import { adapterRegistry } from '@main/adapters';
import { sshTunnelManager } from '@main/ssh/tunnelManager';
import { settingsStore } from '@main/storage/settingsStore';
import { updaterService } from '@main/updater';

function appendCrashLog(kind: string, err: unknown): void {
  try {
    const logPath = path.join(app.getPath('userData'), 'crash.log');
    const detail = err instanceof Error ? err.stack || err.message : String(err);
    const line = `[${new Date().toISOString()}] [${kind}] ${detail}\n\n`;
    fs.mkdirSync(path.dirname(logPath), { recursive: true });
    fs.appendFileSync(logPath, line, 'utf8');
  } catch {
    // ignore logging failure
  }
}

process.on('uncaughtException', (err) => appendCrashLog('uncaughtException', err));
process.on('unhandledRejection', (reason) => appendCrashLog('unhandledRejection', reason));

let mainWindow: BrowserWindow | null = null;

function resolveAppIcon(): string | undefined {
  const candidates = [
    path.join(__dirname, '../../build/icon.ico'),
    path.join(process.resourcesPath, 'build/icon.ico'),
    path.join(__dirname, '../../build/icon.png'),
  ];
  return candidates.find((p) => fs.existsSync(p));
}

function createWindow(): void {
  const iconPath = resolveAppIcon();
  const savedTheme = settingsStore.get().themeMode;
  const startDark =
    savedTheme === 'dark' || (savedTheme === 'system' && nativeTheme.shouldUseDarkColors);

  mainWindow = new BrowserWindow({
    width: 1400,
    height: 900,
    minWidth: 1120,
    minHeight: 720,
    title: 'QuickDB — 可视化数据库快捷工作台',
    backgroundColor: startDark ? '#0b1120' : '#f4f6fa',
    icon: iconPath,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, '../preload/index.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  const isDev = Boolean(process.env.VITE_DEV_SERVER_URL);

  const menu = Menu.buildFromTemplate([
    {
      label: '文件',
      submenu: [
        {
          label: '打开本地配置目录',
          click: () => {
            void shell.openPath(app.getPath('userData'));
          },
        },
        { type: 'separator' },
        { role: 'quit', label: '退出 QuickDB' },
      ],
    },
    {
      label: '编辑',
      submenu: [
        { role: 'undo', label: '撤销' },
        { role: 'redo', label: '重做' },
        { type: 'separator' },
        { role: 'cut', label: '剪切' },
        { role: 'copy', label: '复制' },
        { role: 'paste', label: '粘贴' },
        { role: 'selectAll', label: '全选' },
      ],
    },
    {
      label: '视图',
      submenu: [
        { role: 'reload', label: '重新加载' },
        ...(isDev ? [{ role: 'toggleDevTools' as const, label: '开发者工具' }] : []),
        { type: 'separator' },
        { role: 'resetZoom', label: '重置缩放' },
        { role: 'zoomIn', label: '放大' },
        { role: 'zoomOut', label: '缩小' },
      ],
    },
    {
      label: '帮助',
      submenu: [
        {
          label: '打开开发者工具（排错）',
          accelerator: 'Ctrl+Shift+I',
          click: () => {
            mainWindow?.webContents.toggleDevTools();
          },
        },
        { type: 'separator' },
        {
          label: '关于 QuickDB',
          click: () => {
            void dialog.showMessageBox(mainWindow!, {
              type: 'info',
              title: '关于 QuickDB',
              message: `QuickDB v${app.getVersion()}`,
              detail: [
                '面向 Windows 桌面端的点选表单式多数据源开发工作台',
                '已支持：MySQL / PostgreSQL / SQLite / Redis（含通用 SSH 隧道跳板机）',
                '核心特性：建表改表、智能造数、表单 CRUD、Schema Diff、ER 图与数据字典',
                '',
                `本地配置目录：${app.getPath('userData')}`,
              ].join('\n'),
              buttons: ['确定'],
            });
          },
        },
      ],
    },
  ]);
  Menu.setApplicationMenu(menu);

  mainWindow.once('ready-to-show', () => {
    mainWindow?.show();
  });
  updaterService.attachWindow(mainWindow);

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    void shell.openExternal(url);
    return { action: 'deny' };
  });

  const devUrl = process.env.VITE_DEV_SERVER_URL;
  if (devUrl) {
    void mainWindow.loadURL(devUrl);
  } else {
    void mainWindow.loadFile(path.join(__dirname, '../../dist/index.html'));
  }

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

// Single-instance lock: focus existing window if launched twice
const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.whenReady().then(() => {
    registerIpcHandlers();
    createWindow();

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) {
        createWindow();
      }
    });
  });
}

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

app.on('before-quit', () => {
  void adapterRegistry.disconnectAll();
  void sshTunnelManager.closeAll();
});
