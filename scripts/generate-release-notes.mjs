#!/usr/bin/env node
/**
 * Generate Clash Verge Rev-style GitHub Release Notes for QuickDB.
 *
 * Usage:
 *   node scripts/generate-release-notes.mjs [options]
 *
 * Options:
 *   --tag <tag>             Release tag, e.g. v1.3.0 (default: GITHUB_REF_NAME or v<package.json version>)
 *   --version <ver>         Version without leading v (default: derived from --tag)
 *   --repo <owner/repo>     GitHub repo slug (default: GITHUB_REPOSITORY or parsed from package.json)
 *   --changelog <path>      Path to CHANGELOG.md (default: CHANGELOG.md)
 *   --assets-dir <dir>      Directory containing built release artifacts (default: release)
 *   --out <path>            Write rendered Markdown to this file (prints to stdout if omitted)
 *   --sha256-out <path>     Write SHA256SUMS.txt to this file when matching artifacts exist
 *   --collapse-all          Collapse all <details> sections (default: first changelog section is open)
 */

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

const CATEGORY_MAP = new Map([
  ['breaking', { key: 'breaking', icon: '⚠️', title: '破坏性变更', order: 0 }],
  ['breaking changes', { key: 'breaking', icon: '⚠️', title: '破坏性变更', order: 0 }],
  ['破坏性变更', { key: 'breaking', icon: '⚠️', title: '破坏性变更', order: 0 }],
  ['added', { key: 'added', icon: '✨', title: '新增功能', order: 1 }],
  ['features', { key: 'added', icon: '✨', title: '新增功能', order: 1 }],
  ['new features', { key: 'added', icon: '✨', title: '新增功能', order: 1 }],
  ['新增', { key: 'added', icon: '✨', title: '新增功能', order: 1 }],
  ['新增功能', { key: 'added', icon: '✨', title: '新增功能', order: 1 }],
  ['changed', { key: 'changed', icon: '🚀', title: '优化改进', order: 2 }],
  ['improved', { key: 'changed', icon: '🚀', title: '优化改进', order: 2 }],
  ['improvements', { key: 'changed', icon: '🚀', title: '优化改进', order: 2 }],
  ['enhancements', { key: 'changed', icon: '🚀', title: '优化改进', order: 2 }],
  ['optimization', { key: 'changed', icon: '🚀', title: '优化改进', order: 2 }],
  ['performance', { key: 'changed', icon: '🚀', title: '优化改进', order: 2 }],
  ['优化', { key: 'changed', icon: '🚀', title: '优化改进', order: 2 }],
  ['优化改进', { key: 'changed', icon: '🚀', title: '优化改进', order: 2 }],
  ['变更', { key: 'changed', icon: '🚀', title: '优化改进', order: 2 }],
  ['fixed', { key: 'fixed', icon: '🐞', title: '修复问题', order: 3 }],
  ['fixes', { key: 'fixed', icon: '🐞', title: '修复问题', order: 3 }],
  ['bug fixes', { key: 'fixed', icon: '🐞', title: '修复问题', order: 3 }],
  ['修复', { key: 'fixed', icon: '🐞', title: '修复问题', order: 3 }],
  ['修复问题', { key: 'fixed', icon: '🐞', title: '修复问题', order: 3 }],
  ['security', { key: 'security', icon: '🔒', title: '安全更新', order: 4 }],
  ['安全', { key: 'security', icon: '🔒', title: '安全更新', order: 4 }],
  ['安全更新', { key: 'security', icon: '🔒', title: '安全更新', order: 4 }],
  ['deprecated', { key: 'removed', icon: '🗑️', title: '废弃与移除', order: 5 }],
  ['removed', { key: 'removed', icon: '🗑️', title: '废弃与移除', order: 5 }],
  ['废弃', { key: 'removed', icon: '🗑️', title: '废弃与移除', order: 5 }],
  ['移除', { key: 'removed', icon: '🗑️', title: '废弃与移除', order: 5 }],
  ['废弃与移除', { key: 'removed', icon: '🗑️', title: '废弃与移除', order: 5 }],
]);

