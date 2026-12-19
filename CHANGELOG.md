# Changelog

All notable changes to **QuickDB** will be documented in this file.

## [1.4.0] - 2026-12-19

### Added
- **SSH 隧道连接支持（MySQL / PostgreSQL / Redis 通用）**：支持通过跳板机建立本地加密端口转发，提供**密码认证**与**私钥文件 + Passphrase 认证**两种方式，SSH 密码与私钥口令同样使用 Windows DPAPI 加密保存。
- **PostgreSQL 数据源全功能支持**：基于 `pg` 驱动实现独立 `PostgresAdapter`，支持可视化建表/改表（自动生成 `BIGSERIAL`、`COMMENT ON`、`CREATE INDEX`、PG `ALTER TABLE` 差异）、智能批量造测试数据（支持 `UUID`、`JSONB`、`BOOLEAN`、`TIMESTAMPTZ`）、表单化 CRUD（无主键表自动通过 `ctid` 精准修改/删除）、JSON/CSV 批量导入导出、实体代码生成与 SQL 控制台。
- **PostgreSQL 专属字段模板**：内置 `BIGSERIAL` 主键、`UUID` 主键（`gen_random_uuid()`）、`TIMESTAMPTZ` 时间戳、`JSONB` 扩展属性等一键字段预设。

## [1.3.0] - 2026-12-18

### Added
- **粘贴 JSON 自动反推 MySQL 建表**：在表设计器中一键粘贴接口 JSON 样例，自动驼峰转下划线并推断字段类型、金额精度、日期时间与嵌套 JSON。
- **表结构一键生成多语言实体代码**：支持生成 TypeScript Interface、Go Struct（含 `json/db/gorm` 标签）、Java POJO（Lombok `@Data`）和 Python Pydantic v2 模型，支持一键复制或下载源码文件。
- **JSON / CSV 批量事务导入 MySQL**：支持上传本地文件或粘贴文本、自动列映射与预览、分批事务写入（失败自动回滚）。
- **MySQL 快速复制表 & 字段搜索**：右键一键复制表结构（`LIKE`）或复制表结构+数据；表设计器支持按字段名/注释搜索过滤。
- **Redis 服务实时监控仪表盘**：展示版本、运行时长、已用/峰值内存、QPS、客户端连接数、缓存命中率进度条与各 DB Key 分布，支持每 5 秒自动刷新。
- **Redis 前缀目录批处理 & 集合内部搜索**：前缀文件夹右键支持按前缀一键批量删除或批量设置 TTL（带生产环境二次确认）；Hash/List/Set/ZSet 支持内部实时搜索过滤。
- **IDE 级多标签页工作区 & `Ctrl+K` 快捷命令面板**：支持同时打开多张 MySQL 表或多个 Redis Key 自由切换；`Ctrl+K` 模糊快搜跳转表、Key、连接、收藏命令与快捷操作。
- **SQL / Redis 常用命令收藏夹**：内置常用排查语句模板，支持自定义保存、检索与一键填入控制台。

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
