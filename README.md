# EMBERBLADE · 血月烬刃

> 实时俯视角暗黑血月动作肉鸽网页游戏（灵感源自 *Hades II* 与 *Mina the Hollower*）

🎮 **在线试玩**：https://emberblade-797472527328.us-west1.run.app

## 核心特色

- **60Hz 高燃动作手感**：`WASD` 走位、按住连打三段流光连斩、顿帧输入锁存（不吞键）、**挥斩弹反敌方弹幕（3× 伤害 + 55ms 顿帧）**、**潜地无敌穿弹幕并破土震晕**、**幻影无敌冲刺触发极限闪避子弹时间（2.5× 必暴）**、`Q` 血月奥义与 `D → SSS!` 风格评级。
- **3 把开局即玩兵器**：断月太刀 / 疾风双刃 / 焦土巨镰，各自独立三段帧数据、锻炉改造与奥义。
- **实体双门肉鸽构筑**：清房后地图上方开启两扇实体传送门，支持 24 种四系元素神佑（炽炎 / 雷殛 / 霜刃 / 血月）、3 种双重神佑合成、6 种高风险整活混沌契约、9 项锻炉改造与黑市商店。
- **3 大幕 Boss + 无尽血月模式**：焦铁屠夫（Act I）、双生雷傀（Act II）、血月君王（Act III 多阶段血月蚀变）+ 无尽模式与本地自动存档/图鉴。
- **2.5D 风格化光影与程序化音频**：离线烘焙类 PBR 受光斜边玄武岩、斜向体积光束与火星微尘、浅血水洼实时平面倒影与水波纹、外围地牢薄雾 + 极限闪避/弹反瞬间景深，以及零外部素材的 Web Audio 合成音效与自适应 BGM。
- **全端操控体验**：桌面键鼠 + 纯键盘智能索敌辅助；手机竖屏/小屏/横屏专属**右手扇形弧线键位**（大号主攻弹反键 + 8点闪避充能豆 + 10点半潜地冷却环 + 12点满能奥义灯塔，支持三档键位尺寸预设）。

## 操作指南

| 操作 | 电脑键鼠 / 键盘 | 手机触屏 |
| --- | --- | --- |
| 移动 | `W A S D` / 方向键 | 左下虚拟摇杆（多指并发） |
| 三段连斩 & 弹反 | `鼠标左键` / `J`（支持按住连打） | 右下主位「斩 / 弹反」（弹幕逼近亮青提示） |
| 潜地突袭破土 | `鼠标右键` / `K` | 10 点半「潜地」 |
| 幻影冲刺 & 极限闪避 | `Space` / `Shift` | 8 点位「闪避」 |
| 血月奥义 | `Q` | 12 点位「奥义」 |
| 暂停 / 构筑检视 / 重开 | `Esc` 或 `P` 暂停，`R` 快速重开 | 右上暂停按钮或点击神佑栏 |

## 本地开发与测试

```bash
npm install
npm run dev        # 启动本地开发服务器
npm run typecheck  # TypeScript 类型检查
npm test           # 运行 Vitest 全量自动化测试（48 项）
npm run build      # 构建生产包至 dist/
npm start          # 启动 Node.js 生产静态服务（默认端口 8080）
```

## 重新部署到 Google Cloud Run

```bash
npm run build && npm prune --omit=dev
CLOUDSDK_CORE_INTERACTIVE_UX_STYLE=OFF gcloud alpha run deploy emberblade \
  --project=inspiring-bonbon-3ds98 \
  --source . --no-build --base-image=nodejs22 --run-upload \
  --region=us-west1 --allow-unauthenticated \
  --max=1 --no-cpu-boost \
  --labels=managed-by=antigravity --quiet
```
