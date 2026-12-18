import type { IpcResponse, QuickDbApi } from '@shared/types';

export function getApi(): QuickDbApi {
  if (!window.quickDb) {
    throw new Error('QuickDB 桌面端 IPC 接口未加载，请通过 Electron 客户端运行');
  }
  return window.quickDb;
}

export async function unwrap<T>(promise: Promise<IpcResponse<T>>): Promise<T> {
  const res = await promise;
  if (!res.success) {
    throw new Error(res.error || '操作执行失败');
  }
  return res.data as T;
}
