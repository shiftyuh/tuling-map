# 个人 AI 旅游规划与足迹地图软件 · 产品全览与技术架构蓝图

> **项目定位**：一款**自托管、苹果地图质感、万能 MCP 沙盒驱动、支持任意大模型（DeepSeek 等）**的个人 AI 旅游规划、多人分享与足迹打卡软件。
> **形态路线**：24 小时个人服务器后端 + Windows 桌面软件（原生带网页分享版） → 后续无缝打包 Android 端。

---

## 一、产品核心定位与备选命名

相比商业封闭软件（如圆周旅迹、Mindtrip），本软件的核心不可替代价值在于**完全掌控与高度可插拔**：

| 维度 | 商业封闭旅行软件 | 本项目（开放沙盒自托管） |
| :--- | :--- | :--- |
| **大模型引擎** | 绑定平台内置模型，需充会员 | 任意 OpenAI 兼容模型（DeepSeek / Gemini / Claude / 本地模型），填 Key 即用 |
| **外部平台能力** | 封闭黑盒，平台给什么用什么 | **标准 MCP 沙盒 + 预设大厂模板**（高德 / 百度 / 天气 / 搜索等随插随用） |
| **地图底图** | 单一固定底图 | 抽象地图适配层 + **自动坐标纠偏**，国内高德苹果风起步，国际无缝切 MapLibre |
| **数据主权与同步** | 存在厂商云端 | 存在个人 **24 小时服务器**，Windows / 网页 / 安卓实时同步，朋友免登录查看 |

**备选软件名称（可随时更换）**：
- **拾途 / AtlasFlow**：偏旅行收集与流动路线感
- **RoamBox（漫游沙盒）**：直切“旅游 + 沙盒接口”的核心基因
- **PinNote / 迹图**：偏地图标点、攻略与足迹记录

---

## 二、功能全览（已确认核心 + 值得新增的加分功能）

### 1. 已确认核心模块

#### 模块 A：苹果地图质感画布（Map Canvas）
- **视觉体验**：全屏无边框 3D 矢量地图 + 半透明毛玻璃悬浮卡片（Glassmorphism）+ 圆角气泡标记 + 丝滑镜头飞行过渡（`flyTo` / 俯仰角切换）。
- **底图架构**：
  - V1 首发：**高德地图 JS API 2.0** + 定制低饱和度“苹果风”矢量样式（隐藏杂乱商业广告标、开启柔和 3D 建筑）。
  - 预留 `MapAdapter` 接口，后续支持一键切换 **MapLibre GL（国际矢量地图）**、百度地图、卫星图等。
- **坐标自动纠偏引擎**：底层内置 `WGS-84`（国际 GPS）↔ `GCJ-02`（高德/腾讯）↔ `BD-09`（百度）全自动转换，确保换底图、混用多家 MCP 数据时**标点零漂移**。

#### 模块 B：万能工具沙盒（Universal MCP Hub）
- **标准协议支持**：内置标准 MCP Client，支持 **Streamable HTTP / SSE 远程服务** 及 **Stdio 本地进程**。
- **开箱即用预设模板**：提供可视化模板表单，填入对应大厂 API Key 即可一键启用：
  - 高德地图官方 MCP（POI 搜索、周边查询、驾车/公交/步行/骑行路线、天气）
  - 百度地图官方 MCP
  - 联网搜索 MCP（如 Tavily / Bocha / Brave Search，用于查最新网红店与避雷贴）
  - 网页抓取 / 天气 / 汇率等自定义 MCP 扩展位
- **连通性自检**：设置页支持一键测试每个 MCP 工具是否可用、列举其暴露的工具列表并单独开关。

#### 模块 C：灵活大模型网关（LLM Gateway）
- **极简配置**：仅需填写 `名称`、`Base URL`、`API Key`、`Model Name`（完全兼容 OpenAI 协议）。
- **多模型共存与场景路由**：可同时保存多个模型配置（如首发配置 **DeepSeek-Chat** 做快速对话、**DeepSeek-Reasoner** 做复杂多日路线统筹，后续随时添加 Gemini / Claude / Qwen 等），界面一键切换。

