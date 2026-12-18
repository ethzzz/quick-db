import { app } from 'electron';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { OperationLog } from '@shared/types';

const HISTORY_FILE = 'operation-history.json';
const MAX_LOGS = 500;

function getHistoryPath(): string {
  return path.join(app.getPath('userData'), HISTORY_FILE);
}

export class HistoryStore {
  private readAll(): OperationLog[] {
    const filePath = getHistoryPath();
    if (!fs.existsSync(filePath)) return [];
    try {
      const content = fs.readFileSync(filePath, 'utf8');
      const parsed = JSON.parse(content);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  private writeAll(logs: OperationLog[]): void {
    const filePath = getHistoryPath();
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(filePath, JSON.stringify(logs.slice(0, MAX_LOGS), null, 2), 'utf8');
  }

  list(limit = 200): OperationLog[] {
    return this.readAll().slice(0, limit);
  }

  append(entry: Omit<OperationLog, 'id' | 'timestamp'>): OperationLog {
    const full: OperationLog = {
      id: crypto.randomUUID(),
      timestamp: new Date().toISOString(),
      ...entry,
    };
    const logs = this.readAll();
    logs.unshift(full);
    this.writeAll(logs);
    return full;
  }

  clear(): void {
    this.writeAll([]);
  }
}

export const historyStore = new HistoryStore();
