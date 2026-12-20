# Changelog

All notable changes to **QuickDB** will be documented in this file.

## [1.6.1] - 2026-12-20

本小版本聚焦**现有功能的细节打磨、边界修复与文档同步**，进一步提升多引擎日常使用的顺滑度与可靠性。

### Fixed
- **修复「JSON 反推建表」在 PostgreSQL / SQLite 下仍生成 MySQL 类型的问题**：现根据当前连接方言自动适配原生类型（PostgreSQL 自动映射为 `BIGSERIAL / BOOLEAN / NUMERIC / TIMESTAMPTZ / JSONB`；SQLite 自动映射为 `INTEGER / NUMERIC / TEXT / JSON`），并清除无符号与 `ON UPDATE` 等 MySQL 专属标记。
- **修复切换不同引擎连接时 SQL 控制台默认语句与 Schema Diff 目标库残留问题**：切换连接时若未输入自定义 SQL，自动切换为对应引擎的示例语句；Schema Diff 切换连接时清空旧目标库与筛选状态，SQLite 跨文件对比自动选中 `main` 库。
- **修复深色模式下启动窗口短暂白屏闪烁问题**：主进程创建 `BrowserWindow` 时自动读取当前深浅色主题设置并匹配原生初始背景色（`#0b1120` / `#f4f6fa`）。

### Changed
- **数据浏览新增未提交原地编辑防丢保护**：当表格中存在尚未提交的双击原地修改时，点击翻页、排序或刷新前将弹出确认提示，避免误操作丢失暂存修改。
- **生产环境高危二次确认弹窗支持回车提交**：在 `SqlPreviewModal` 输入完整确认词后可直接按 `Enter` 执行，减少鼠标切换。
- **全端文案与仓库首页文档同步**：更新欢迎页、表设计器空态、设置中心（修复旧版号回退值与分页标签）、「关于 QuickDB」弹窗以及 [README.md](README.md)，完整覆盖 MySQL / PostgreSQL / SQLite / Redis 四大引擎与核心特性。

## [1.6.0] - 2026-12-20

**中版本重磅升级**：正式新增 **SQLite 本地数据库全功能支持**！基于 Electron 内置 `node:sqlite` 原生引擎实现零额外安装包体积、零服务部署、开箱即用，完整打通 QuickDB 全部可视化建表、造数、表单增删改查、ER 关系图、跨库对比与数据字典能力。

### Added
- **SQLite 本地数据库适配器（`SqliteAdapter`）**：基于 Node/Electron 内置 `node:sqlite`（`DatabaseSync`）实现，支持直连任意本地 `.db` / `.sqlite` / `.sqlite3` 文件或一键新建空 `.db` 文件，内置 `PRAGMA foreign_keys = ON`、`PRAGMA busy_timeout` 与多语句事务执行。
- **SQLite 完整 SQL 方言引擎与事务级安全改表**：支持双引号标识符、`INTEGER PRIMARY KEY AUTOINCREMENT` 内联主键语法、无主键表 `rowid` 精准行级修改/删除；在表设计器修改已有列类型/可空/默认值/主键时，自动生成 SQLite 事务级安全重建表迁移脚本（`PRAGMA foreign_keys=OFF → BEGIN → 重建拷贝 → 恢复索引 → COMMIT`）并支持预览执行。
- **SQLite 专属建表预设、快捷片段与真实外键 ER 图**：新增 SQLite 常用数据类型分组与一键字段预设（自增主键、时间戳、软删除、状态备注、JSON 扩展），自动解析 `PRAGMA foreign_key_list` 在 ER 图中以绿色实线绘制真实外键，并在 SQL 控制台与收藏夹内置 SQLite 常用诊断语句。
- **SQLite 全工作台无缝复用**：完整支持点选建表/改表、内置模板自动转 SQLite 类型、JSON 反推建表、智能批量造数、表单 CRUD + 双击原地编辑 + 右键菜单 + 批量改列、JSON/CSV 批量导入导出、跨 SQLite 文件 Schema Diff、数据字典（MD/HTML）、SQL 备份恢复以及 4 语言实体代码生成。

### Changed
- **连接配置管理升级**：新建/编辑连接弹窗新增「SQLite (本地文件)」模式，提供「选择文件」与「新建 .db」双原生文件对话框按钮，并支持导出/导入包含 SQLite 路径的连接配置 JSON。
- **多引擎统一判断重构**：抽象 `isRelationalType` / `toSqlDialect` 公共工具函数，统一侧边栏、顶栏面包屑、历史回填与 `Ctrl+K` 快捷命令面板对 MySQL / PostgreSQL / SQLite / Redis 四大引擎的标识与路由。

### Fixed
- **修复 `Ctrl+K` 命令面板执行非 MySQL SQL 收藏片段的路由问题**：修正 PostgreSQL 与 SQLite 收藏语句点击后正确回填至 SQL 控制台而非 Redis 控制台。

## [1.5.1] - 2026-12-20

