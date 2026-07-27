// 读取工具自身的配置文件（设置默认选项，CLI 参数可覆盖）
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const moduleDir = path.dirname(fileURLToPath(import.meta.url));

// 配置文件查找顺序：
// 1) --config 显式指定
// 2) 环境变量 RELAY_CHECK_CONFIG
// 3) ~/.relay-check/config.json
// 4) 项目根 config.json（随程序分发的默认配置）
export function resolveConfigPath(explicit) {
  const candidates = [];
  if (explicit) candidates.push(explicit);
  if (process.env.RELAY_CHECK_CONFIG) candidates.push(process.env.RELAY_CHECK_CONFIG);
  candidates.push(path.join(os.homedir(), '.relay-check', 'config.json'));
  candidates.push(path.join(moduleDir, '..', 'config.json'));
  for (const c of candidates) {
    if (c && fs.existsSync(c)) return c;
  }
  return null;
}

export function loadConfig(explicit) {
  const file = resolveConfigPath(explicit);
  if (!file) return { config: {}, path: null, error: null };
  try {
    const data = JSON.parse(fs.readFileSync(file, 'utf8'));
    const config = data && typeof data === 'object' && !Array.isArray(data) ? data : {};
    return { config, path: file, error: null };
  } catch (e) {
    return { config: {}, path: file, error: `解析配置文件失败 ${file}: ${e.message}` };
  }
}
