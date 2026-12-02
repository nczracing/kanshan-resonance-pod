# 看山同频舱 / 知乎灵魂共振器（KanShan Resonance Pod）

> **知乎黑客松 S3 · 赛道 02（AI × 陪伴与交互）**  
> 拒绝「全知老师式 AI 说教」与「静态吉祥物贴图」——将 AI 定位为「语义对齐引擎 + 情绪传递员」，通过 6 状态有限状态机（FSM）驱动 3D「刘看山」动态形象，完成「段落级跨时空知友批注漂流瓶 + 站内高赞答主观点对照 + 同频共振分享卡」闭环。

---

## 手机端

- 手机界面使用单列阅读、底部导航和段落同频页。返回阅读会回到原来的滚动位置。
- Android 安装包与单文件 HTML 预览内置 5 篇精选文章、29 个段落、29 组观点与 15 条收录批注。内置文章的信号和新批注保存在当前设备，粘贴导入的文章和相关批注保留在本次会话。正式知乎授权、在线检索和 Agnes AI 使用下方的 Next.js 服务。
- 共振卡可导出 PNG。安装包还支持 Android 系统保存和分享，手机浏览器可使用系统支持的分享能力。

### 生成离线移动版

使用 Node.js 22 或以上版本，在源码根目录运行：

```bash
npm ci --ignore-scripts
npm run build:mobile -- --html
```

`mobile-dist/` 是 Android 安装包使用的 Web 资源。`mobile-preview.html` 可直接在 Edge 或 Chrome 中打开，打开后可断网阅读。用于 Android 重打包的入口和签名说明见 [android/README.md](android/README.md)。

### 本地运行在线版

```bash
npm ci --ignore-scripts
npm run seed
npm run build
npm run start
```

服务器凭据按下文生产部署指引配置。手机访问已部署的 HTTPS 地址时会自动使用手机界面，也可在 Android 应用的「设置 → 在线服务地址」中打开。服务未配置知乎或 Agnes 时，界面按已有逻辑使用可用的本地数据和摘要。

---

## 一、技术栈与核心目录

- **前端交互**：Next.js 14 (App Router) + TypeScript + Tailwind CSS + Lucide React，使用 Canvas 生成共振卡
- **后端路由**：Next.js Route Handlers (`/api/*`)
- **数据存储**：SQLite (`better-sqlite3`，通过 `DATABASE_URL` 支持平滑迁移至 Supabase / PostgreSQL)
- **核心目录**：
  - `src/lib/db.ts`：4 张核心表（`articles`、`paragraphs`、`time_capsules`、`zhihu_viewpoint_cache`）与 SHA-256 段落指纹
  - `src/lib/zhihu.ts`：知乎开放平台接口封装 + 三层流量防降级调度器（L1 预热缓存 → L2 知乎搜索 → L3 手动直答 `< 80`/天 + Offline Demo 兜底）
  - `src/lib/fsm.ts`：刘看山 6 状态机（`GREETING` / `IDLE` / `SLEEPY` / `CONFUSED` / `TYPING` / `DRIBBLING`）集中资源清单与人设台词库
  - `public/assets/kanshan/`：3D 建模 GIF 热替换槽位

---

## 二、本地开发与数据预热启动步骤

### 1. 安装依赖
```bash
npm install
```

### 2. 配置环境变量
```bash
cp .env.example .env.local
```
> 若尚未取得知乎开放平台凭证，保持 `DEMO_FALLBACK_MODE=true` 即可完整运行离线演示模式（UI 会明确标示「离线演示模式 Demo Fallback」）。

### 3. 预热本地 SQLite 数据库与状态占位图
```bash
npx tsx scripts/seed_articles.ts
```
该脚本会自动：
- 创建 `./data/kanshan.db` 与 4 张核心表
- 写入 **5 篇**知乎精选长文、**25 个**段落指纹锚点、**65 条**跨时空时间胶囊批注与 **25 组**站内高赞正反观点对照缓存
- 在 `public/assets/kanshan/placeholders/` 生成 6 张状态占位 SVG（当真实 `.gif` 尚未放入时自动兜底）

如需重置演示数据库：
```bash
npx tsx scripts/seed_articles.ts --reset
```

