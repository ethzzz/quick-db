# QuickDB

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Platform: Windows x64](https://img.shields.io/badge/Platform-Windows%2010%2F11%20x64-0078D6.svg)](#安装与使用)
[![MySQL](https://img.shields.io/badge/MySQL-5.7%20%2F%208.0-4479A1.svg)](#核心特性)
[![PostgreSQL](https://img.shields.io/badge/PostgreSQL-12%20~%2017-336791.svg)](#核心特性)
[![Redis](https://img.shields.io/badge/Redis-5%20%2F%206%20%2F%207-DC382D.svg)](#核心特性)

**QuickDB** 是一款面向后端开发者的开源 Windows 桌面端**点选表单式**多数据源快捷工作台（Electron + React + TypeScript + Ant Design 5），完整支持 **MySQL / PostgreSQL / Redis** 与 **SSH 隧道跳板机**连接。
告别手写繁琐 DDL、Navicat 多层弹窗与命令行造数：所有建表、改表、批量造测试数据与增删改查均可**点点点表单提交**，提交前实时预览完整 SQL / Redis 命令与回滚参考。

---

## 核心特性

### 1. 多数据源连接与安全护栏
- **MySQL + Redis 双引擎完整支持**（基于 `DataSourceAdapter + AdapterRegistry` 扩展架构）。
- **多环境标识与生产防误操作**：支持 `local / dev / test / staging / prod` 标签；在 `prod` 环境执行 `DROP / TRUNCATE / DELETE / FLUSHDB` 等破坏性操作时，强制要求输入确认词解锁提交。
- **100% 本地安全加密**：密码通过 Windows 系统级 DPAPI（Electron `safeStorage`）加密落盘，**零遥测、零云端上传**。
- **连接配置克隆与导入/导出**：支持一键克隆已有连接，以及导出脱敏 JSON 配置文件方便换机迁移。

### 2. MySQL / PostgreSQL 表单化开发与架构工具
- **点选建表 / 改表 & JSON 反推建表**：内置用户/订单/字典表模板及 PG 原生预设（`BIGSERIAL / UUID / TIMESTAMPTZ / JSONB`），支持粘贴接口 JSON 自动反推字段、一键生成 **TypeScript / Go / Java / Python** 实体代码。
- **跨环境表结构对比与一键同步（Schema Diff）**：对比源库与目标库（支持跨环境 `dev → prod`）的字段与索引差异，一键生成 `CREATE / ALTER TABLE` 同步脚本与回滚参考。
- **数据字典文档 & SQL 备份导出**：一键导出排版精美的 **Markdown / 单文件交互式 HTML 数据字典**，以及整表/整库 `.sql` 结构与数据备份脚本。
- **可视化可拖拽 ER 关系图**：自动识别 `*_id` 关联，支持平移缩放、拖拽表节点、双击直达设计器与导出高清 `.svg` 架构图。
- **智能批量造数 & 极致数据编辑**：按字段名和类型自动造数（单事务分批写入）；支持表格**单元格双击原地编辑**、**勾选多行批量改列值**、JSON/CSV 批量导入导出以及抽屉表单 CRUD。

### 3. Redis 可视化缓存工作台
- **逻辑库统计与前缀树形折叠**：自动读取 `INFO keyspace` 展示 `DB 0 ~ DB 15` Key 数量，侧边栏支持按分隔符（默认 `:`）将 Key 树形分组折叠，随时切换平铺/树形视图。
- **五大数据类型表单编辑**：支持 `STRING`（JSON 一键格式化/压缩）、`HASH`、`LIST`、`SET`、`ZSET` 图形化编辑、重命名与快捷 TTL 设置。
- **智能批量造测试 Key**：支持 5 种类型、递增序号/UUID 命名、防雪崩随机 TTL 抖动区间，通过 Pipeline 高速写入。
- **Redis 命令控制台**：支持引号参数解析、快捷指令与格式化输出。

### 4. 现代化桌面体验
- **浅色 / 深色 / 跟随系统主题**，顶栏一键切换；全局快捷键支持（`Ctrl+N` 新建连接、`Ctrl+,` 打开偏好设置、`Ctrl+Enter` 执行控制台语句）。
- **操作审计日志与一键回填**：自动记录最近 500 条执行历史，支持复制或一键回填到控制台再次执行。
- **自动更新支持**：集成 `electron-updater`，配合 GitHub Releases 实现应用内一键检查更新与安装。

---

## 安装与使用

前往本仓库的 **Releases** 页面下载 Windows 版本（Windows 10 / 11 x64）：

- **`QuickDB-Setup-x.y.z-x64.exe`**：标准中文安装向导，启动更快，推荐日常使用。
- **`QuickDB-Portable-x.y.z-x64.exe`**：绿色免安装便携版，双击即用。

> **关于 Windows SmartScreen 提示**：开源免费版本暂未购买商业代码签名证书，首次双击可能弹出“Windows 已保护你的电脑”，点击「更多信息 → 仍要运行」即可，或自行克隆源码本地构建验证。

---

## 常见问题 (FAQ)

- **连接 MySQL 8 提示 `caching_sha2_password` / `allowPublicKeyRetrieval`？**
  在新建/编辑连接弹窗中，优先开启「启用 SSL / TLS」；若本地/内网 MySQL 未启用 TLS，打开「允许公钥获取 (`allowPublicKeyRetrieval`)」即可。
- **我的连接密码和历史记录存在哪里？**
  本地 `%APPDATA%\QuickDB\`（可在菜单「文件 → 打开本地配置目录」或设置中心一键打开），不会上传任何网络服务。

---

## 本地开发与开源发布

```powershell
# 安装依赖
pnpm install

# 启动桌面端开发模式（Vite 热更新 + Electron 窗口）
pnpm dev

# 运行类型检查与全部单元测试
pnpm run typecheck
pnpm test

# 编译并打包 Windows 安装包与便携版（输出到 release/）
pnpm package:win
```

### 通过 GitHub Actions 自动发版

推送版本 Tag 即可触发 [.github/workflows/release.yml](.github/workflows/release.yml) 自动测试、构建并上传安装包到 GitHub Releases：

```powershell
git tag v1.2.0
git push origin v1.2.0
```

## License

[MIT](LICENSE)
