// 健康检查：向 Claude / Codex 发真实最小请求，返回可用性与延迟
import { randomUUID } from 'node:crypto';
import { joinUrl } from './util.js';

export const DEFAULT_CLAUDE_MODEL = 'claude-3-5-haiku-20241022';
export const DEFAULT_CODEX_MODEL = 'gpt-4o-mini';

// 不少中转渠道开了“客户端限制”，只放行官方 CLI 的请求特征（UA 等），
// 普通探测会被拒（如 403 channel:client_restricted），因此检测请求需模拟官方客户端
const CLAUDE_CLI_UA = 'claude-cli/2.0.14 (external, cli)';
const CODEX_CLI_UA = 'codex_cli_rs/0.50.0 (Windows 11; x86_64) WindowsTerminal';

// 结果状态：ok / auth / notfound / ratelimit / bad / timeout / network
function classify(httpStatus) {
  if (httpStatus >= 200 && httpStatus < 300) return 'ok';
  if (httpStatus === 401 || httpStatus === 403) return 'auth';
  if (httpStatus === 404) return 'notfound';
  if (httpStatus === 429) return 'ratelimit';
  return 'bad';
}

const STATUS_LABEL = {
  ok: '可用',
  auth: '鉴权失败',
  notfound: '地址错误',
  ratelimit: '限流',
  bad: '异常',
  timeout: '超时',
  network: '不通',
};

export function statusLabel(status, httpStatus) {
  const base = STATUS_LABEL[status] || status;
  if (
    (status === 'bad' || status === 'auth' || status === 'notfound' || status === 'ratelimit') &&
    httpStatus
  ) {
    return `${httpStatus} ${base}`;
  }
  return base;
}

// 从错误对象归类网络/超时
function classifyError(err) {
  if (err && (err.name === 'AbortError' || err.name === 'TimeoutError')) return 'timeout';
  return 'network';
}

// 组装单次检测的公共逻辑；流式请求收到首个数据块即判定可用，
// 避免推理慢的模型非流式等全部生成完而误报超时
async function doRequest(url, headers, body, timeoutMs) {
  const start = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const resp = await fetch(url, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    const status = classify(resp.status);
    if (status === 'ok') {
      if (body.stream && resp.body) {
        // 读到首个流式数据块就算成功，随后取消下载
        const reader = resp.body.getReader();
        await reader.read();
        reader.cancel().catch(() => {});
      }
      return { status, httpStatus: resp.status, elapsedMs: Date.now() - start, message: '', url };
    }
    let message = '';
    try {
      message = (await resp.text()).slice(0, 300);
    } catch {
      message = '';
    }
    return { status, httpStatus: resp.status, elapsedMs: Date.now() - start, message, url };
  } catch (err) {
    return {
      status: classifyError(err),
      httpStatus: 0,
      elapsedMs: Date.now() - start,
      message: err.message || String(err),
      url,
    };
  } finally {
    clearTimeout(timer);
  }
}

// Claude 检测：POST {base}/v1/messages
export async function checkClaude(target, opts = {}) {
  const model = opts.model || target.model || DEFAULT_CLAUDE_MODEL;
  const url = joinUrl(target.baseUrl, '/v1/messages');
  const headers = {
    'content-type': 'application/json',
    'anthropic-version': '2023-06-01',
    authorization: `Bearer ${target.key}`,
    'x-api-key': target.key,
    'user-agent': CLAUDE_CLI_UA,
    'x-app': 'cli',
  };
  const body = {
    model,
    max_tokens: 1,
    stream: true,
    messages: [{ role: 'user', content: 'hi' }],
  };
  const r = await doRequest(url, headers, body, opts.timeout || 20000);
  return { ...r, model };
}

// Codex 检测：按 wireApi 打 /responses 或 /chat/completions
export async function checkCodex(target, opts = {}) {
  const model = opts.model || target.model || DEFAULT_CODEX_MODEL;
  const wireApi = (target.wireApi || 'responses').toLowerCase();
  const headers = {
    'content-type': 'application/json',
    authorization: `Bearer ${target.key}`,
    'user-agent': CODEX_CLI_UA,
    originator: 'codex_cli_rs',
    'openai-beta': 'responses=experimental',
    session_id: randomUUID(),
  };

  let url;
  let body;
  if (wireApi === 'chat') {
    url = joinUrl(target.baseUrl, '/chat/completions');
    body = {
      model,
      max_tokens: 1,
      stream: true,
      messages: [{ role: 'user', content: 'hi' }],
    };
  } else {
    url = joinUrl(target.baseUrl, '/responses');
    body = {
      model,
      input: 'hi',
      stream: true,
      store: false,
      max_output_tokens: 16,
    };
  }
  const r = await doRequest(url, headers, body, opts.timeout || 20000);
  return { ...r, model, wireApi };
}

// 统一分发
export async function checkTarget(target, opts = {}) {
  if (target.appType === 'claude') return checkClaude(target, opts);
  if (target.appType === 'codex') return checkCodex(target, opts);
  return {
    status: 'network',
    httpStatus: 0,
    elapsedMs: 0,
    message: `未知类型: ${target.appType}`,
    url: target.baseUrl,
  };
}