export function parseArgs(argv) {
  const args = {
    tag: '',
    version: '',
    repo: '',
    prevTag: '',
    archiveNote: '',
    changelog: path.join(ROOT_DIR, 'CHANGELOG.md'),
    assetsDir: path.join(ROOT_DIR, 'release'),
    out: '',
    sha256Out: '',
    collapseAll: false,
    noDownloads: false,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (token === '--collapse-all') {
      args.collapseAll = true;
      continue;
    }
    if (token === '--no-downloads') {
      args.noDownloads = true;
      continue;
    }
    const next = argv[i + 1];
    if (!next) continue;
    if (token === '--tag') {
      args.tag = next;
      i += 1;
    } else if (token === '--version') {
      args.version = next;
      i += 1;
    } else if (token === '--repo') {
      args.repo = next;
      i += 1;
    } else if (token === '--prev-tag') {
      args.prevTag = next;
      i += 1;
    } else if (token === '--archive-note') {
      args.archiveNote = next;
      i += 1;
    } else if (token === '--changelog') {
      args.changelog = path.resolve(next);
      i += 1;
    } else if (token === '--assets-dir') {
      args.assetsDir = path.resolve(next);
      i += 1;
    } else if (token === '--out') {
      args.out = path.resolve(next);
      i += 1;
    } else if (token === '--sha256-out') {
      args.sha256Out = path.resolve(next);
      i += 1;
    }
  }

  return args;
}

export function readPackageJson(rootDir = ROOT_DIR) {
  const pkgPath = path.join(rootDir, 'package.json');
  return JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
}

export function detectRepoSlug(pkg, envRepo = process.env.GITHUB_REPOSITORY) {
  if (envRepo && /^[^/\s]+\/[^/\s]+$/.test(envRepo.trim())) {
    return envRepo.trim();
  }
  const rawUrl = typeof pkg.repository === 'string' ? pkg.repository : pkg.repository?.url || '';
  const match = rawUrl.match(/github\.com[:/]([^/\s]+\/[^/\s]+?)(?:\.git)?$/i);
  return match ? match[1] : 'ethzzz/quick-db';
}

export function normalizeTagAndVersion({ tag, version, pkgVersion, envRefName = process.env.GITHUB_REF_NAME }) {
  let resolvedTag = tag.trim();
  let resolvedVersion = version.trim().replace(/^v/i, '');

  if (!resolvedTag && resolvedVersion) {
    resolvedTag = `v${resolvedVersion}`;
  }
  if (!resolvedTag && envRefName && /^v\d+/i.test(envRefName.trim())) {
    resolvedTag = envRefName.trim();
  }
  if (!resolvedTag) {
    resolvedTag = `v${pkgVersion}`;
  }
  if (!resolvedVersion) {
    resolvedVersion = resolvedTag.replace(/^v/i, '');
  }

  return { tag: resolvedTag, version: resolvedVersion };
}

function resolveCategory(rawHeading) {
  const cleaned = rawHeading
    .replace(/^[^\p{L}\p{N}]+/u, '')
    .trim();
  const mapped = CATEGORY_MAP.get(cleaned.toLowerCase());
  if (mapped) return mapped;
  return {
    key: `custom:${cleaned.toLowerCase()}`,
    icon: '📝',
    title: cleaned || '其他变更',
    order: 99,
  };
}

/**
 * Parse a version block from CHANGELOG.md.
 * Returns { found, version, date, introLines, categories: [{ key, icon, title, order, lines }] }.
 */
