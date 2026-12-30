# OZON 工作台（协作仓库）

OZON 跨境电商运营工作台的独立源代码协作仓库，基于 Next.js（`vinext`）+ Vite + Cloudflare Workers / D1 构建；仓库仅包含源代码与离线测试脚本，不含生产业务数据库、原始账本或访问密钥。

## 核心功能模块

| 模块 | 主要能力 | 核心入口 |
| :--- | :--- | :--- |
| 经营分析 | 销售与利润报表、广告投放与定时规则、退货与移出明细（含原因占比）、账单核对、每日销量趋势 | `public/native-report.js`、`app/advertising.tsx`、`app/returns-panel.tsx`、`app/order-monitor.tsx` |
| 商品与库存 | 多店铺库存与可售天数监控、补货建议与在途计划、无日销/滞销预警、FBO 供货单、SKU 分类与成本档案 | `app/inventory-panel.tsx`、`app/replenishment.tsx`、`app/inactivity.tsx`、`app/sku-category-manager.tsx` |
| 价格与批量改价 | 网站价/促销价监控、目标价与厂家控价、毛利/费用测算、批量与定时改价预览及审批 | `app/prices.tsx`、`app/bulk-price-actions.tsx`、`app/target-price-editor.tsx` |
| 权限与系统设置 | 独立账号体系、分店铺改价授权、页面访问记录、补货策略配置、云端日报同步 | `worker/login.ts`、`app/account-permissions.tsx`、`app/access-log-viewer.tsx`、`app/strategy-page.tsx` |

## 技术栈与目录结构

- **运行环境**：Node.js `>= 22.13.0`（GitHub Actions CI 使用 Node 24）
- **前端与构建**：React 19、Next.js 16（`vinext`）、Vite 8、`@base-ui/react`、`lucide-react`、`exceljs`
- **服务端与存储**：Cloudflare Workers（`@cloudflare/vite-plugin`、`wrangler`）、Cloudflare D1 + Drizzle ORM

| 目录 / 文件 | 说明 |
| :--- | :--- |
| `app/` | 工作台前端页面、样式与 API 路由（`app/api/*`） |
| `lib/` | 业务领域逻辑、利润/补货/改价计算、报表解析与导出 |
| `worker/` | Worker 入口与全局登录鉴权网关（`index.ts`、`login.ts`） |
| `db/`、`drizzle/` | D1 数据表定义与 SQL 迁移文件 |
| `public/` | 嵌入式报表脚本/样式（`native-report.js`、`unified.css` 等）与哈希清单 `native-report.manifest.json` |
| `scripts/` | 本地构建、D1 初始化、清单校验与离线自动化测试（`test-*.mjs`） |
| `.github/workflows/ci.yml` | PR 与 `main` 分支离线质量门禁 |

## 本地开发与验证

```bash
# 安装依赖
npm ci

# 本地开发
npm run dev

# 构建并在本地 Wrangler（临时 D1）运行
npm run build
npm run start
```

提交 PR 前请确认以下离线检查全部通过（与 `.github/workflows/ci.yml` 保持一致）：

```bash
npm run check:manifest
npm run lint
npm test
npm run build
npm exec --offline -- tsc --noEmit
```

- `npm test` 会自动构建并在本地临时 D1 上运行 `scripts/test-*.mjs` 全部 6 组离线测试（覆盖登录、库存账本、集群同步、广告定时、商品关联与发货门槛），不连接线上账本或真实 Ozon 接口。
- 凡修改 `public/` 下受清单管理的静态资源（`native-report.js`、`native-report.css`、`unified.css`、`report-layout.css`），必须同步更新 `public/native-report.manifest.json` 对应的 SHA-256 前 12 位哈希，否则 `npm run check:manifest` 会报错。

## 协作流程与安全红线