本小版本聚焦 **v1.5.0 核心特性的深度打磨与全链路闭环补强**，进一步完善 ER 真实外键识别、SQL 备份恢复闭环、表格右键快捷交互以及前端产物拆包性能。

### Added
- **ER 关系图支持识别数据库真实外键约束**：MySQL（`INFORMATION_SCHEMA.KEY_COLUMN_USAGE`）与 PostgreSQL（`pg_constraint`）现自动拉取真实外键元数据；画布与导出 `.svg` 均以**绿色实线**标示真实外键、**蓝色虚线**标示 `*_id` 命名推断关联，自动去重并提供「全部关联 / 仅真实外键 / 隐藏连线」切换与图例说明。
- **SQL 控制台导入本地 `.sql` 文件恢复闭环**：新增「导入 .sql 文件」按钮（原生文件选择 + 10MB 安全校验与 UTF-8 BOM 清理），载入备份脚本后可预览并一键恢复执行；面向 `prod` 生产环境执行恢复或写操作时自动触发二次确认护栏，审计日志新增「SQL 恢复」分类标签。
- **数据浏览单元格右键快捷菜单 & 类型感知原地编辑**：表格任意单元格支持右键一键「原地编辑」「设为 NULL」「撤销修改」「复制单元格内容」「复制整行为 JSON」或「在抽屉表单中编辑」；双击原地编辑及批量改列值弹窗针对 `ENUM` 与 `BOOLEAN` 列自动切换为下拉选择器（支持直接选 `NULL`）。
- **Schema Diff 差异搜索与审批脚本导出**：结构对比结果页新增表名/变更字段实时过滤搜索框，并支持一键「导出同步 .sql 脚本」落盘提交 DBA 审批。

### Changed
- **Vite 构建产物拆包优化**：在 `vite.config.ts` 中将 `react`/`zustand`、`@ant-design/icons`、`rc-*` 与 `antd` 拆分为独立 Vendor Chunk，消除单体超大构建产物告警并提升窗口首屏解析速度。
- **SQL 控制台多引擎文案与刷新联动完善**：更新 PostgreSQL / MySQL 提示文案，并在执行导入恢复脚本后自动联动刷新侧边栏表列表与数据视图。

## [1.5.0] - 2026-12-19

**旗舰级中版本升级**：面向 MySQL 与 PostgreSQL 双引擎一次性落地**跨环境表结构对比同步（Schema Diff）**、**数据字典文档 & SQL 备份脚本导出**、**可视化可拖拽 ER 关系图**以及**表格原地双击编辑 / 批量改列值**四大核心效率能力。

### Added
- **跨环境表结构对比与一键同步（Schema Diff）**：支持同连接跨库或跨环境（如 `dev → staging / prod`）整库结构对比，高亮展示缺失表、字段增删改明细与索引变更，一键生成并预览 `CREATE / ALTER TABLE` 同步 SQL 与回滚脚本（目标为 `prod` 时自动触发高危二次确认护栏）。
- **数据字典文档导出（Markdown / 独立交互 HTML）**：支持单表、多选或整库一键导出排版精美的 Markdown（适合 Git/Wiki）或单文件交互式 HTML 网页文档（内置左侧表目录、实时关键字搜索与打印样式），并支持一键复制 Markdown。
- **整表 / 整库 SQL 备份脚本导出（`.sql`）**：支持按需勾选 `DROP TABLE IF EXISTS`、建表结构 DDL 以及分批 `INSERT INTO` 表数据（可配置单表最大行数），原生保存为标准 MySQL / PostgreSQL 备份脚本。
- **可视化可拖拽 ER 关系图**：自动扫描整库表结构并基于 `*_id` 外键命名约定推断表间关联，支持画布拖拽平移、滚轮缩放、自由拖动表卡片排布、悬浮高亮关联线、双击表卡片直达设计器以及一键导出高清矢量 `.svg` 架构图。
- **数据浏览单元格双击原地编辑 & 勾选多行批量改列值**：双击表格内任意单元格即可原地修改并高亮暂存，支持一次提交多行多处改动；勾选多条记录后支持通过表单一键批量修改指定列值（含设为 `NULL` 与回滚参考 SQL）。

### Changed
- **工作区入口与快捷面板升级**：关系型工作区新增「结构对比与同步」「ER 关系图」独立标签页，顶栏、侧边栏数据库标题栏、表右键菜单及 `Ctrl+K` 全局快搜全面集成数据字典、SQL 备份与 ER 图直达入口。
- **原生文件保存与审计日志增强**：新增主进程原生文件保存对话接口，操作历史新增「结构同步」「SQL 备份」「批量改列」专属分类标签。

## [1.4.1] - 2026-12-19

本版本聚焦 **PostgreSQL 体验一致性、边界 Bug 修复与深色模式细节打磨**，进一步提升日常多引擎开发稳定性。