export function parseChangelogForVersion(markdown, targetVersion) {
  const lines = markdown.replace(/\r\n/g, '\n').split('\n');
  const normalizedTarget = targetVersion.replace(/^v/i, '').trim();

  let inTarget = false;
  let releaseDate = '';
  const bodyLines = [];

  for (const line of lines) {
    const h2 = line.match(/^##\s+\[?v?([^\s\]]+)\]?(?:\s*-\s*(.+))?$/);
    if (h2) {
      const foundVer = h2[1].trim();
      if (inTarget) break;
      if (foundVer === normalizedTarget) {
        inTarget = true;
        releaseDate = (h2[2] || '').trim();
      }
      continue;
    }
    if (inTarget) {
      bodyLines.push(line);
    }
  }

  if (!inTarget) {
    return { found: false, version: normalizedTarget, date: '', introLines: [], categories: [] };
  }

  const introLines = [];
  const categoryMap = new Map();
  let currentCategory = null;

  for (const line of bodyLines) {
    const h3 = line.match(/^###\s+(.+)$/);
    if (h3) {
      const meta = resolveCategory(h3[1]);
      if (!categoryMap.has(meta.key)) {
        categoryMap.set(meta.key, { ...meta, lines: [] });
      }
      currentCategory = categoryMap.get(meta.key);
      continue;
    }

    if (currentCategory) {
      currentCategory.lines.push(line);
    } else {
      introLines.push(line);
    }
  }

  const trimBlankEdges = (arr) => {
    let start = 0;
    let end = arr.length;
    while (start < end && arr[start].trim() === '') start += 1;
    while (end > start && arr[end - 1].trim() === '') end -= 1;
    return arr.slice(start, end);
  };

  const categories = Array.from(categoryMap.values())
    .map((cat) => ({ ...cat, lines: trimBlankEdges(cat.lines) }))
    .filter((cat) => cat.lines.length > 0)
    .sort((a, b) => a.order - b.order);

  return {
    found: true,
    version: normalizedTarget,
    date: releaseDate,
    introLines: trimBlankEdges(introLines),
    categories,
  };
}

function runGit(args, cwd = ROOT_DIR) {
  try {
    return execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    return '';
  }
}

export function findPreviousTag(currentTag, cwd = ROOT_DIR) {
  const rawTags = runGit(['tag', '--sort=-v:refname'], cwd);
  if (!rawTags) return '';
  const tags = rawTags.split(/\r?\n/).map((t) => t.trim()).filter(Boolean);
  const idx = tags.indexOf(currentTag);
  if (idx >= 0) {
    return tags[idx + 1] || '';
  }
  // Current tag might not be created yet locally; return latest existing tag that differs
  return tags.find((t) => t !== currentTag) || '';
}

export function fallbackCategoriesFromGit(prevTag, currentTag, cwd = ROOT_DIR) {
  const range = prevTag ? `${prevTag}..HEAD` : '-n 20';
  const gitArgs = prevTag
    ? ['log', range, '--no-merges', '--pretty=format:%s (%h)']
    : ['log', '-n', '20', '--no-merges', '--pretty=format:%s (%h)'];
  const output = runGit(gitArgs, cwd);
  if (!output) return [];

  const buckets = new Map();
  const pushItem = (meta, text) => {
    if (!buckets.has(meta.key)) {
      buckets.set(meta.key, { ...meta, lines: [] });
    }
    buckets.get(meta.key).lines.push(`- ${text}`);
  };

  for (const line of output.split(/\r?\n/).filter(Boolean)) {
    if (/^feat(\(.+\))?:/i.test(line)) {
      pushItem(CATEGORY_MAP.get('added'), line.replace(/^feat(\(.+\))?:\s*/i, ''));
    } else if (/^fix(\(.+\))?:/i.test(line)) {
      pushItem(CATEGORY_MAP.get('fixed'), line.replace(/^fix(\(.+\))?:\s*/i, ''));
    } else {
      pushItem(CATEGORY_MAP.get('changed'), line.replace(/^[a-z]+(\(.+\))?:\s*/i, ''));
    }
  }

  return Array.from(buckets.values()).sort((a, b) => a.order - b.order);
}

export function formatBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes < 0) return '';
  const mb = bytes / (1024 * 1024);
  if (mb >= 1) return `${mb.toFixed(2)} MB`;
  const kb = bytes / 1024;
  return `${kb.toFixed(1)} KB`;
}

export function inspectArtifact(assetsDir, fileName) {
  if (!assetsDir) return null;
  const fullPath = path.join(assetsDir, fileName);
  if (!fs.existsSync(fullPath)) return null;
  const stat = fs.statSync(fullPath);
  if (!stat.isFile()) return null;
  const hash = crypto.createHash('sha256').update(fs.readFileSync(fullPath)).digest('hex');
  return {
    fileName,
    fullPath,
    size: stat.size,
    sizeLabel: formatBytes(stat.size),
    sha256: hash,
  };
}

export function formatCstTimestamp(date = new Date()) {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
  const parts = Object.fromEntries(formatter.formatToParts(date).map((p) => [p.type, p.value]));
  return `${parts.year}-${parts.month}-${parts.day} ${parts.hour}:${parts.minute}:${parts.second} CST`;
}

