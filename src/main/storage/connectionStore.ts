import { app, safeStorage } from 'electron';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { ConnectionInput, ConnectionProfile } from '@shared/types';

interface StoredConnection extends Omit<ConnectionProfile, 'password'> {
  encryptedPassword: string;
  encryptionMode: 'safeStorage' | 'plain';
}

const CONNECTIONS_FILE = 'connections.json';

function getStorePath(): string {
  return path.join(app.getPath('userData'), CONNECTIONS_FILE);
}

function encryptSecret(plain: string): { value: string; mode: 'safeStorage' | 'plain' } {
  if (!plain) return { value: '', mode: 'plain' };
  try {
    if (safeStorage.isEncryptionAvailable()) {
      return {
        value: safeStorage.encryptString(plain).toString('base64'),
        mode: 'safeStorage',
      };
    }
  } catch {
    // fallback to plain encoding if OS keyring is unavailable
  }
  return {
    value: Buffer.from(plain, 'utf8').toString('base64'),
    mode: 'plain',
  };
}

function decryptSecret(value: string, mode: 'safeStorage' | 'plain'): string {
  if (!value) return '';
  try {
    if (mode === 'safeStorage' && safeStorage.isEncryptionAvailable()) {
      return safeStorage.decryptString(Buffer.from(value, 'base64'));
    }
    return Buffer.from(value, 'base64').toString('utf8');
  } catch {
    return '';
  }
}

export class ConnectionStore {
  private readAllRaw(): StoredConnection[] {
    const filePath = getStorePath();
    if (!fs.existsSync(filePath)) return [];
    try {
      const content = fs.readFileSync(filePath, 'utf8');
      const parsed = JSON.parse(content);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  private writeAllRaw(items: StoredConnection[]): void {
    const filePath = getStorePath();
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    fs.writeFileSync(filePath, JSON.stringify(items, null, 2), 'utf8');
  }

  list(): ConnectionProfile[] {
    return this.readAllRaw().map(({ encryptedPassword, encryptionMode, ...rest }) => ({
      ...rest,
      password: decryptSecret(encryptedPassword, encryptionMode),
    }));
  }

  getById(id: string): ConnectionProfile | undefined {
    return this.list().find((item) => item.id === id);
  }

  save(input: ConnectionInput): ConnectionProfile {
    const all = this.readAllRaw();
    const now = new Date().toISOString();
    const enc = encryptSecret(input.password ?? '');

    if (input.id) {
      const idx = all.findIndex((c) => c.id === input.id);
      if (idx >= 0) {
        const updated: StoredConnection = {
          ...all[idx],
          name: input.name.trim(),
          type: input.type,
          env: input.env,
          host: input.host.trim(),
          port: Number(input.port),
          username: input.username.trim(),
          database: input.database?.trim() || undefined,
          charset: input.charset || 'utf8mb4',
          ssl: Boolean(input.ssl),
          allowPublicKeyRetrieval: Boolean(input.allowPublicKeyRetrieval),
          connectTimeout: input.connectTimeout ?? 8000,
          redisDb: input.redisDb,
          encryptedPassword: enc.value,
          encryptionMode: enc.mode,
          updatedAt: now,
        };
        all[idx] = updated;
        this.writeAllRaw(all);
        const { encryptedPassword: _e, encryptionMode: _m, ...rest } = updated;
        return { ...rest, password: input.password ?? '' };
      }
    }

    const created: StoredConnection = {
      id: crypto.randomUUID(),
      name: input.name.trim(),
      type: input.type,
      env: input.env,
      host: input.host.trim(),
      port: Number(input.port),
      username: input.username.trim(),
      database: input.database?.trim() || undefined,
      charset: input.charset || 'utf8mb4',
      ssl: Boolean(input.ssl),
      allowPublicKeyRetrieval: Boolean(input.allowPublicKeyRetrieval),
      connectTimeout: input.connectTimeout ?? 8000,
      redisDb: input.redisDb,
      encryptedPassword: enc.value,
      encryptionMode: enc.mode,
      createdAt: now,
      updatedAt: now,
    };

    all.unshift(created);
    this.writeAllRaw(all);
    const { encryptedPassword: _e, encryptionMode: _m, ...rest } = created;
    return { ...rest, password: input.password ?? '' };
  }

  delete(id: string): void {
    const filtered = this.readAllRaw().filter((c) => c.id !== id);
    this.writeAllRaw(filtered);
  }

  clone(id: string): ConnectionProfile {
    const existing = this.getById(id);
    if (!existing) {
      throw new Error('找不到要复制的连接配置');
    }
    return this.save({
      name: `${existing.name} (副本)`,
      type: existing.type,
      env: existing.env,
      host: existing.host,
      port: existing.port,
      username: existing.username,
      password: existing.password,
      database: existing.database,
      charset: existing.charset,
      ssl: existing.ssl,
      allowPublicKeyRetrieval: existing.allowPublicKeyRetrieval,
      connectTimeout: existing.connectTimeout,
      redisDb: existing.redisDb,
    });
  }
}

export const connectionStore = new ConnectionStore();
