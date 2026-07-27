// 手动录入的中转站：读写 ~/.relay-check/stations.json，并展开为统一 target
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export function configDir() {
  return path.join(os.homedir(), '.relay-check');
}
export function stationsPath() {
  return path.join(configDir(), 'stations.json');
}

// 读取原始手动站点列表（数组）
export function readStations() {
  const file = stationsPath();
  if (!fs.existsSync(file)) return [];
  try {
    const data = JSON.parse(fs.readFileSync(file, 'utf8'));
    return Array.isArray(data) ? data : [];
  } catch (e) {
    throw new Error(`解析 ${file} 失败: ${e.message}`);
  }
}

// 写回站点列表
export function writeStations(stations) {
  const dir = configDir();
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(stationsPath(), JSON.stringify(stations, null, 2), 'utf8');
}

// 新增一个站点（重名则覆盖）
export function addStation(entry) {
  const stations = readStations();
  const idx = stations.findIndex((s) => s.name === entry.name);
  if (idx >= 0) stations[idx] = entry;
  else stations.push(entry);
  writeStations(stations);
  return stations;
}

// 按 name 删除
export function removeStation(name) {
  const stations = readStations();
  const next = stations.filter((s) => s.name !== name);
  writeStations(next);
  return { removed: stations.length - next.length, stations: next };
}

// 将 types 归一为数组
function normalizeTypes(types) {
  if (!types || types === 'auto') return ['claude', 'codex'];
  if (Array.isArray(types)) return types.filter((t) => t === 'claude' || t === 'codex');
  if (typeof types === 'string') return [types].filter((t) => t === 'claude' || t === 'codex');
  return ['claude', 'codex'];
}

// 展开为统一 target 列表：一个站点可产生 claude / codex 两条
export function loadFromManual() {
  let raw;
  try {
    raw = readStations();
  } catch (e) {
    return { targets: [], error: e.message };
  }
  const targets = [];
  for (const s of raw) {
    if (!s || !s.name || !s.baseUrl || !s.apiKey) continue;
    const types = normalizeTypes(s.types);
    for (const appType of types) {
      targets.push({
        name: s.name,
        appType,
        baseUrl: s.baseUrl,
        key: s.apiKey,
        wireApi: appType === 'codex' ? s.wireApi || 'responses' : undefined,
        model: appType === 'claude' ? s.claudeModel : s.codexModel,
        source: 'manual',
      });
    }
  }
  return { targets, error: null };
}
