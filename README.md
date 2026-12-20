# QuickDB

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Platform: Windows x64](https://img.shields.io/badge/Platform-Windows%2010%2F11%20x64-0078D6.svg)](#安装与使用)
[![MySQL](https://img.shields.io/badge/MySQL-5.7%20%2F%208.0-4479A1.svg)](#核心特性)
[![PostgreSQL](https://img.shields.io/badge/PostgreSQL-12%20~%2017-336791.svg)](#核心特性)
[![SQLite](https://img.shields.io/badge/SQLite-3.x%20Local-003B57.svg)](#核心特性)
[![Redis](https://img.shields.io/badge/Redis-5%20%2F%206%20%2F%207-DC382D.svg)](#核心特性)

**QuickDB** 是一款面向后端开发者的开源 Windows 桌面端**点选表单式**多数据源快捷工作台（Electron + React + TypeScript + Ant Design 5），统一支持 **MySQL / PostgreSQL / SQLite / Redis** 以及通用 **SSH 隧道跳板机**连接。
告别手写繁琐 DDL、Navicat 多层弹窗与命令行造数：所有建表、改表、批量造测试数据、跨库对比同步与增删改查均可**点点点表单提交**，提交前实时预览完整 SQL / Redis 命令与回滚参考。

---

## 核心特性

### 1. 四大引擎直连与安全护栏
- **MySQL / PostgreSQL / SQLite / Redis 统一支持**：基于 `DataSourceAdapter + AdapterRegistry` 扩展架构；SQLite 直连本地 `.db / .sqlite` 文件且零额外服务依赖。
- **通用 SSH 隧道跳板机**：内置纯 JS `ssh2` 本地加密端口转发（密码 / 私钥 + Passphrase），MySQL / PostgreSQL / Redis 均可一键穿透内网跳板机。
- **多环境标识与生产防误操作**：支持 `local / dev / test / staging / prod` 标签；在 `prod` 环境执行 `DROP / TRUNCATE / DELETE / FLUSHDB`、表结构同步或恢复脚本等高危操作时，强制要求输入确认词解锁提交。
- **100% 本地安全加密与迁移**：所有数据库密码与 SSH 凭证通过 Windows 系统级 DPAPI（Electron `safeStorage`）加密落盘，**零遥测、零云端上传**；支持一键克隆连接及脱敏 JSON 导入导出。

### 2. 关系型数据库表单化开发与架构治理（MySQL / PostgreSQL / SQLite）
- **点选建表 / 改表 & JSON 反推建表**：内置用户/订单/字典表模板及各引擎专属字段预设，支持粘贴接口 JSON 自动按当前引擎反推字段，并一键生成 **TypeScript / Go / Java / Python** 实体代码；SQLite 修改已有列结构时自动生成安全的事务级重建迁移脚本。
- **跨环境表结构对比与一键同步（Schema Diff）**：对比源库与目标库（支持跨环境 `dev → prod` 及跨 `.db` 文件）的字段与索引差异，支持按表/字段搜索过滤，一键生成同步 SQL、导出 `.sql` 审批脚本或直接预览执行。
- **数据字典文档 & SQL 备份恢复闭环**：一键导出排版精美的 **Markdown / 单文件交互式 HTML 数据字典**，支持整表/整库 `.sql` 备份导出，并可在 SQL 控制台直接导入本地 `.sql` 脚本完成恢复闭环。
- **可视化可拖拽 ER 关系图**：自动读取数据库**真实外键约束（绿色实线）**并结合 **`*_id` 命名推断（蓝色虚线）**去重绘制，支持平移缩放、自由拖动排布、模式切换、双击直达设计器与导出高清 `.svg` 架构图。
- **智能批量造数 & 极致数据编辑**：按字段名和类型自动推断造数规则（单事务分批写入）；表格支持**单元格双击原地编辑**（`ENUM / BOOLEAN` 自动下拉、防误丢保护）、**单元格右键快捷菜单**（复制值/整行 JSON/设为 `NULL`）、**勾选多行批量改列值**、JSON/CSV 批量导入导出与抽屉表单 CRUD。

### 3. Redis 可视化缓存工作台
- **实时监控仪表盘**：展示服务端版本、运行时长、已用/峰值内存、QPS、客户端连接数与缓存命中率，支持每 5 秒自动刷新。
- **逻辑库统计与前缀树形批处理**：自动读取 `INFO keyspace` 展示各 DB Key 数量，侧边栏支持按分隔符（默认 `:`）将 Key 树形分组折叠，前缀目录右键支持按前缀一键批量删除或批量设置 TTL。
- **五大数据类型表单编辑与集合搜索**：支持 `STRING`（JSON 格式化/压缩）、`HASH`、`LIST`、`SET`、`ZSET` 图形化编辑、集合内部实时搜索、重命名与快捷 TTL 设置。
- **智能批量造测试 Key & 命令控制台**：支持 5 种类型、递增序号/UUID 命名与防雪崩随机 TTL 抖动区间，通过 Pipeline 高速写入；内置支持引号解析的 Redis 命令控制台。

### 4. 现代化桌面体验
- **IDE 级多标签页与 `Ctrl+K` 全局快搜**：支持并行打开多张数据表/多个 Redis Key，`Ctrl+K` 一键模糊跳转表、Key、连接、收藏命令与快捷动作。
- **浅色 / 深色 / 跟随系统主题**：启动阶段自动匹配深浅色窗口背景消除白屏闪屏；支持 `Ctrl+N` 新建连接、`Ctrl+,` 偏好设置、`Ctrl+Enter` 执行语句。
- **操作审计日志与自动更新**：自动记录最近 500 条执行历史并支持一键回填控制台；集成 `electron-updater` 与 GitHub Releases 实现应用内检查更新与安装。

---

## 安装与使用

前往本仓库的 **Releases** 页面下载 Windows 版本（Windows 10 / 11 x64）：

- **`QuickDB-Setup-x.y.z-x64.exe`**：标准中文安装向导，启动更快且支持应用内自动更新，推荐日常使用。
- **`QuickDB-Portable-x.y.z-x64.exe`**：绿色免安装便携版，双击即用。

> **关于 Windows SmartScreen 提示**：开源免费版本暂未购买商业代码签名证书，首次双击可能弹出“Windows 已保护你的电脑”，点击「更多信息 → 仍要运行」即可，或自行克隆源码本地构建验证。

---

## 常见问题 (FAQ)

- **连接 MySQL 8 提示 `caching_sha2_password` / `allowPublicKeyRetrieval`？**
  在新建/编辑连接弹窗中，优先开启「启用 SSL / TLS」；若本地/内网 MySQL 未启用 TLS，打开「允许公钥获取 (`allowPublicKeyRetrieval`)」即可。
- **如何直接打开或新建本地 SQLite 数据库？**
  新建连接时选择「SQLite (本地文件)」，点击「选择文件」打开已有 `.db / .sqlite` 文件，或点击「新建 .db」一键初始化全新数据库文件，无需安装任何本地服务。
- **我的连接密码和历史记录存在哪里？**
  本地 `%APPDATA%\QuickDB\`（可在菜单「文件 → 打开本地配置目录」或设置中心一键打开），密码经 Windows DPAPI 加密，不会上传任何网络服务。

---

## 本地开发与开源发布

```powershell
# 安装依赖（需要 Node.js 22+ 与 pnpm 12）
pnpm install

# 启动桌面端开发模式（Vite 热更新 + Electron 窗口）
pnpm dev

# 运行类型检查与全部单元测试 / SQLite 集成测试
pnpm run typecheck
pnpm test

# 编译并打包 Windows 安装包与便携版（输出到 release/）
pnpm package:win
```

### 通过 GitHub Actions 自动发版

推送符合语义化规范的版本 Tag 即可触发 [.github/workflows/release.yml](.github/workflows/release.yml) 自动测试、打包、生成中文 Release Notes + `SHA256SUMS.txt` 并发布至 GitHub Releases：

```powershell
git tag -a v1.6.1 -m "Release QuickDB v1.6.1"
git push origin main v1.6.1
```

## License

[MIT](LICENSE)
