import { app, safeStorage } from 'electron';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { ConnectionInput, ConnectionProfile, SshConfig } from '@shared/types';

interface StoredSshConfig extends Omit<SshConfig, 'password' | 'passphrase'> {
  encryptedPassword?: string;
  passwordMode?: 'safeStorage' | 'plain';
  encryptedPassphrase?: string;
  passphraseMode?: 'safeStorage' | 'plain';
}

interface StoredConnection extends Omit<ConnectionProfile, 'password' | 'ssh'> {
  encryptedPassword: string;
  encryptionMode: 'safeStorage' | 'plain';
  ssh?: StoredSshConfig;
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

function decryptSecret(value?: string, mode: 'safeStorage' | 'plain' = 'plain'): string {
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

function encodeSsh(ssh?: SshConfig): StoredSshConfig | undefined {
  if (!ssh) return undefined;
  const pwdEnc = encryptSecret(ssh.password ?? '');
  const passEnc = encryptSecret(ssh.passphrase ?? '');
  return {
    enabled: Boolean(ssh.enabled),
    host: (ssh.host ?? '').trim(),
    port: Number(ssh.port) || 22,
    username: (ssh.username ?? '').trim(),
    authType: ssh.authType === 'privateKey' ? 'privateKey' : 'password',
    privateKeyPath: ssh.privateKeyPath?.trim() || undefined,
    privateKey: ssh.privateKey?.trim() || undefined,
    encryptedPassword: pwdEnc.value,
    passwordMode: pwdEnc.mode,
    encryptedPassphrase: passEnc.value,
    passphraseMode: passEnc.mode,
  };
}

function decodeSsh(stored?: StoredSshConfig): SshConfig | undefined {
  if (!stored) return undefined;
  return {
    enabled: Boolean(stored.enabled),
    host: stored.host ?? '',
    port: Number(stored.port) || 22,
    username: stored.username ?? '',
    authType: stored.authType === 'privateKey' ? 'privateKey' : 'password',
    password: decryptSecret(stored.encryptedPassword, stored.passwordMode),
    privateKeyPath: stored.privateKeyPath,
    privateKey: stored.privateKey,
    passphrase: decryptSecret(stored.encryptedPassphrase, stored.passphraseMode),
  };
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
    return this.readAllRaw().map(({ encryptedPassword, encryptionMode, ssh, ...rest }) => ({
      ...rest,
      password: decryptSecret(encryptedPassword, encryptionMode),
      ssh: decodeSsh(ssh),
    }));
  }

  getById(id: string): ConnectionProfile | undefined {
    return this.list().find((item) => item.id === id);
  }

  save(input: ConnectionInput): ConnectionProfile {
    const all = this.readAllRaw();
    const now = new Date().toISOString();
    const enc = encryptSecret(input.password ?? '');
    const encodedSsh = encodeSsh(input.ssh);

    if (input.id) {
      const idx = all.findIndex((c) => c.id === input.id);
      if (idx >= 0) {
        const updated: StoredConnection = {
          ...all[idx],
          name: input.name.trim(),
          type: input.type,
          env: input.env,
          host: (input.host ?? '').trim(),
          port: Number(input.port ?? 0),
          username: (input.username ?? '').trim(),
          database: input.database?.trim() || undefined,
          filePath: input.filePath?.trim() || undefined,
          charset: input.charset || (input.type === 'sqlite' ? 'UTF-8' : 'utf8mb4'),
          ssl: Boolean(input.ssl),
          allowPublicKeyRetrieval: Boolean(input.allowPublicKeyRetrieval),
          connectTimeout: input.connectTimeout ?? 8000,
          redisDb: input.redisDb,
          ssh: encodedSsh,
          encryptedPassword: enc.value,
          encryptionMode: enc.mode,
          updatedAt: now,
        };
        all[idx] = updated;
        this.writeAllRaw(all);
        const { encryptedPassword: _e, encryptionMode: _m, ssh: _s, ...rest } = updated;
        return { ...rest, password: input.password ?? '', ssh: input.ssh };
      }
    }

    const created: StoredConnection = {
      id: crypto.randomUUID(),
      name: input.name.trim(),
      type: input.type,
      env: input.env,
      host: (input.host ?? '').trim(),
      port: Number(input.port ?? 0),
      username: (input.username ?? '').trim(),
      database: input.database?.trim() || undefined,
      filePath: input.filePath?.trim() || undefined,
      charset: input.charset || (input.type === 'sqlite' ? 'UTF-8' : 'utf8mb4'),
      ssl: Boolean(input.ssl),
      allowPublicKeyRetrieval: Boolean(input.allowPublicKeyRetrieval),
      connectTimeout: input.connectTimeout ?? 8000,
      redisDb: input.redisDb,
      ssh: encodedSsh,
      encryptedPassword: enc.value,
      encryptionMode: enc.mode,
      createdAt: now,
      updatedAt: now,
    };

    all.unshift(created);
    this.writeAllRaw(all);
    const { encryptedPassword: _e, encryptionMode: _m, ssh: _s, ...rest } = created;
    return { ...rest, password: input.password ?? '', ssh: input.ssh };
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
      filePath: existing.filePath,
      charset: existing.charset,
      ssl: existing.ssl,
      allowPublicKeyRetrieval: existing.allowPublicKeyRetrieval,
      connectTimeout: existing.connectTimeout,
      redisDb: existing.redisDb,
      ssh: existing.ssh ? { ...existing.ssh } : undefined,
    });
  }
}

export const connectionStore = new ConnectionStore();
