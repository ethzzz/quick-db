import { app, type BrowserWindow } from 'electron';
import { autoUpdater } from 'electron-updater';
import type { UpdaterStatus } from '@shared/types';

class UpdaterService {
  private window: BrowserWindow | null = null;
  private initialized = false;
  private status: UpdaterStatus = { state: 'idle' };

  attachWindow(win: BrowserWindow | null): void {
    this.window = win;
    if (!this.initialized) {
      this.setupListeners();
      this.initialized = true;
    }
  }

  private emit(next: UpdaterStatus): void {
    this.status = next;
    if (this.window && !this.window.isDestroyed()) {
      this.window.webContents.send('updater:status', next);
    }
  }

  private setupListeners(): void {
    autoUpdater.autoDownload = false;
    autoUpdater.autoInstallOnAppQuit = true;

    autoUpdater.on('checking-for-update', () => {
      this.emit({ state: 'checking', message: '正在检查新版本...' });
    });

    autoUpdater.on('update-available', (info) => {
      this.emit({
        state: 'available',
        version: info.version,
        message: `发现新版本 v${info.version}`,
      });
    });

    autoUpdater.on('update-not-available', () => {
      this.emit({
        state: 'not-available',
        version: app.getVersion(),
        message: `当前已是最新版本 (v${app.getVersion()})`,
      });
    });

    autoUpdater.on('download-progress', (progress) => {
      this.emit({
        state: 'downloading',
        percent: Math.round(progress.percent),
        message: `正在下载更新... ${Math.round(progress.percent)}%`,
      });
    });

    autoUpdater.on('update-downloaded', (info) => {
      this.emit({
        state: 'downloaded',
        version: info.version,
        percent: 100,
        message: `v${info.version} 下载完成，点击立即重启安装`,
      });
    });

    autoUpdater.on('error', (err) => {
      this.emit({
        state: 'error',
        message: err instanceof Error ? err.message : String(err),
      });
    });
  }

  async checkForUpdates(): Promise<UpdaterStatus> {
    if (!app.isPackaged) {
      const devStatus: UpdaterStatus = {
        state: 'not-available',
        version: app.getVersion(),
        message: `当前处于开发模式 (v${app.getVersion()})，自动更新将在打包发布版中启用`,
      };
      this.emit(devStatus);
      return devStatus;
    }

    try {
      this.emit({ state: 'checking', message: '正在检查 GitHub Releases 更新...' });
      await autoUpdater.checkForUpdates();
      return this.status;
    } catch (err) {
      const errStatus: UpdaterStatus = {
        state: 'error',
        message: err instanceof Error ? err.message : String(err),
      };
      this.emit(errStatus);
      return errStatus;
    }
  }

  async downloadUpdate(): Promise<void> {
    if (!app.isPackaged) return;
    await autoUpdater.downloadUpdate();
  }

  quitAndInstall(): void {
    if (!app.isPackaged) return;
    autoUpdater.quitAndInstall();
  }
}

export const updaterService = new UpdaterService();
