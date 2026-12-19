import fs from 'node:fs';
import net from 'node:net';
import { Client as SshClient, type ConnectConfig } from 'ssh2';
import type { SshConfig } from '@shared/types';

export interface ActiveTunnel {
  localHost: string;
  localPort: number;
  close: () => Promise<void>;
}

interface CachedTunnelEntry {
  fingerprint: string;
  tunnel: ActiveTunnel;
  alive: boolean;
}

function buildSshFingerprint(ssh: SshConfig, targetHost: string, targetPort: number): string {
  return JSON.stringify([
    ssh.host,
    ssh.port,
    ssh.username,
    ssh.authType,
    ssh.password ?? '',
    ssh.privateKeyPath ?? '',
    ssh.privateKey ?? '',
    ssh.passphrase ?? '',
    targetHost,
    targetPort,
  ]);
}

function buildSshConnectConfig(ssh: SshConfig): ConnectConfig {
  const host = ssh.host?.trim();
  const username = ssh.username?.trim();
  if (!host) throw new Error('SSH 跳板机主机地址不能为空');
  if (!username) throw new Error('SSH 用户名不能为空');

  const cfg: ConnectConfig = {
    host,
    port: Number(ssh.port) || 22,
    username,
    readyTimeout: 12000,
    keepaliveInterval: 15000,
    keepaliveCountMax: 3,
  };

  if (ssh.authType === 'privateKey') {
    if (ssh.privateKey?.trim()) {
      cfg.privateKey = ssh.privateKey.trim();
    } else if (ssh.privateKeyPath?.trim()) {
      if (!fs.existsSync(ssh.privateKeyPath.trim())) {
        throw new Error(`找不到 SSH 私钥文件：${ssh.privateKeyPath}`);
      }
      cfg.privateKey = fs.readFileSync(ssh.privateKeyPath.trim());
    } else {
      throw new Error('请选择 SSH 私钥文件或粘贴私钥内容');
    }
    if (ssh.passphrase) {
      cfg.passphrase = ssh.passphrase;
    }
  } else {
    cfg.password = ssh.password ?? '';
  }

  return cfg;
}

export class SshTunnelManager {
  private readonly tunnels = new Map<string, CachedTunnelEntry>();

  async openTemporaryTunnel(
    ssh: SshConfig,
    targetHost: string,
    targetPort: number,
    onDisconnect?: () => void
  ): Promise<ActiveTunnel> {
    const connectCfg = buildSshConnectConfig(ssh);
    const sshClient = new SshClient();

    await new Promise<void>((resolve, reject) => {
      let settled = false;
      sshClient.once('ready', () => {
        if (!settled) {
          settled = true;
          resolve();
        }
      });
      sshClient.once('error', (err) => {
        if (!settled) {
          settled = true;
          reject(new Error(`SSH 隧道连接失败：${err.message}`));
        }
      });
      sshClient.once('end', () => {
        onDisconnect?.();
      });
      sshClient.once('close', () => {
        onDisconnect?.();
      });
      sshClient.connect(connectCfg);
    });

    const sockets = new Set<net.Socket>();
    const server = net.createServer((localSocket) => {
      sockets.add(localSocket);
      localSocket.on('close', () => sockets.delete(localSocket));
      localSocket.on('error', () => {
        localSocket.destroy();
      });

      sshClient.forwardOut(
        localSocket.remoteAddress || '127.0.0.1',
        localSocket.remotePort || 0,
        targetHost,
        targetPort,
        (err, stream) => {
          if (err) {
            localSocket.destroy();
            return;
          }
          localSocket.pipe(stream).pipe(localSocket);
          stream.on('error', () => localSocket.destroy());
          localSocket.on('close', () => stream.end());
          stream.on('close', () => localSocket.destroy());
        }
      );
    });

    const localPort = await new Promise<number>((resolve, reject) => {
      server.once('error', (err) => {
        sshClient.end();
        reject(new Error(`本地 SSH 端口转发监听失败：${err.message}`));
      });
      server.listen(0, '127.0.0.1', () => {
        const addr = server.address();
        if (!addr || typeof addr === 'string') {
          sshClient.end();
          reject(new Error('无法获取本地 SSH 转发端口'));
          return;
        }
        resolve(addr.port);
      });
    });

    let closed = false;
    const close = async () => {
      if (closed) return;
      closed = true;
      for (const s of sockets) {
        s.destroy();
      }
      sockets.clear();
      await new Promise<void>((resolve) => {
        server.close(() => resolve());
      });
      sshClient.end();
    };

    return {
      localHost: '127.0.0.1',
      localPort,
      close,
    };
  }

  async resolveEndpoint(
    connectionId: string,
    host: string,
    port: number,
    ssh?: SshConfig
  ): Promise<{ host: string; port: number }> {
    if (!ssh?.enabled) {
      await this.closeTunnel(connectionId);
      return { host, port };
    }

    const fp = buildSshFingerprint(ssh, host, port);
    const existing = this.tunnels.get(connectionId);
    if (existing && existing.alive && existing.fingerprint === fp) {
      return { host: existing.tunnel.localHost, port: existing.tunnel.localPort };
    }

    if (existing) {
      await existing.tunnel.close().catch(() => {});
      this.tunnels.delete(connectionId);
    }

    const entry: CachedTunnelEntry = {
      fingerprint: fp,
      alive: true,
      tunnel: null as unknown as ActiveTunnel,
    };

    const tunnel = await this.openTemporaryTunnel(ssh, host, port, () => {
      entry.alive = false;
      if (this.tunnels.get(connectionId) === entry) {
        this.tunnels.delete(connectionId);
      }
      void tunnel.close().catch(() => {});
    });

    entry.tunnel = tunnel;
    this.tunnels.set(connectionId, entry);
    return { host: tunnel.localHost, port: tunnel.localPort };
  }

  async closeTunnel(connectionId: string): Promise<void> {
    const existing = this.tunnels.get(connectionId);
    if (existing) {
      this.tunnels.delete(connectionId);
      existing.alive = false;
      await existing.tunnel.close().catch(() => {});
    }
  }

  async closeAll(): Promise<void> {
    const entries = Array.from(this.tunnels.values());
    this.tunnels.clear();
    await Promise.all(entries.map((e) => e.tunnel.close().catch(() => {})));
  }
}

export const sshTunnelManager = new SshTunnelManager();
