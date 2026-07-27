// 输出：彩色表格 / JSON / 路由推荐
import { color, displayWidth, padEndVisual, redact } from './util.js';
import { statusLabel } from './checker.js';

// 单元格文案（带颜色），附带本次测试用的模型
function cell(result) {
  if (!result) return color.gray('—');
  const model = result.model ? ' ' + color.gray(result.model) : '';
  if (result.status === 'ok') {
    return color.green(`✓ ${result.elapsedMs}ms`) + model;
  }
  return color.red(`✗ ${statusLabel(result.status, result.httpStatus)}`) + model;
}

// 展示用地址：去掉协议前缀，更紧凑
function displayUrl(url) {
  return String(url || '').replace(/^https?:\/\//, '');
}

// 把检测结果按域名聚合：{ url, source, claude, codex }
// 同一站点的 Claude/Codex 渠道常带不同路径（如 /v1、/anthropic），
// 按域名归并为一行，避免同站拆成多行
function stationKey(baseUrl) {
  const raw = String(baseUrl || '').replace(/\/+$/, '');
  try {
    return new URL(raw).host;
  } catch {
    return raw.replace(/^https?:\/\//, '');
  }
}

export function groupByStation(rows) {
  const map = new Map();
  for (const row of rows) {
    const key = stationKey(row.target.baseUrl);
    if (!map.has(key)) {
      map.set(key, {
        url: key,
        source: row.target.source,
        names: [],
        claude: null,
        codex: null,
      });
    }
    const entry = map.get(key);
    if (row.target.name && !entry.names.includes(row.target.name)) {
      entry.names.push(row.target.name);
    }
    const prev = entry[row.target.appType];
    // 同域名同类型有多条时，优先保留可用的那条
    if (!prev || (prev.status !== 'ok' && row.result.status === 'ok')) {
      entry[row.target.appType] = row.result;
    }
    // 若来自不同来源，标注合并
    if (entry.source !== row.target.source) entry.source = 'both';
  }
  return [...map.values()];
}

// 排序：可用性优先（有任一可用在前），再按最小延迟
function stationScore(s) {
  const oks = [s.claude, s.codex].filter((r) => r && r.status === 'ok');
  if (oks.length === 0) return { rank: 2, latency: Infinity };
  const minLat = Math.min(...oks.map((r) => r.elapsedMs));
  return { rank: 0, latency: minLat };
}

export function renderTable(stations) {
  const header = ['中转地址', '名称', 'Claude', 'Codex', '来源'];
  const sorted = [...stations].sort((a, b) => {
    const sa = stationScore(a);
    const sb = stationScore(b);
    if (sa.rank !== sb.rank) return sa.rank - sb.rank;
    return sa.latency - sb.latency;
  });

  const rows = sorted.map((s) => [
    displayUrl(s.url),
    (s.names || []).join(' / '),
    cell(s.claude),
    cell(s.codex),
    color.gray(s.source || ''),
  ]);

  // 计算列宽（按可视宽度）
  const widths = header.map((h, i) =>
    Math.max(displayWidth(h), ...rows.map((r) => displayWidth(r[i])))
  );

  const line = (cells) =>
    cells.map((c, i) => padEndVisual(c, widths[i])).join('  ');

  const out = [];
  out.push(color.bold(line(header)));
  out.push(color.gray(widths.map((w) => '─'.repeat(w)).join('  ')));
  for (const r of rows) out.push(line(r));
  return out.join('\n');
}

// 路由推荐：各类型延迟最低的可用站点
export function renderRecommendation(stations) {
  const best = (appType) => {
    const candidates = stations
      .map((s) => ({ url: s.url, r: s[appType] }))
      .filter((x) => x.r && x.r.status === 'ok')
      .sort((a, b) => a.r.elapsedMs - b.r.elapsedMs);
    return candidates[0];
  };

  const lines = [];
  const c = best('claude');
  const x = best('codex');
  lines.push(color.bold('路由推荐（延迟最低的可用站点）:'));
  lines.push(
    '  Claude: ' +
      (c
        ? color.green(`${displayUrl(c.url)}  (${c.r.elapsedMs}ms, ${c.r.model || '-'})`)
        : color.red('无可用站点'))
  );
  lines.push(
    '  Codex : ' +
      (x
        ? color.green(`${displayUrl(x.url)}  (${x.r.elapsedMs}ms, ${x.r.model || '-'})`)
        : color.red('无可用站点'))
  );
  return lines.join('\n');
}

// 汇总统计
export function renderSummary(stations) {
  const count = (appType) => {
    let total = 0;
    let ok = 0;
    for (const s of stations) {
      if (s[appType]) {
        total++;
        if (s[appType].status === 'ok') ok++;
      }
    }
    return { ok, total };
  };
  const c = count('claude');
  const x = count('codex');
  return (
    color.bold('汇总: ') +
    `Claude ${color.green(c.ok)}/${c.total} 可用   ` +
    `Codex ${color.green(x.ok)}/${x.total} 可用`
  );
}

// JSON 输出（脱敏）
export function renderJson(rows) {
  return JSON.stringify(
    rows.map((row) => ({
      name: row.target.name,
      appType: row.target.appType,
      source: row.target.source,
      baseUrl: row.target.baseUrl,
      key: redact(row.target.key),
      wireApi: row.target.wireApi,
      model: row.result.model,
      status: row.result.status,
      httpStatus: row.result.httpStatus,
      elapsedMs: row.result.elapsedMs,
      ok: row.result.status === 'ok',
      message: row.result.status === 'ok' ? undefined : row.result.message,
    })),
    null,
    2
  );
}