### Fixed
- **修复切换数据表时旧筛选条件导致的偶发报错**：重构 `DataBrowser` 切表状态重置流程，切换表时原子清空分页、排序与筛选条件，避免用上一张表的列名查询新表。
- **修复 PostgreSQL 实体代码生成类型映射**：补齐 `BIGSERIAL / SERIAL / SMALLSERIAL / BOOLEAN / TIMESTAMPTZ / JSONB / REAL / DOUBLE PRECISION` 在 TypeScript、Go、Java、Python 下的准确类型与依赖导入。
- **修复表设计器搜索字段时调整顺序错位**：改为按字段唯一 key 定位真实索引，搜索过滤状态下自动禁用上下移动按钮防止误调顺序。
- **修复批量导入弹窗跨表数据残留**：切换数据表或重新打开 JSON/CSV 导入弹窗时自动清空上次粘贴内容与列映射。
- **修复 PostgreSQL `SERIAL` 字段造数推断**：无显式自增标记的 `SERIAL / BIGSERIAL` 列默认自动跳过生成，避免主键冲突。

### Changed
- **PostgreSQL 建表设计器原生适配**：连接 PostgreSQL 时自动隐藏 MySQL 专属的存储引擎、字符集与无符号复选框，套用内置表模板时自动转换为 `BIGSERIAL / SMALLINT / TIMESTAMPTZ / NUMERIC` 等 PG 原生类型。
- **表单交互与校验体验提升**：数据浏览新增 PostgreSQL `BOOLEAN` 下拉选择控件与空表快捷新增/造数引导；连接弹窗校验失败时自动切换到出错的常规或 SSH 标签页。
- **深色主题视觉细节统一**：清理筛选栏、造数面板、Key 详情分隔线及侧边栏多处硬编码浅色边框与文字色，全面统一至主题 CSS 变量。

## [1.4.0] - 2026-12-19

本版本正式引入 **PostgreSQL 全功能支持** 与 **MySQL / PostgreSQL / Redis 通用 SSH 隧道跳板机连接**，并完善了 GitHub Release 自动化发布说明与 SHA-256 完整性校验体系。

### Added
- **通用 SSH 隧道连接（MySQL / PostgreSQL / Redis）**：内置基于纯 JS `ssh2` 的本地加密端口转发管理器（`SshTunnelManager`），支持**密码认证**与**私钥文件选择 + Passphrase 认证**，无需本机额外安装命令行工具即可直连内网或线上跳板机数据库。
- **PostgreSQL 数据源全功能支持**：基于 `pg` 驱动实现独立 `PostgresAdapter`，完整复用 QuickDB 可视化工作台——支持库/表/Schema 浏览、点选建表与改表、JSON 反推建表、多语言实体代码生成、智能批量造测试数据、表单化增删改查、JSON/CSV 批量导入导出以及 SQL 控制台。
- **PostgreSQL SQL 方言引擎与专属字段模板**：支持双引号标识符、标准单引号转义、`COMMENT ON TABLE/COLUMN`、`CREATE INDEX`、PG 差异 `ALTER TABLE`、无主键表 `ctid` 精准修改/删除；新增 `BIGSERIAL` 主键、`UUID` 主键（`gen_random_uuid()`）、`TIMESTAMPTZ` 时间戳、`JSONB` 扩展属性等一键字段预设，以及 `UUID`/`JSONB`/`BOOLEAN` 智能造数推断。
- **PostgreSQL 专属表操作与快捷片段**：支持 `CREATE TABLE ... (LIKE ... INCLUDING ALL)` 快速复制表结构/数据、PostgreSQL 专属 `pg_indexes` / `pg_stat_activity` 控制台快捷片段及独立 SQL 收藏夹分类。
- **自动化发布说明与校验文件**：新增 `scripts/generate-release-notes.mjs` 与 `.github/release.yml`，发版时自动解析 `CHANGELOG.md` 生成结构化中文 Release Notes 及 `SHA256SUMS.txt` 校验清单。

### Changed
- **连接管理表单重构**：连接弹窗拆分为「常规连接配置」与「SSH 隧道（跳板机）」双标签页，切换 MySQL / PostgreSQL / Redis 自动填充对应默认端口与用户名。
- **界面多引擎与隧道标识**：侧边栏连接列表、顶部面包屑与 `Ctrl+K` 全局快搜全面适配 `POSTGRES` / `PG` 及 `SSH` 隧道状态标识，操作历史支持 PostgreSQL 语句一键回填执行。
- **CI/CD 发布流水线升级**：GitHub Actions 统一升级至 `pnpm 12` 与 `softprops/action-gh-release@v2`，并明确配置 `ssh2` 纯 JS 模式避免 Windows 打包触发本地编译依赖。

### Security
- **SSH 凭证系统级加密与脱敏导出**：SSH 登录密码与私钥 Passphrase 均接入 Windows DPAPI（Electron `safeStorage`）加密存储；导出不含密码的连接 JSON 时自动脱敏清除 SSH 密码与口令。
- **SSH 隧道生命周期托管**：连接编辑/删除或软件退出时自动关闭对应的本地端口转发与 SSH 会话，避免僵尸端口残留。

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
