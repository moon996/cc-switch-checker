// 从 cc-switch.db (SQLite) 读取并解析所有渠道，归一为统一 target 结构
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);

// cc-switch 数据库默认路径
export function defaultDbPath() {
  return path.join(os.homedir(), '.cc-switch', 'cc-switch.db');
}

// 以只读共享方式读取被锁定的 SQLite 文件到 Buffer
function readLockedFile(filePath) {
  // fs.openSync('r') 在 Windows 上使用共享读，可读取 cc-switch 运行中的 db
  const fd = fs.openSync(filePath, 'r');
  try {
    const stat = fs.fstatSync(fd);
    const buf = Buffer.allocUnsafe(stat.size);
    let offset = 0;
    while (offset < stat.size) {
      const bytes = fs.readSync(fd, buf, offset, stat.size - offset, offset);
      if (bytes <= 0) break;
      offset += bytes;
    }
    return buf;
  } finally {
    fs.closeSync(fd);
  }
}

// 从 Codex 的 config TOML 文本里提取 base_url / wire_api / model
function parseCodexConfig(configText) {
  const text = String(configText || '');
  const pick = (re) => {
    const m = text.match(re);
    return m ? m[1] : undefined;
  };
  const baseUrl = pick(/base_url\s*=\s*"([^"]+)"/);
  const wireApi = pick(/wire_api\s*=\s*"([^"]+)"/);
  const model = pick(/(?:^|\n)\s*model\s*=\s*"([^"]+)"/);
  return { baseUrl, wireApi, model };
}

// 选取 Claude 渠道配置的测试模型：部分中转站只服务特定模型，
// 必须用渠道 env 里声明的模型测活，否则会误报（如 503 No available accounts）
function pickClaudeModel(env) {
  const candidates = [
    env.ANTHROPIC_MODEL,
    env.ANTHROPIC_DEFAULT_SONNET_MODEL_NAME,
    env.ANTHROPIC_DEFAULT_SONNET_MODEL,
    env.ANTHROPIC_DEFAULT_OPUS_MODEL_NAME,
    env.ANTHROPIC_DEFAULT_OPUS_MODEL,
    env.ANTHROPIC_DEFAULT_HAIKU_MODEL_NAME,
    env.ANTHROPIC_DEFAULT_HAIKU_MODEL,
  ];
  for (const c of candidates) {
    // 去掉 cc-switch 的上下文标注后缀，如 "claude-opus-4-8[1M]" -> "claude-opus-4-8"
    if (c) return String(c).replace(/\[[^\]]*\]\s*$/, '').trim();
  }
  return undefined;
}

// 解析单条 provider 行 -> target | null
function parseProvider(row) {
  const appType = row.app_type;
  let cfg;
  try {
    cfg = JSON.parse(row.settings_config || '{}');
  } catch {
    return null;
  }

  if (appType === 'claude') {
    const env = cfg.env || {};
    const baseUrl = env.ANTHROPIC_BASE_URL;
    const key = env.ANTHROPIC_AUTH_TOKEN || env.ANTHROPIC_API_KEY;
    if (!baseUrl || !key) return null;
    return {
      name: row.name,
      appType: 'claude',
      baseUrl,
      key,
      model: pickClaudeModel(env),
      source: 'cc-switch',
    };
  }

  if (appType === 'codex') {
    const auth = cfg.auth || {};
    const key = auth.OPENAI_API_KEY || auth.openai_api_key;
    const { baseUrl, wireApi, model } = parseCodexConfig(cfg.config);
    if (!baseUrl || !key) return null;
    return {
      name: row.name,
      appType: 'codex',
      baseUrl,
      key,
      wireApi: wireApi || 'responses',
      model,
      source: 'cc-switch',
    };
  }

  return null; // 其它 app_type (gemini 等) 忽略
}

// 主入口：读取所有 targets
export async function loadFromCcSwitch(dbPath = defaultDbPath()) {
  if (!fs.existsSync(dbPath)) {
    return { targets: [], error: `未找到 cc-switch 数据库: ${dbPath}` };
  }

  let buffer;
  try {
    buffer = readLockedFile(dbPath);
  } catch (e) {
    return { targets: [], error: `读取 cc-switch 数据库失败: ${e.message}` };
  }

  let initSqlJs;
  try {
    initSqlJs = require('sql.js');
  } catch (e) {
    return { targets: [], error: `加载 sql.js 失败，请先执行 npm install: ${e.message}` };
  }

  try {
    const wasmPath = path.dirname(require.resolve('sql.js'));
    const SQL = await initSqlJs({
      locateFile: (file) => path.join(wasmPath, file),
    });
    const db = new SQL.Database(new Uint8Array(buffer));

    const targets = [];
    const res = db.exec(
      'SELECT id, app_type, name, settings_config, category FROM providers'
    );
    if (res.length > 0) {
      const { columns, values } = res[0];
      for (const valueRow of values) {
        const row = {};
        columns.forEach((c, i) => {
          row[c] = valueRow[i];
        });
        const t = parseProvider(row);
        if (t) targets.push(t);
      }
    }
    db.close();
    return { targets, error: null };
  } catch (e) {
    return { targets: [], error: `解析 cc-switch 数据库失败: ${e.message}` };
  }
}