export function buildReleaseNotes({
  tag,
  version,
  repo,
  parsedChangelog,
  prevTag = '',
  archiveNote = '',
  artifacts = [],
  collapseAll = false,
  noDownloads = false,
  now = new Date(),
}) {
  const baseDownloadUrl = `https://github.com/${repo}/releases/download/${tag}`;
  const setupFile = `QuickDB-Setup-${version}-x64.exe`;
  const portableFile = `QuickDB-Portable-${version}-x64.exe`;

  const artifactMap = new Map(artifacts.map((a) => [a.fileName, a]));
  const setupInfo = artifactMap.get(setupFile);
  const portableInfo = artifactMap.get(portableFile);

  const lines = [];
  lines.push(`## ${tag}`);
  lines.push('');

  if (archiveNote) {
    lines.push('> [!NOTE]');
    lines.push(`> ${archiveNote}`);
    lines.push('');
  }

  if (parsedChangelog.introLines.length > 0) {
    lines.push(...parsedChangelog.introLines);
    lines.push('');
  }

  const categories = parsedChangelog.categories;
  if (categories.length > 0) {
    categories.forEach((cat, idx) => {
      const openAttr = !collapseAll && idx === 0 ? ' open' : '';
      lines.push(`<details${openAttr}>`);
      lines.push(`<summary><strong> ${cat.icon} ${cat.title} </strong></summary>`);
      lines.push('');
      lines.push(...cat.lines);
      lines.push('');
      lines.push('</details>');
      lines.push('');
    });
  } else {
    lines.push('- 常规维护与构建更新，详见完整提交记录。');
    lines.push('');
  }

  if (!noDownloads) {
    lines.push('## 下载地址');
    lines.push('');
    lines.push('### 🖥️ Windows (Windows 10 / 11)');
    lines.push('');
    lines.push('#### 安装版（推荐，支持应用内自动更新）');
    const setupSizeSuffix = setupInfo ? ` (${setupInfo.sizeLabel})` : '';
    lines.push(`- [64位 安装包 (x64-setup)](${baseDownloadUrl}/${setupFile})${setupSizeSuffix}`);
    lines.push('');
    lines.push('#### 便携版（绿色免安装，双击即用）');
    const portableSizeSuffix = portableInfo ? ` (${portableInfo.sizeLabel})` : '';
    lines.push(`- [64位 便携版 (x64-portable)](${baseDownloadUrl}/${portableFile})${portableSizeSuffix}`);
    lines.push('');
    lines.push(
      '> **💡 Windows SmartScreen 提示**：开源免费版本暂未购买商业代码签名证书，首次运行如弹出「Windows 已保护你的电脑」，点击 **「更多信息」→「仍要运行」** 即可。',
    );
    lines.push('');

    if (artifacts.length > 0) {
      lines.push('<details>');
      lines.push('<summary><strong> 🔐 SHA-256 文件校验 </strong></summary>');
      lines.push('');
      lines.push('| 文件名 | 大小 | SHA-256 |');
      lines.push('| --- | --- | --- |');
      for (const art of artifacts) {
        lines.push(`| \`${art.fileName}\` | ${art.sizeLabel} | \`${art.sha256}\` |`);
      }
      lines.push('');
      lines.push('</details>');
      lines.push('');
    }
  }

  lines.push('### 📖 常见问题与链接');
  const navLinks = [
    `[常见问题 (FAQ)](https://github.com/${repo}#常见问题-faq)`,
    `[使用说明](https://github.com/${repo}#readme)`,
    `[完整更新日志](https://github.com/${repo}/blob/main/CHANGELOG.md)`,
    `[问题反馈](https://github.com/${repo}/issues)`,
  ];
  lines.push(`- ${navLinks.join(' | ')}`);
  if (prevTag) {
    lines.push(`- **Full Changelog**: [\`${prevTag}...${tag}\`](https://github.com/${repo}/compare/${prevTag}...${tag})`);
  }
  lines.push('');
  lines.push(`Created at ${formatCstTimestamp(now)}.`);
  lines.push('');

  return lines.join('\n');
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  const pkg = readPackageJson(ROOT_DIR);
  const repo = args.repo || detectRepoSlug(pkg);
  const { tag, version } = normalizeTagAndVersion({
    tag: args.tag,
    version: args.version,
    pkgVersion: pkg.version,
  });

  const changelogText = fs.existsSync(args.changelog)
    ? fs.readFileSync(args.changelog, 'utf8')
    : '';
  const parsed = parseChangelogForVersion(changelogText, version);
  const prevTag = args.prevTag === 'none'
    ? ''
    : (args.prevTag || findPreviousTag(tag, ROOT_DIR));

  if (!parsed.found || parsed.categories.length === 0) {
    const fallback = fallbackCategoriesFromGit(prevTag, tag, ROOT_DIR);
    if (fallback.length > 0) {
      parsed.categories = fallback;
    }
  }

  const candidateFiles = args.noDownloads ? [] : [
    `QuickDB-Setup-${version}-x64.exe`,
    `QuickDB-Portable-${version}-x64.exe`,
  ];
  const artifacts = candidateFiles
    .map((file) => inspectArtifact(args.assetsDir, file))
    .filter(Boolean);

  if (args.sha256Out && artifacts.length > 0) {
    fs.mkdirSync(path.dirname(args.sha256Out), { recursive: true });
    const sumsContent = artifacts.map((a) => `${a.sha256}  ${a.fileName}`).join('\n') + '\n';
    fs.writeFileSync(args.sha256Out, sumsContent, 'utf8');
  }

  const notes = buildReleaseNotes({
    tag,
    version,
    repo,
    parsedChangelog: parsed,
    prevTag,
    archiveNote: args.archiveNote,
    artifacts,
    collapseAll: args.collapseAll,
    noDownloads: args.noDownloads,
  });

  if (args.out) {
    fs.mkdirSync(path.dirname(args.out), { recursive: true });
    fs.writeFileSync(args.out, notes, 'utf8');
    console.log(`[release-notes] Generated ${args.out} for ${tag} (${artifacts.length} artifacts checksummed)`);
  } else {
    process.stdout.write(notes);
  }
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === __filename;
if (isMain) {
  main();
}
