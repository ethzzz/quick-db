# Changelog

All notable changes to **QuickDB** will be documented in this file.

## [1.2.0] - 2026-12-18

### Added
- **深色 / 浅色 / 跟随系统主题切换**：支持全局暗黑模式与顶栏一键切换。
- **统一偏好设置中心 (`Ctrl+,`)**：支持主题设置、MySQL 默认分页数、Redis 树形分隔符、打开本地配置目录。
- **连接配置备份与克隆**：支持导出连接 JSON（默认脱敏不含密码，可选含密码）、导入去重恢复以及一键克隆已有连接。
- **生产环境高危二次确认护栏**：在 `prod` 环境执行 `DROP / TRUNCATE / DELETE / FLUSHDB` 等高危操作时，需手动输入确认词解锁提交。
- **MySQL 数据一键导出**：数据浏览页支持直接导出当前页为 CSV（UTF-8 BOM，Excel 打开无乱码）、JSON 或标准 `INSERT INTO` SQL 文件。
- **操作历史一键回填执行**：历史日志支持点击按钮直接回填到 MySQL SQL 控制台或 Redis 命令控制台。
- **Redis Key 前缀树形折叠**：侧边栏支持按分隔符（默认 `:`）将 Key 聚合为可折叠目录树，支持树形/平铺随时切换。
- **全局异常防白屏保护与崩溃日志**：新增 React `ErrorBoundary` 与主进程未捕获异常落盘（`crash.log`）。
- **开源发布工程化**：接入 `electron-updater` 自动更新检查、GitHub Actions 自动构建与发版工作流、MIT License。

## [1.1.0] - 2026-12-18

### Added
- **Redis 全功能支持**：逻辑库切换（`INFO keyspace` 实时 Key 计数）、`SCAN + Pipeline` 扫描、五大数据类型（`String / Hash / List / Set / ZSet`）表单编辑、JSON 一键格式化、TTL 快捷修改、批量造测试 Key（支持随机 TTL 防雪崩）与 Redis 命令控制台。
- **Windows 正式打包与自定义图标**：透明圆角多分辨率 `icon.ico`、中文 NSIS 安装向导与便携版单文件 `.exe`。
- **MySQL 8 连接增强**：新增 `allowPublicKeyRetrieval` 独立开关。

## [1.0.0] - 2026-12-18

### Added
- **MySQL 点选表单工作台**：多环境连接管理（Windows DPAPI 密码加密）、可视化建表/改表设计器（模板 + `ALTER TABLE` 差异计算）、智能批量造测试数据（单事务分批写入）、表单化数据 CRUD、SQL 控制台与操作审计日志。
