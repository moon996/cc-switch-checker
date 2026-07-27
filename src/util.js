// 通用工具：颜色、URL 拼接、并发池、超时、密钥脱敏
import process from 'node:process';

// ---- ANSI 颜色 ----
const useColor = process.stdout.isTTY && !process.env.NO_COLOR;
function wrap(code) {
  return (s) => (useColor ? `\u001b[${code}m${s}\u001b[0m` : String(s));
}
export const color = {
  green: wrap('32'),
  red: wrap('31'),
  yellow: wrap('33'),
  cyan: wrap('36'),
  gray: wrap('90'),
  bold: wrap('1'),
  dim: wrap('2'),
};

// ---- 字符串显示宽度（中文按 2 计）----
export function displayWidth(str) {
  // 去掉 ANSI 转义序列再计算
  const clean = String(str).replace(/\u001b\[[0-9;]*m/g, '');
  let w = 0;
  for (const ch of clean) {
    const code = ch.codePointAt(0);
    // 常见 CJK / 全角区间按 2 宽度
    if (
      (code >= 0x1100 && code <= 0x115f) ||
      (code >= 0x2e80 && code <= 0xa4cf) ||
      (code >= 0xac00 && code <= 0xd7a3) ||
      (code >= 0xf900 && code <= 0xfaff) ||
      (code >= 0xfe30 && code <= 0xfe4f) ||
      (code >= 0xff00 && code <= 0xff60) ||
      (code >= 0xffe0 && code <= 0xffe6) ||
      (code >= 0x20000 && code <= 0x3fffd)
    ) {
      w += 2;
    } else {
      w += 1;
    }
  }
  return w;
}

// 按显示宽度右侧补空格
export function padEndVisual(str, width) {
  const diff = width - displayWidth(str);
  return diff > 0 ? str + ' '.repeat(diff) : str;
}

// ---- URL 拼接：去尾斜杠后拼路径，智能避免 /v1 重复 ----
export function joinUrl(base, path) {
  let b = String(base || '').trim().replace(/\/+$/, '');
  let p = String(path || '').trim();
  if (!p.startsWith('/')) p = '/' + p;
  // 若 path 以 /v1 开头且 base 已以 /v1 结尾，去掉 path 里的 /v1
  if (p.startsWith('/v1/') && /\/v1$/.test(b)) {
    p = p.slice(3); // 去掉 "/v1"
  }
  return b + p;
}

// ---- 密钥脱敏 ----
export function redact(secret) {
  if (!secret) return '(空)';
  const s = String(secret);
  if (s.length <= 10) return s.slice(0, 2) + '***';
  return s.slice(0, 6) + '***' + s.slice(-4);
}

// ---- 并发池：对 items 以 limit 并发执行 worker ----
export async function runPool(items, limit, worker) {
  const results = new Array(items.length);
  let index = 0;
  const size = Math.max(1, Math.min(limit, items.length || 1));
  const runners = new Array(size).fill(0).map(async () => {
    while (true) {
      const i = index++;
      if (i >= items.length) break;
      results[i] = await worker(items[i], i);
    }
  });
  await Promise.all(runners);
  return results;
}

// ---- 带超时的 fetch ----
export async function fetchWithTimeout(url, options, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}
