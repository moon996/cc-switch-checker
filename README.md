# relay-check

![license](https://img.shields.io/badge/license-MIT-blue.svg)
![node](https://img.shields.io/badge/node-%3E%3D18-brightgreen.svg)
![platform](https://img.shields.io/badge/platform-Windows%20%7C%20macOS%20%7C%20Linux-lightgrey.svg)

一键检测 AI 中转站对 **Claude** 与 **Codex** 的真实可用性。自动读取 [cc-switch](https://github.com/farion1231/cc-switch) 里已配置的渠道，也支持手动录入，向各站发送真实的最小请求并以表格展示可用性、延迟、所用模型。

> 面向自己已经在用的中转站做健康巡检，快速看出「哪个站现在能用、延迟多少、支持 Claude 还是 Codex」。

## 特性

- **一键检测**：双击 `check.bat` / `一键检测.bat` 即可，或命令行运行。
- **两大来源**：自动读取 cc-switch 数据库中的全部渠道 + 手动录入列表。
- **真实探测**：Claude 走 `/v1/messages`，Codex 按 `wire_api` 走 `/responses` 或 `/chat/completions`，用流式首包判活。
- **智能适配**：自动套用渠道自身配置的模型；模拟官方 CLI 请求特征，规避「客户端限制」类中转站的误拦。
- **清晰结果**：按域名聚合，一站一行；显示名称、Claude/Codex 状态、延迟、所测模型、来源；并给出延迟最低的路由推荐。
- **状态细分**：可用 / 鉴权失败 / 地址错误 / 限流 / 异常 / 超时 / 不通，附 HTTP 状态码。
- **忽略列表**：支持模糊匹配跳过指定站点。

## 示例输出

```text
中转地址              名称               Claude                     Codex                 来源
k40.example.cn        公益站           ✓ 9328ms claude-opus-4-8   —                     cc-switch
foo.example.com       My Codex           —                          ✓ 3202ms gpt-5.6-sol  cc-switch
bar.example.com       My Claude          ✗ 403 鉴权失败 claude-*   ✗ 520 异常 gpt-*        cc-switch

汇总: Claude 1/2 可用   Codex 1/2 可用
路由推荐（延迟最低的可用站点）:
  Claude: k40.example.cn  (9328ms, claude-opus-4-8)
  Codex : foo.example.com  (3202ms, gpt-5.6-sol)
```

> 实际输出带 ANSI 颜色：可用绿色、失败红色；上表为脱敏示意。

## 环境要求

- Node.js 18+（推荐 20），使用原生 `fetch`。
- 唯一运行依赖 [`sql.js`](https://sql.js.org/)（纯 WASM，免原生编译，跨平台）。

## 安装

```bash
git clone <this-repo>
cd relay-check
npm install
```

## 使用

```bash
# 一键检测（默认读取 cc-switch + 手动列表）
node src/index.js
# 或 Windows 下双击 check.bat / 一键检测.bat

# 只测其中一种
node src/index.js --claude-only
node src/index.js --codex-only

# 机器可读输出（密钥自动脱敏）
node src/index.js --json
```

### 检测选项

| 选项 | 说明 |
| --- | --- |
| `--source <all\|cc-switch\|manual>` | 数据来源，默认 all |
| `--claude-only` / `--codex-only` | 只测某一类型 |
| `--timeout <ms>` | 单请求超时，默认见 config.json |
| `--concurrency <n>` | 并发数，默认 8 |
| `--claude-model <id>` / `--codex-model <id>` | 覆盖测试模型 |
| `--db <path>` | 指定 cc-switch.db 路径 |
| `--config <path>` | 指定配置文件路径 |
| `--ignore <a,b,...>` | 忽略地址/名称包含关键字的站点（模糊匹配） |
| `--json` | 输出 JSON |

### 手动录入

```bash
node src/index.js add --name 站名 --url https://api.example.com --key sk-xxx --types both
node src/index.js list
node src/index.js remove 站名
```

手动列表保存在 `~/.relay-check/stations.json`，格式见 [`stations.example.json`](./stations.example.json)。

## 配置文件

根目录 `config.json` 设定默认行为，**命令行参数优先级最高**。查找顺序：`--config` > 环境变量 `RELAY_CHECK_CONFIG` > `~/.relay-check/config.json` > 程序目录 `config.json`。

```json
{
  "source": "all",
  "timeout": 60000,
  "concurrency": 8,
  "claudeOnly": false,
  "codexOnly": false,
  "claudeModel": "",
  "codexModel": "",
  "db": "",
  "json": false,
  "ignore": []
}
```

## 隐私声明

- 本工具**完全在本地运行**，不含任何遥测、上报或第三方数据收集。
- 中转地址与 API Key 仅从你本机的 cc-switch 数据库（只读）与 `~/.relay-check/stations.json` 读取，**只用于向你自己的中转站发起检测请求**。
- 检测请求只发往你配置的中转地址本身，不发往任何其他服务器。
- `--json` 输出及日志中的密钥一律脱敏，不会写出明文 Key。
- 仓库已通过 `.gitignore` 排除数据库文件、`stations.json`、临时文件等，避免误提交密钥。

## 免责声明

本工具仅用于检测你**自己有权使用**的中转站的可用性。请合理使用、控制检测频率，遵守各中转站的服务条款；请勿用于批量扫描、探测他人服务或任何未经授权的用途。使用本工具产生的后果由使用者自行承担。

## License

[MIT](./LICENSE)