#### 模块 D：AI 规划与双向地图交互
- **双模式地图控制（自由切换）**：
  - **自动模式**：AI 边分析边调用内置“画布动作”，直接在地图上标点、连线、按天分色并移动镜头。
  - **确认模式**：AI 不直接改地图，先输出带图片的推荐卡片；点击 **「+ 加入地图」** 后再落图；同时支持完全手动在地图上选点、拖拽调整顺序。
- **本地美食 & 特色图文推荐**：
  - 询问当地最火热的食物时，AI 生成推荐理由，后端自动通过 **高德 POI 详情接口拉取真实门店实景图（`photos`）** 或补充图源挂载到卡片上，杜绝大模型编造失效图片链接。
- **地图视野感知提问**：软件自动把当前地图屏幕中心点与可见范围传给 AI，支持直接问“我现在看的这片区域有什么夜宵/咖啡店？”。

#### 模块 E：文字 + 链接一键落图
- **双入口解析**：直接粘贴一整段攻略文字，或粘贴网页/公众号/游记链接。
- **自动化流水线**：服务器抓取网页正文 → 大模型提取所有地点/餐厅与推荐理由 → 调用地图接口核实真实坐标并自动纠偏去重 → 按地理位置远近自动聚类成 Day 1 / Day 2 / Day 3 路线。
- **风控兜底**：遇到需要登录的强反爬链接（如部分小红书/抖音短链）时，自动提示一键复制全文粘贴，保证 100% 可用。

#### 模块 F：多人一起看 & 协作分享
- **免登录网页分享**：点击「分享行程」生成专属短链（支持可选 4 位访问口令、有效期开关）。朋友在微信里点开即可看苹果风交互地图、图文攻略与每日路线，无需下载软件、无需注册。
- **轻协作模式**：开启协作后，同行朋友可在网页里给地点点赞投票、写留言备注、往候选池加地点，通过 WebSocket 与桌面端实时同步。
- **严格安全隔离**：分享链接仅暴露该行程的公开数据，绝对隔离 DeepSeek Key、高德 Key、MCP 配置及其他私人足迹。

#### 模块 G：足迹地图与打卡（中后期演进）
- 打卡去过的地点（记录时间、星级评分、一句话心得、上传实拍图）。
- 自动点亮去过的省份/城市，生成个人足迹统计面板与旅行时间轴。

---

### 2. 已确认纳入的加分功能与延后项

| 功能 | 解决的真实痛点 | 状态与阶段 |
| :--- | :--- | :---: |
| **1. 行程“动线体检官”** | 一键检测：是否走回头路、单日耗时是否超负荷、景点周一闭馆提醒、雨天室内备选 | ✅ 已纳入（Phase 2） |
| **2. 一键唤起手机导航 & 导出** | 点击景点直接唤起高德/百度/苹果地图导航；导出精美长图海报或 Markdown/PDF | ✅ 已纳入（Phase 2） |
| **3. 照片 EXIF 自动还原足迹** | 批量拖入手机原图，自动读取 GPS 经纬度与拍摄时间，自动纠偏并还原整趟旅程轨迹与照片墙 | ✅ 已纳入（Phase 3） |
| **4. 离线行程包缓存** | 出国/进山无信号时离线查看行程文字、卡片与路线坐标 | ✅ 已纳入（Phase 3/4） |
| **5. 人均预算估算 & 同行 AA 记账** | AI 估算人均开销；同行分享页附带极简 AA 记账分摊 | 🕒 后续迭代（Backlog） |

---

## 三、系统技术架构与核心流转

### 1. 总体四层架构图

