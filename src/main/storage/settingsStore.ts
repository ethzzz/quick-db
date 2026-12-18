import { app } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import type { AppSettings } from '@shared/types';

const SETTINGS_FILE = 'settings.json';

const DEFAULT_SETTINGS: AppSettings = {
  themeMode: 'system',
  defaultPageSize: 20,
  redisKeySeparator: ':',
  redisTreeView: true,
};

function getSettingsPath(): string {
  return path.join(app.getPath('userData'), SETTINGS_FILE);
}

export class SettingsStore {
  get(): AppSettings {
    const filePath = getSettingsPath();
    if (!fs.existsSync(filePath)) return { ...DEFAULT_SETTINGS };
    try {
      const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
      return {
        ...DEFAULT_SETTINGS,
        ...(parsed && typeof parsed === 'object' ? parsed : {}),
      };
    } catch {
      return { ...DEFAULT_SETTINGS };
    }
  }

  save(patch: Partial<AppSettings>): AppSettings {
    const next: AppSettings = {
      ...this.get(),
      ...patch,
    };
    const filePath = getSettingsPath();
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(filePath, JSON.stringify(next, null, 2), 'utf8');
    return next;
  }
}

export const settingsStore = new SettingsStore();
