#!/usr/bin/env node
// relay-check：一键检测中转站对 Claude / Codex 的真实可用性
import process from 'node:process';
import { loadFromCcSwitch, defaultDbPath } from './sources/ccswitch.js';
import {
  loadFromManual,
  addStation,
  removeStation,
  readStations,
  stationsPath,
} from './sources/manual.js';
import { checkTarget } from './checker.js';
import { loadConfig } from './config.js';
import { runPool, color, redact } from './util.js';
import {
  groupByStation,
  renderTable,
  renderRecommendation,
  renderSummary,
  renderJson,
} from './report.js';

// ---- 简单参数解析 ----
function parseArgs(argv) {
  const args = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const key = a.slice(2);
      const next = argv[i + 1];
      if (next === undefined || next.startsWith('--')) {
        args[key] = true;
      } else {
        args[key] = next;
        i++;
      }
    } else {
      args._.push(a);
    }
  }
  return args;
}

function printHelp() {
  console.log(`relay-check - 一键检测 AI 中转站可用性 (Claude / Codex)

用法:
  relay-check [check] [选项]     检测所有中转站（默认命令）
  relay-check add [选项]         新增手动中转站
  relay-check remove <名称>      删除手动中转站
  relay-check list               列出手动中转站

检测选项:
  --source <all|cc-switch|manual>  数据来源，默认 all
  --claude-only                    只测 Claude
  --codex-only                     只测 Codex
  --timeout <ms>                   单请求超时，默认 20000
  --concurrency <n>                并发数，默认 8
  --claude-model <id>              覆盖 Claude 测试模型
  --codex-model <id>               覆盖 Codex 测试模型
  --db <path>                      指定 cc-switch.db 路径
  --config <path>                  指定配置文件路径
  --ignore <a,b,...>               忽略地址/名称包含关键字的站点（模糊匹配，可与配置文件 ignore 叠加）
  --json                           输出 JSON
  -h, --help                       显示帮助

说明: 以上选项的默认值可写入配置文件，CLI 参数优先级最高。
配置文件查找顺序: --config > 环境变量 RELAY_CHECK_CONFIG > ~/.relay-check/config.json > 程序目录 config.json

add 选项:
  --name <名称>       站点名（必填）
  --url <地址>        中转 base 地址（必填）
  --key <key>         API Key（必填）
  --types <类型>      claude / codex / both，默认 both
  --wire-api <api>    codex 的 wire_api：responses(默认) / chat
  --claude-model <id> 该站 Claude 默认模型
  --codex-model <id>  该站 Codex 默认模型

配置文件: ${stationsPath()}
`);
}

// ---- 子命令：add ----
function cmdAdd(args) {
  const name = args.name;
  const url = args.url;
  const key = args.key;
  if (!name || !url || !key) {
    console.error(color.red('缺少必填项：--name --url --key'));
    process.exit(1);
  }
  let types = args.types || 'both';
  if (types === 'both' || types === true) types = ['claude', 'codex'];
  else types = String(types).split(',').map((s) => s.trim());

  const entry = {
    name,
    baseUrl: url,
    apiKey: key,
    types,
  };
  if (args['wire-api']) entry.wireApi = args['wire-api'];
  if (args['claude-model']) entry.claudeModel = args['claude-model'];
  if (args['codex-model']) entry.codexModel = args['codex-model'];

  addStation(entry);
  console.log(color.green(`已保存中转站「${name}」→ ${stationsPath()}`));
}

// ---- 子命令：remove ----
function cmdRemove(args) {
  const name = args._[1];
  if (!name) {
    console.error(color.red('用法: relay-check remove <名称>'));
    process.exit(1);
  }
  const { removed } = removeStation(name);
  if (removed > 0) console.log(color.green(`已删除「${name}」`));
  else console.log(color.yellow(`未找到「${name}」`));
}

// ---- 子命令：list ----
function cmdList() {
  const stations = readStations();
  if (stations.length === 0) {
    console.log(color.gray(`(空) 配置文件: ${stationsPath()}`));
    return;
  }
  for (const s of stations) {
    const types = Array.isArray(s.types) ? s.types.join('/') : s.types || 'both';
    console.log(
      `${color.bold(s.name)}  [${types}]  ${s.baseUrl}  key=${redact(s.apiKey)}`
    );
  }
}