```mermaid
flowchart TB
    subgraph Client["客户端层 (React + TypeScript + Tailwind CSS)"]
        Win["Windows 桌面端 (Tauri 2.0)"]
        Web["网页分享/协作端 (免登录浏览器)"]
        Android["Android 客户端 (Tauri 2.0 后期复用)"]
        UI["苹果风毛玻璃 UI + 双向地图控制"]
        MapAdapter["MapAdapter 地图抽象层 (高德 3D 苹果风 / 后期 MapLibre)"]
        UI --> MapAdapter
    end

    subgraph Server["24 小时个人服务器 (后端服务 + WebSocket)"]
        API["REST API & SSE 流式对话 & WS 实时协作"]
        Auth["管理员鉴权 & 分享口令安全隔离"]
        LLM["LLM Gateway (DeepSeek / OpenAI 兼容多模型)"]
        MCPHub["Universal MCP Hub (内置高德/百度/搜索预设模板)"]
        Coord["坐标自动纠偏模块 (WGS-84 / GCJ-02 / BD-09)"]
        Extractor["链接抓取 & 文字提取 & POI 实景图补全"]
        DB[("SQLite 数据库 (后期无缝切 PostgreSQL)")]
    end

    Win & Web & Android --> API
    API --> Auth
    API --> LLM
    LLM <--> MCPHub
    MCPHub --> Coord
    API --> Extractor
    Extractor --> Coord
    API --> DB
```

### 2. AI 规划 + 真实图文 + 双向地图联动时序

```mermaid
sequenceDiagram
    actor User as 用户
    participant MapUI as 苹果风地图画布
    participant Server as 个人服务器后端
    participant LLM as DeepSeek / 任意大模型
    participant MCP as 万能 MCP 沙盒 (高德等)

    User->>MapUI: 输入“成都本地人最火的小吃，帮我排半天路线”
    MapUI->>Server: 发送消息 + 当前地图视野坐标 + 标点模式(自动/确认)
    Server->>LLM: 注入系统提示词 + 可用 MCP 工具 + 地图动作工具
    LLM->>Server: 发起 Tool Call (搜成都热门小吃 POI & 算顺路耗时)
    Server->>MCP: 转发至高德官方 MCP / Web API
    MCP-->>Server: 返回真实地点、坐标、营业时间与实景照片 URL
    Server->>Server: 自动坐标系纠偏 + 封装结构化图文卡片
    Server-->>LLM: 回传核实后的真实工具结果
    LLM-->>Server: 流式输出攻略文本 + 地图动作指令
    Server-->>MapUI: SSE 推送图文回答卡片 + 地图指令
    alt 自动标点模式
        MapUI->>MapUI: 自动在地图标点、画路线并平滑 flyTo
    else 手动确认模式
        MapUI->>User: 展示带实景图的卡片，点击“+ 加入地图”后落图
    end
```

### 3. 核心数据模型概览

```mermaid
erDiagram
    TRIPS ||--o{ TRIP_DAYS : "包含多天"
    TRIP_DAYS ||--o{ PLACES : "按顺序排列"
    TRIPS ||--o{ SHARE_LINKS : "生成分享"
    PLACES ||--o{ PLACE_VOTES : "多人点赞/备注"
    PLACES ||--o{ CHECK_INS : "足迹打卡"

    TRIPS {
        string id PK
        string title
        string destination_city
        string map_engine
        datetime created_at
    }
    TRIP_DAYS {
        string id PK
        string trip_id FK
        int day_index
        string color_hex
        string summary
    }
    PLACES {
        string id PK
        string day_id FK
        string name
        string category
        float lng_wgs84 "统一基准坐标"
        float lat_wgs84 "统一基准坐标"
        string photos_json "真实图片列表"
        string notes
        int sort_order
        string status "planned / candidate / visited"
    }
    SHARE_LINKS {
        string token PK
        string trip_id FK
        string permission "read / collaborate"
        string passcode_hash
        datetime expires_at
    }
    LLM_PROFILES {
        string id PK
        string name
        string base_url
        string api_key_encrypted
        string model_name
    }
    MCP_SERVERS {
        string id PK
        string preset_type "amap / baidu / search / custom"
        string transport "http / sse / stdio"
        string config_json
        boolean enabled
    }
```

### 4. 万能 MCP 预设模板示例