1. 从 `main` 新建分支，提交功能修改并创建 Pull Request。
2. 仅在本地开发环境与模拟数据下测试，**严禁调用真实 Ozon 改价、广告或下单接口**。
3. 审查并确认 CI 通过后合并至 `main`，由站点所有者同步、验证并发布到线上站点；GitHub 提交本身不会自动部署线上站点。
4. 发布后反向同步实际线上代码差异，保持 `main` 与已发布版本一致；发生冲突时通过 PR 合并，禁止强制推送覆盖未合并的修改。
5. `.env.example` 仅为本地配置示例，**严禁提交** `.env`、`.dev.vars`、密钥、真实店铺凭据、数据库文件、Excel 账本或生产快照。
6. `.openai/hosting.json` 仅保留服务绑定模板；发布时在授权部署工作区恢复原 Sites 项目标识，避免协作者无意指向生产站点。业务数据同步与代码版本同步分开管理。

## 独立账号登录与部署说明

正式启用自有登录前，站点所有者需确认托管层允许匿名请求到达 Worker（若托管层强制要求先登录 ChatGPT，应用无法在外层认证前展示自有登录页）。所有动态路由必须经过 `worker/index.ts`，不可直接对外暴露框架处理器或开发服务器。

1. 保留原 `DB` 绑定、账本迁移及 `LEDGER_OWNER_EMAIL`（该邮箱为登录管理员，由部署方核对，切勿将已有员工账号改作所有者）。在托管端密钥设置中写入至少 32 位随机字符的 `LOGIN_SETUP_SECRET`，切勿写入仓库。
2. 在 HTTPS 下打开 `/auth/setup`，输入管理员邮箱、初始化密钥和自定密码；初始化成功后立即删除 `LOGIN_SETUP_SECRET`。已有管理员时不可重复初始化，系统无默认密码及公开注册入口。
3. 在 `/auth/login` 登录，进入「网站设置 → 登录账号管理」（或直接访问 `/auth/accounts`）创建员工、重置密码或启停账号。仅向可信人员开户并线下核实邮箱；所有员工可查看业务账本，新增普通员工默认仅有读取及页面访问记录权限。
4. 已绑定的工作台所有者沿用原内部 ID；新账号使用独立 ID，旧系统按 ID 绑定的员工权限需人工复核、不自动转移。停用和重置密码会立即撤销该员工已有会话，但不会取消已创建的后台任务。登录管理与改价授权相互独立。
5. 会话有效期为 8 小时，可通过「网站设置 → 退出登录」主动撤销当前会话。账号、会话与登录限次记录分别存于 D1 的 `wb_users`、`wb_sessions` 和 `wb_attempts`，仅保存加盐 `PBKDF2-SHA256` 密码摘要和会话令牌摘要。请妥善保护数据库备份，并在生产环境确认密码计算的 CPU 配额与登录限流策略。
6. 本地可运行 `npm ci && npm run check:manifest && npm test && npm exec --offline -- tsc --noEmit` 验证已构建的 Worker 与登录流程（使用临时 D1，不连接线上账本或 Ozon）。


### 云端日报

管理员可在侧栏选择日期和模块，每次最多 31 天。任务使用站点已配置的 Seller 或 Performance 凭据，按店铺、日期和模块分片。授权页面通过同源 POST 驱动云端任务，关闭工作台后尚未处理的分片会在管理员再次打开工作台时继续。无需运行本机服务或配置 SYNC_VERIFY_KEY。

- 所有分片成功后，D1 在同一事务中检查原账本版本、任务状态和分片数量，再按日期、店铺和模块替换日报。取消或失败不会发布半批数据。
- 销售采用 UTC 日期的 FBO/FBS 非取消订单，计费采用按日流水，退货采用莫斯科时间的物流退货日期。广告采用活动日报，未分摊至 SKU。只汇总实际已同步的范围。
- 销售、退货、广告页面可切换原账本和云端日报。原账本及其导出保持独立。云端日报不计算历史成本分摊和结算毛利。
- 离线测试使用临时数据库及模拟接口，覆盖并发提交、跨日期失败回滚、广告数据和权限检查。