### 4. 启动开发服务器
```bash
npm run dev
```
打开浏览器访问 [http://localhost:3000](http://localhost:3000)（按 `Alt + S` 可立即预览看山「瞌睡提醒」状态）。

---

## 三、3D 刘看山 GIF 热替换规范（免改代码生效）

- 未压缩的 Blender / C4D / Maya 建模工程原文件请统一放在根目录 `raw_models/`（已被 `.gitignore` 严格忽略，切勿提交大型原始工程文件到 Git）。
- 导出透明背景 GIF 后，只需按以下精确文件名放入 `public/assets/kanshan/`，刷新页面即可**零代码修改自动替换**：
  1. `greeting.gif`（打招呼 / 入舱唤醒，2.5s）
  2. `idle.gif`（待机 / 陪伴阅读，循环）
  3. `sleepy.gif`（瞌睡 / 静默防疲劳提醒，`Alt+S` 可预览）
  4. `confused.gif`（疑惑 / 收到段落信号，0.8s）
  5. `typing.gif`（打电脑 / 检索同频信号）
  6. `dribbling.gif`（运球 / 封存时间胶囊庆祝，3s）

> **防抽帧说明**：前端已统一使用原生 `<img>` 搭配 `object-contain` 并在 `next.config.mjs` 开启 `images: { unoptimized: true }`，确保 GIF 动效不被压缩成静态图。

---

## 四、校内三人团队极简 Git 分支规范

为避免三人同时修改 `src/app/page.tsx` 产生合并冲突，项目已将主页面拆分为独立组件，团队严格按以下分支分工：

| 分支名称 | 负责模块 | 主要负责文件 |
| --- | --- | --- |
| `main` | 稳定发布主干 | 仅接受通过 `npm run build` 验证的 PR 合并 |
| `feat/reading-ui` | 左侧阅读区与分享海报 | `src/components/ArticleReader.tsx`、`src/components/ResonanceShareModal.tsx`、`src/components/ArticleImportModal.tsx` |
| `feat/zhihu-api` | 数据库、三层调度器与 API | `src/lib/db.ts`、`src/lib/zhihu.ts`、`src/app/api/**`、`scripts/seed_articles.ts` |
| `feat/kanshan-3d` | 看山 6 状态机与 3D 舞台 | `src/lib/fsm.ts`、`src/components/KanshanPod.tsx`、`public/assets/kanshan/*.gif` |

### 日常协作工作流
1. **拉取对应开发分支**：
   ```bash
   git checkout -b feat/reading-ui   # 或 feat/zhihu-api、feat/kanshan-3d
   ```
2. **同步主干最新进度（减少冲突）**：
   ```bash
   git fetch origin
   git rebase origin/main
   ```
3. **提交与合并前自检**：
   - 不要修改他人分支负责的核心组件；若需调整 `src/app/page.tsx` 接口契约，先在群内对齐后由一人统一改动。
   - 推送前务必本地跑通 `npm run build`。
   ```bash
   git add .
   git commit -m "feat(reading-ui): optimize paragraph signal lamp hover state"
   git push -u origin feat/reading-ui
   ```

---

## 五、服务器生产部署指引

1. **拉取代码并安装依赖**：
   ```bash
   npm ci
   ```
2. **配置生产环境变量**：
   在服务器创建 `.env.local`，填入真实的 `ZHIHU_API_KEY`、`ZHIHU_CLIENT_ID`、`ZHIHU_CLIENT_SECRET`、`ZHIHU_OAUTH_REDIRECT_URI` 与 `AGNES_API_KEY`；若需保留离线兜底演示，可设置 `DEMO_FALLBACK_MODE=false`（或由前端右下角开关切换）。
3. **初始化生产数据库**：
   ```bash
   npx tsx scripts/seed_articles.ts
   ```
4. **构建并启动服务**：
   ```bash
   npm run build
   npm run start
   ```
   建议使用 PM2 守护进程并配合 Nginx 反向代理至 `3000` 端口：
   ```bash
   pm2 start npm --name "kanshan-pod" -- start
   ```

---

## 六、全自动 CI/CD 与阿里云 Ubuntu 一键上线清单

本项目已内置 **GitHub Actions CI/CD**（[ci.yml](.github/workflows/ci.yml) + [deploy.yml](.github/workflows/deploy.yml)）与 **本地 Git Hook 防呆检查**（`.githooks/pre-commit`）：
- 每次向 `feat/*` 推送或向 `main` 提 PR：GitHub 云端 Runner 自动执行类型检查、数据库预热验证与 `npm run build`。
- 每次合入 `main`：先由云端完成构建校验，再由驻留在阿里云服务器上的 **Self-Hosted Runner**（`[self-hosted, linux, aliyun]`）直接同步代码到 `/opt/kanshan-pod` 并平滑重启 PM2 与健康检查——**无需对外开放 SSH 22 端口，也无需配置 SSH 私钥 Secrets**，同时保留服务器上的 `.env.local` 与 `data/kanshan.db` 不被覆盖。

### 首次接入仅需 3 步：
1. **推送代码与 3 条开发分支到 GitHub**：
   ```bash
   git remote add origin <你的GitHub仓库URL>
   git push -u origin --all
   ```
2. **在阿里云 Ubuntu 服务器执行一次系统初始化**（自动装好 Node 22、PM2、Nginx 80 端口反代；若已初始化过可跳过）：
   ```bash
   sudo bash -c "$(curl -fsSL https://raw.githubusercontent.com/<你的用户名>/<仓库名>/main/scripts/server_init.sh)"
   ```
   > 同时记得在**阿里云 ECS 安全组**放行入方向 **TCP 80** 端口（无需放行 22 给 GitHub）。
3. **绑定阿里云 Self-Hosted Runner（一劳永逸）**：
   - 打开 GitHub 仓库 **Settings → Actions → Runners → New self-hosted runner**，复制页面给出的 `TOKEN`。
   - 在阿里云 Ubuntu 服务器执行：
   ```bash
   sudo bash -c "$(curl -fsSL https://raw.githubusercontent.com/<你的用户名>/<仓库名>/main/scripts/install_runner.sh)" -- <你的RUNNER_TOKEN>
   ```
   看到 Runners 页面出现绿灯 `Idle` 后，以后每次往 `main` 合入 PR 都会自动部署上线！