```json
{
  "presets": [
    {
      "id": "amap-official",
      "name": "高德地图官方 MCP",
      "transport": "streamable-http",
      "urlTemplate": "https://mcp.amap.com/mcp?key={{AMAP_WEB_KEY}}",
      "fields": [
        { "key": "AMAP_WEB_KEY", "label": "高德 Web 服务 Key", "secret": true }
      ]
    },
    {
      "id": "baidu-official",
      "name": "百度地图官方 MCP",
      "transport": "streamable-http",
      "urlTemplate": "https://mcp.map.baidu.com/mcp?ak={{BAIDU_AK}}",
      "fields": [
        { "key": "BAIDU_AK", "label": "百度地图服务端 AK", "secret": true }
      ]
    }
  ]
}
```

---

## 四、本机硬件配置与开发环境体检报告（2026-11-29 实测）

### 1. 硬件配置

| 组件 | 实测配置 | 评估 |
| :--- | :--- | :--- |
| **操作系统** | Windows 11 专业版 (Build 26200) | 原生支持 WebView2 与最新开发工具 |
| **处理器 (CPU)** | Intel Core i7-14650HX (16 核 24 线程) | 编译 Rust / Tauri、前后端同时跑毫无压力 |
| **内存 (RAM)** | 32 GB (可用 16.4 GB) | 非常充裕 |
| **显卡 (GPU)** | NVIDIA GeForce RTX 4060 Laptop GPU | WebGL 3D 矢量地图渲染极其丝滑 |
| **磁盘空间** | C 盘余 224 GB / D 盘余 469 GB / F 盘余 625 GB | 空间极其充足 |

### 2. 开发环境复检（✅ 全部就绪）

| 工具 / 环境 | 当前状态 | 实测版本 / 路径 | 说明 |
| :--- | :---: | :--- | :--- |
| **Git** | ✅ 已就绪 | `2.55.0` | 满足要求 |
| **Node.js & npm** | ✅ 已就绪 | `Node v24.18.0` / `npm 11.16.0` | 全栈 TypeScript 运行时 |
| **pnpm** | ✅ 已就绪 | `12.23.0` | Monorepo 包管理器 |
| **Rust (`rustc`/`cargo`)** | ✅ 已就绪 | `1.100.1` (`x86_64-pc-windows-msvc`) | Tauri 2.0 桌面端构建就绪 |
| **VS C++ 生成工具** | ✅ 已就绪 | `Visual Studio Community 2022` (VC Tools) | C++ 链接器就绪 |
| **Windows 10/11 SDK** | ✅ 已就绪 | `10.0.26100.0` | Windows 构建就绪 |
| **WebView2** | ✅ 已就绪 | `158.0.4370.45` | Tauri 2.0 运行时就绪 |
| **Java & ADB** | ✅ 已就绪 | `JDK 23.0.2` / `D:\platform-tools\adb.exe` | 后期安卓调试已有基础 |
| **yarn** | 🚨 避坑提醒 | 指向 Hadoop `yarn.cmd` | 全程使用 `pnpm` |
| **Android SDK / NDK** | 🕒 Phase 4 再装 | `ANDROID_HOME` 为空 | 后期打安卓 `.apk` 时安装 |

---

## 五、已拍板架构与分阶段路线图

- **技术栈**：全栈 TypeScript Monorepo（`packages/shared` + `apps/server` Node/Hono/SQLite/MCP + `apps/web` React/Tailwind/高德苹果风 + `apps/desktop` Tauri 2.0）
- **Phase 1（最小闭环 MVP）**：苹果风高德 3D 地图画布 + DeepSeek 多模型配置 + 万能 MCP 预设模板（高德） + 坐标自动纠偏 + AI 规划（自动/确认双模式 + 真实门店图文卡片） + 行程持久化
- **Phase 2（效率与多人分享）**：文字/链接一键落图 + 行程动线体检官 + 一键唤起导航 & 海报导出 + 免登录网页分享链接（口令/投票/WebSocket 实时同步） + Tauri 2.0 打包 Windows `.exe` + 部署到 24 小时服务器
- **Phase 3（足迹与多底图）**：足迹打卡与照片墙（含照片 EXIF GPS 自动还原足迹） + 多底图切换（接入 MapLibre 国际地图等） + 离线行程包缓存
- **Phase 4（移动多端 & 扩展）**：Tauri 2.0 打包 Android `.apk` + 后续预算/AA 记账等可选插件
