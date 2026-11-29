# 图灵 TuLing · AI 地图与旅行沙盒

> 一款 **自托管、苹果地图质感、万能 MCP 沙盒驱动、支持任意大模型（DeepSeek 等）** 的个人 AI 旅游规划、多人协作分享与足迹打卡软件。

支持 **Web 网页端**、**Windows 原生桌面端（Tauri 2.0）** 与 **24 小时服务器（1Panel / Docker Compose）** 一键部署。

---

## 核心特性

### 1. 苹果地图质感画布 & 坐标自动纠偏
- 全屏 3D 矢量地图 + 毛玻璃悬浮卡片 + 丝滑镜头飞行（`flyTo`）+ 右下角 **3D / 2D 视角切换** 与指南针复位。
- 抽象 `MapAdapter` 双引擎：**高德地图 3D 苹果风**（国内首选）与 **MapLibre GL**（免 Key / 国际通用）随时切换。
- 内置高精度 **`WGS-84 ↔ GCJ-02 ↔ BD-09`** 自动坐标纠偏引擎（回转误差 < 0.1 米），换底图、混用多平台数据源不漂移。

### 2. 万能 MCP 沙盒 + 任意 OpenAI 兼容大模型
- **灵活大模型网关**：只需填写 `Base URL + API Key + Model Name`，支持 DeepSeek、OpenAI、通义千问、Gemini、本地 Ollama 等多模型共存与一键测试。
- **标准 MCP 沙盒预设模板**：内置高德地图官方 MCP、百度地图官方 MCP、Tavily 联网搜索 MCP 及自定义远程 HTTP/SSE/Stdio MCP 接入，填 Key 即用。
- **双向地图控制**：提供 **自动标点** 与 **手动确认** 双模式；询问当地美食/景点时自动挂载**高德真实门店实景图**。

### 3. 智能路线规划与效率工具
- **真实贴路轨迹 & 交通耗时**：路线中点直接显示交通方式、距离与时间，自动调用高德路网贴路绘制（遇湖泊/江河绕路自动提示切换驾车），支持自定义交通工具、备注与锁定距离。
- **通用拖拽排序**：基于 Pointer 事件支持同天、跨天（直接拖至顶部 `Day N` 标签）丝滑排序。
- **AI 一键整理多日路线**：新增空白天数后，AI 按地理片区与松弛节奏重新分配全部地点并输出舒适度评估。
- **文字 / 链接一键落图**：粘贴攻略正文或网页链接，AI 自动提取地点、核实坐标、挂实景图并按片区聚类落图。
- **行程「动线体检官」**：自动检测折返绕路、单日“特种兵”超负荷与博物馆周一闭馆风险，支持 2-opt 一键顺路重排。

### 4. 多人免登录分享 & 高颜值海报工坊
- **零门槛微信分享**：一键生成 `/share/:token` 链接（可选访问口令与有效期），朋友免注册、免装 App 即可看交互地图、唤起高德导航，协作模式下支持 **❤️ 点赞投票、💬 留言备注与 SSE 实时同步**（严格隔离管理员 Key 与隐私配置）。
- **高颜值旅行海报工坊**：内置苹果极简白 / 日落暖阳手账 / 午夜电影大片 3 套主题，自动嵌入**高德 2x 真实路网静态地图**与实景照片，支持预览成图与一键下载 2x 超清 PNG，以及 Markdown 行程单导出。

### 5. 足迹打卡地图 & 照片 EXIF 自动还原轨迹
- 顶部一键切换 **「规划 | 足迹」** 双视图，行程内任意地点一键打卡并上传个人实拍照片墙。
- **照片 EXIF 一键还原**：批量拖入手机原图，浏览器本地解析 GPS 坐标与拍摄时间，经高德逆地理编码自动反查城市与地标，一键按时间线点亮足迹地图。
- **离线本地缓存**：自动缓存行程与足迹快照，旅途中无网也能离线查看。

---

## 技术栈与目录结构

```text
├── packages/shared     # 共享 TypeScript 类型、WGS84/GCJ02/BD09 坐标纠偏引擎、MCP/LLM 预设模板
├── apps/server         # Node.js v24 + Hono + 内置 node:sqlite + @modelcontextprotocol/sdk + OpenAI SDK
├── apps/web            # React 19 + Vite + TypeScript + Tailwind CSS v4 + MapLibre GL + 高德 JS API 2.0
├── apps/desktop        # Tauri 2.0 Windows 原生桌面端（后续可扩展 Android）
├── docs/ARCHITECTURE.md # 完整产品与架构设计蓝图
├── Dockerfile.server   # 服务端容器构建文件
└── docker-compose.yml  # 适用于 1Panel / Docker Compose 一键部署
```

---

## 快速开始

### 环境要求
- **Node.js >= 22**（推荐 Node 24，使用内置 `node:sqlite`，零原生编译依赖）
- **pnpm >= 10**
- （可选，仅打包 Windows 桌面端需要）Rust + Visual Studio C++ Build Tools

### 1. 本地运行（Web 端）

```bash
pnpm install
pnpm dev
```

启动后访问：`http://localhost:5173`（后端 API 运行在 `http://127.0.0.1:3456`）。

### 2. 运行 / 打包 Windows 原生桌面软件（Tauri 2.0）

```bash
# 开发调试（支持热更新，需同时运行 pnpm dev:server）
pnpm dev:desktop

# 打包正式 Windows .exe / .msi 安装包
pnpm build:desktop
```

### 3. 部署服务端到 24 小时服务器（1Panel / Docker Compose）

```bash
docker compose up -d --build
```

数据与上传的旅行照片会自动持久化在 `./server-data` 目录。

### 4. 配置密钥（打开软件右上角「设置」）
1. **大模型配置**：选择 DeepSeek 或其他 OpenAI 兼容预设，填入 API Key 并测试连通性；
2. **万能 MCP 沙盒**：选择「高德地图官方 MCP」，填入高德开放平台 **「Web 服务」Key**（同时自动赋能实景图补全、真实路网测距、海报真地图与照片 EXIF 逆地理编码）；
3. **地图底图**：切到「高德地图 3D 苹果风」，填入高德 **「Web 端 (JS API)」Key 与安全密钥** 即可。

---

## 运行测试与构建

```bash
pnpm test
pnpm build
```