// ---- 主命令：check ----
async function cmdCheck(args, cfg = {}) {
  // 优先级：CLI 参数 > 配置文件 > 内置默认值
  const source = args.source || cfg.source || 'all';
  const wantClaude = !(args['codex-only'] || cfg.codexOnly);
  const wantCodex = !(args['claude-only'] || cfg.claudeOnly);
  const timeout = Number(args.timeout || cfg.timeout) || 20000;
  const concurrency = Number(args.concurrency || cfg.concurrency) || 8;
  const asJson = !!(args.json || cfg.json);
  const opts = {
    timeout,
    claudeModel: args['claude-model'] || cfg.claudeModel || undefined,
    codexModel: args['codex-model'] || cfg.codexModel || undefined,
  };

  let targets = [];
  const notices = [];

  if (source === 'all' || source === 'cc-switch') {
    const dbPath = args.db || cfg.db || defaultDbPath();
    const { targets: t, error } = await loadFromCcSwitch(dbPath);
    if (error) notices.push(color.yellow(`[cc-switch] ${error}`));
    targets = targets.concat(t);
  }
  if (source === 'all' || source === 'manual') {
    const { targets: t, error } = loadFromManual();
    if (error) notices.push(color.yellow(`[manual] ${error}`));
    targets = targets.concat(t);
  }

  // 类型过滤
  targets = targets.filter((t) => {
    if (t.appType === 'claude') return wantClaude;
    if (t.appType === 'codex') return wantCodex;
    return false;
  });

  // 忽略列表：地址或名称包含关键字即跳过（模糊匹配，不分大小写）
  const ignorePatterns = []
    .concat(Array.isArray(cfg.ignore) ? cfg.ignore : [])
    .concat(typeof args.ignore === 'string' ? args.ignore.split(',') : [])
    .map((s) => String(s).trim().toLowerCase())
    .filter(Boolean);
  if (ignorePatterns.length > 0) {
    const before = targets.length;
    targets = targets.filter((t) => {
      const url = String(t.baseUrl || '').toLowerCase();
      const name = String(t.name || '').toLowerCase();
      return !ignorePatterns.some((p) => url.includes(p) || name.includes(p));
    });
    const skipped = before - targets.length;
    if (skipped > 0 && !asJson) {
      notices.push(color.gray(`已忽略 ${skipped} 项（匹配: ${ignorePatterns.join(', ')}）`));
    }
  }

  for (const n of notices) console.error(n);

  if (targets.length === 0) {
    console.error(color.red('没有可检测的中转站。请检查 cc-switch 配置或用 add 添加。'));
    process.exit(1);
  }

  if (!asJson) {
    console.error(
      color.gray(`正在检测 ${targets.length} 项（并发 ${concurrency}，超时 ${timeout}ms）...`)
    );
  }

  const rows = await runPool(targets, concurrency, async (target) => {
    const modelOverride =
      target.appType === 'claude' ? opts.claudeModel : opts.codexModel;
    const result = await checkTarget(target, {
      timeout: opts.timeout,
      model: modelOverride,
    });
    return { target, result };
  });

  if (asJson) {
    console.log(renderJson(rows));
    return;
  }

  const stations = groupByStation(rows);
  console.log('');
  console.log(renderTable(stations));
  console.log('');
  console.log(renderSummary(stations));
  console.log('');
  console.log(renderRecommendation(stations));
}

async function main() {
  const argv = process.argv.slice(2);
  const args = parseArgs(argv);

  if (args.help || args.h) {
    printHelp();
    return;
  }

  const cmd = args._[0] || 'check';
  switch (cmd) {
    case 'add':
      cmdAdd(args);
      break;
    case 'remove':
    case 'rm':
      cmdRemove(args);
      break;
    case 'list':
    case 'ls':
      cmdList();
      break;
    case 'check':
    default: {
      const { config, path: cfgPath, error } = loadConfig(args.config);
      if (error) console.error(color.yellow(error));
      else if (cfgPath && !args.json && !config.json)
        console.error(color.gray(`已加载配置文件: ${cfgPath}`));
      await cmdCheck(args, config);
      break;
    }
  }
}

main().catch((e) => {
  console.error(color.red('执行出错: ' + (e && e.stack ? e.stack : e)));
  process.exit(1);
});
