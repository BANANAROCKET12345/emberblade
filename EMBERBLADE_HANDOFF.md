# EMBERBLADE 交接文档

更新：2027-01-01

## 结构

| 目录 | 作用 |
| --- | --- |
| `src/engine/` | 战斗、AI、流程、存档。只处理 960×600 的平面坐标，不依赖渲染 |
| `src/data/` | 武器、敌人、房间、神佑、永久强化（`upgrades.ts`）的数值 |
| `src/render3d/` | Three.js 渲染器，按需加载 |
| `src/render/` | Canvas 2D 渲染器，作为回退；`gameRenderer.ts` 是两者共用的接口 |
| `src/input/` | 手柄读取和菜单焦点导航 |
| `src/ui/overlays.ts` | HUD、菜单、祭坛、设置 |

## 3D 渲染流程

1. 阴影贴图，再用镜像相机画一遍场景（平面反射）
2. 主场景写入 HDR 缓冲和深度
3. `post.ts`：体积光 → 空气透视 → 景深 → 泛光 → 调色
4. `overlay.ts` 在上层 2D 画布画伤害数字、血条和准星

常调的参数：

- 每幕配色：`environment.ts` 的 `ACT_LOOKS`
- 画质档位：`renderer3d.ts` 的 `TIERS`
- 镜头：`renderer3d.ts` 的 `FOV`、`TILT` 和 `updateCamera`

40 像素等于 3D 里的 1 个单位，模型默认面向 +X。

## 角色模型（`.glb`）

主角、三位首领和六种敌人用 `public/models/` 里的骨骼模型；冲撞兽、方尖碑、分裂体仍由代码雕刻。任何模型缺失、损坏或
12 秒内没下载完，都会自动用回代码雕刻的版本。

现在的十个模型是二次元风格，全部由 `tools/models/` 里的代码生成（Blender Python）：`chars.py` 用截面放样出头、头发、衣服和武器，
`face.py` 画脸部贴图，`build.py` 绑到 `rig.glb` 骨架并导出。改造型就改 `chars.py` 后按该目录 `README.md` 的三条命令重建。
描边是同一副骨骼上的第二层反面网格（`GlbActor` 构造时加），所以每个角色多一次绘制；一刀两断时描边层跟着切开。
赛璐璐亮度有上限（`TOON_GLSL` 里的 `0.76`），否则白发白衣的首领会被泛光冲成一团白。

**换成自己的模型**（混元3D、Tripo3D、Meshy、Mixamo 等）：

1. 导出带骨骼的 `.glb`，尽量不超过 1.5 MB，贴图 512–1024 像素。
2. 覆盖同名文件，例如 `hero.glb`、`boss_iron_reaper.glb`。
3. `npm run build` 后重新部署。身高、朝向、脚底高度、动作和武器都会自动对上。

模型自带的动作优先；缺的动作从 `humanoid-anims.glb` 转接过去（骨骼名和静止姿势可以不同）。没有骨骼的模型也能显示，但只会整体倾斜。
导出时用了 Draco 压缩的要先转成普通或 Meshopt 格式，否则会用回雕刻版本。

不满意时改 `manifest.json`，不用动代码：

| 字段 | 作用 |
| --- | --- |
| `height` | 头顶高度（世界单位），角和光环不算 |
| `scale` | 在身高之外再放大 |
| `facing` | 朝向修正角度；不填时按骨骼自动判断，没有骨骼又背对镜头的填 `180` |
| `tint` / `glow` | 乘到底色和自发光上的颜色 |
| `clips` | 指定 `idle`、`run`、`attack`（可多个）、`dash`、`hit`、`death` 用哪个动作 |
| `grip` | 武器在手里的微调：`position`、`rotation`（度）、`scale` |
| `cape` | 是否画游戏自带的披风；不填时，模型里有名为 cape/cloak 的部件就不画 |
| `toon` | `true` 时用二次元赛璐璐着色（两段明暗、不吃环境高光），并加描边 |
| `outline` | 描边粗细（世界单位）；`toon` 开启时默认 `0.011`，填 `0` 关闭 |

代码：`glbAssets.ts` 负责清单、归一化、骨骼和动作匹配、动作转接、材质效果；`hero.ts` 和 `models.ts` 的 `drive` 决定播哪个动作；
`modelFiles.ts` 让下载和主脚本同时开始。上半身和下半身分两层播放，所以能边跑边砍。单文件版（`build:single`）从磁盘打开时读不到模型，会用雕刻版本。

## 动作流畅度

逻辑层的速度和招式是瞬间切换的，惯性和过渡都在渲染层补上，不影响判定和手感延迟。

- `motion.ts`（不依赖 Three.js）：`Gait` 管走跑、倒跑滞回和腿部朝向，`Balance` 管前倾、急停回弹和压弯，`swing` 是蓄力 → 挥斩 → 随势的曲线。
- `GlbActor.capture(秒数)`：切招时记下当前姿态，再融进新动作。新增招式要在 `play` 之前调用，否则会跳帧。
- 每帧的调用顺序固定为 `capture` → `play` → `step` → `wear` / `steer` / `turn` → `settle`。`settle` 必须最后调用。
- 攻击动作按“身体转过的角度”播放（`measureMotion`、`reachToClip`），不按时间播放，所以换成别的动作也不会在一两帧里甩完。
- 标题页循环播放 `Idle`，三把武器的姿势是叠加上去的偏转，在 `hero.ts` 的 `PORTRAITS` 里改。

常调的参数：`drive` 里的 `rate`（动作切换快慢）、`capture` 的秒数、`motion.ts` 顶部的倒跑角度。

## 代码雕刻的角色

`sculpt.ts` 是雕刻工具（`sculpt` 融合形体、`lock` 发束/甲片/角、`skirt` 衣摆），`hero.ts` 是主角和披风，
`models.ts` 是敌人和 Boss，`rig.ts` 负责拼装和缓存。加载时只生成当前武器的主角；其余武器、敌人和 Boss 由
`prepareInBackground` 在标题页后台逐件生成（已有 `.glb` 的会跳过），新增角色要能被 `heroJobs` 或 `enemyJobs` 覆盖到。着色器在 `warmUp` 里用
`compileAsync` 并行编译，新增材质变体要让它在那一刻已经在场景里，否则首次绘制会卡顿。
界面也一样：`paintCombatUi`（`src/main.ts`）在标题菜单出现后，用几乎透明的方式把战斗 HUD 和触屏按钮的各种状态（按下、弹反、冷却、奥义就绪）画一遍；新增按钮状态要加进 `TOUCH_LOOKS`。`tests/models.test.ts` 会检查三角面预算。

## 启动顺序（菜单先出，3D 后到）

标题菜单不需要 WebGL，所以不再等 3D：

1. 页面一到，`index.html` 里的 `<link rel="preload">`（`vite.config.ts` 的 `preloadTitleFiles` 生成）就并行下载渲染器分包和主角模型，标成低优先级，入口脚本、样式和字体排在前面。
2. `src/main.ts` 顶部启动 `stoneWorker`，在后台线程烘焙地砖贴图（`stoneBake.ts` 是不依赖 Three.js 的纯计算，`stoneCache.ts` 把结果交给 `bakeStoneMaps`；worker 失败或超时就回到主线程现算）。
3. 字体就绪后加载画面淡出（`BOOT_FADE_MS`，要和 `index.html` 里 `.boot-screen` 的过渡时间一致，测试会查），菜单可用，`data-stage="loading"`。
4. 淡出结束后才 `openEarlyGl()` 打开 WebGL 上下文、建 `Renderer3D`、编译着色器。打开上下文在双显卡笔记本上可能让整个屏幕停一两秒，所以必须排在菜单显示之后。
5. 就绪后 `data-stage="ready"`，3D 画布淡入。

这期间 `renderer` 是 `idleRenderer`。所有进入战斗的入口都要走 `enterRun()`：舞台没好时它把这次开始记下来（`data-stage="queued"`，按钮显示「地牢开启中」，下沿是进度条），就绪后自动开始。新增的开始方式不要直接调 `controller.startNewRun()`。

角色材质的噪声 `en()`（`parts.ts` 的 `NOISE_GLSL`）读一张 256×256 贴图（`uNoise3`），不要改回哈希计算：那会让每个角色着色器的编译时间翻倍。用到 `NOISE_GLSL` 的材质都要在 `onBeforeCompile` 里带上 `uNoise3: actorNoise`。

## 界面

- `src/ui.css`（`skin` 层，优先级最高）是外观：图标、鎏金边框、战斗 HUD、塔罗卡牌、按钮；`src/style.css` 只剩弹窗和触屏的布局。
- `src/menus.css`（同在 `skin` 层，在 `ui.css` 之后加载）是菜单的细节：祭坛、图鉴、设置、暂停、结算。开关和滑条是自绘的（`appearance: none`），滑条的填充长度来自 `overlays.ts` 写入的 `--pct`。
- 图鉴条目统一由 `renderCodexContent` 里的 `entry()` 生成（左侧徽记 + 名称 + 标签 + 正文）；没有图标的敌人用名字首字做徽记。窄屏（≤520px）下四个标签只显示两个字，完整名称在 `aria-label` 里。
- 结算页先显示风格评级和得分（`.end-hero`），其余六项在下方；矮横屏下 `.end-hero` 用 `display: contents` 回到两行四列，保证一屏放得下。
- 祭坛买不起时按钮仍然禁用，但会写明「还差 N」；暂停菜单只有「继续战斗」是主按钮，其余四个同一种样式。
- 图标都在 `src/ui/icons.ts`，页面用 `<i data-icon="名字">`，画布用 `drawIcon`。不要用表情符号，测试会拦。
- 标题字体是裁剪过的，只含用到的字。改了界面或数据里的文字后，如果 `tests/fonts-icons.test.ts` 失败，运行
  `node scripts/font-charset.mjs > src/fonts/charset.txt`，再用 fontTools 按这份字表重新裁剪 Noto Serif SC（字重 900）成 `ember-serif.woff2`。

## 房间与平衡

- `src/data/rooms.ts` 的 `planRoom` 决定目标、波次和敌人组合；第一幕第一间固定，方便新手。
- 每幕 7 间（`ROOMS_PER_ACT = 6` 加首领）：六种目标各出现一次，第 4 间固定是先锋，同一幕不重复布局。
- 血量和伤害倍率在 `src/data/enemies.ts` 的 `getEndlessScaling`，按房间逐间增长。神佑互相叠乘，主角一局里会变强十几倍，敌人必须跟着长，否则后面的首领几秒就倒。
- 自动试玩：旧版一局约 3–4 分钟，现在通关局约 5–7 分钟，普通水平约一半能通关；真人会更久，数值还需要真人试玩来校准。
- 血月阶（`MOON_TIERS`，`src/data/upgrades.ts`）：通关解锁下一阶，规则逐阶叠加。存档版本是 2，旧版进行中的存档会自动换算。

## 战斗手感

- **冲刺斩**：`DASH_STRIKES`（`src/data/weapons.ts`）。冲刺中按攻击会锁存（`dashStrikeQueued`），冲刺剩 45% 时出手；冲刺刚结束的 0.11 秒内按也算。它占连击第一段，可以接第二段。
- 潜地任意时刻都能用冲刺取消（照样进入冷却），破土后 0.07 秒起可以接斩击。
- **所有伤害都要走 `drainEnemy`**：先扣护盾再扣血。护盾归零触发 `breakShield`：顿帧 90 毫秒、非首领硬直 0.6 秒、2.5 秒内多受 30% 伤害。
- 轻型敌人（`STAGGERS`）被终结技、冲刺斩、暴击或弹反命中时会被打断 0.34 秒，之后 1.5 秒内不会再被打断。
- **奥义**：`updateUltimate` 按武器演出（太刀连闪、双刃风暴、巨镰聚怪重斩），每一击发 `ult_strike` 事件，`final` 是收尾那一下。
- 双重神佑覆盖四系全部 6 种组合。

## 镜头与瞄准

- 鼠标只记屏幕坐标，每帧用 `aimCamera`（不含震屏和后坐）投到 `AIM_HEIGHT = 0.55` 的平面上，准星也用它，所以镜头移动时不会漂。
- 刀光是斜的平面（`slashRoll`），跟着主角移动，但锁定出手时的方向；`SlashArc.fixed` 表示留在原地。
- 重击用 `recoil`（方向性后坐 + 2–3% 推近），爆炸类才用 `shake`。两者都受“屏幕震动”和系统减弱动态效果控制。
- 取景在 `framing.ts` 的 `frameArena`：战斗时镜头贴近主角并跟随（桌面是全景距离的 0.72，手机横屏 0.6，竖屏按宽度 5.6 个单位），
  首领战稍远，开门后桌面退回全景、手机横屏偏向后墙让两扇门入画。`padX`、`minZ`、`maxZ` 允许视野越过墙，主角走到角落也不会被按钮挡住。
- 镜头拉近后敌人可能在画面外：`overlay.ts` 的 `offscreen` 用 `edgeMarker` 在屏幕边缘画箭头，出手中的变红变大，首领和精英是金色。
- 燃烧和冰霜地面的不透明度上限是 0.5，近看不会盖住站在里面的角色。
- 手机镜头只照到半个场地，`aimShadow` 会收窄阴影范围并按整像素移动，避免边缘闪烁。
- 塔罗、商店、暂停打开 0.9 秒后画面完全静止，不再渲染（`covered`）。会改变画面的代码要把它清零。

## 声音（`src/audio/synth.ts`）

- 全部实时合成，新音效用 `tone` 和 `spawnNoise` 拼。三把武器各有挥斩和命中音色，连击每段升高 1、2 个半音。
- 音乐总线：`bgmGain → bgmFilter → duckGain`。弹反和极限闪避调用 `duck()` 压低 10 dB；菜单打开时 `setMuffled` 变闷。三幕的调式和音色在 `ACT_TONES`。

## 击杀特效

- `combat.ts` 的 `enemy_die` 事件带 `style`（钢 / 火 / 雷 / 冰 / 血）、`cut`、`angle`、`elite`；没有 `style` 表示房间烧掉的，不计连杀。
- `src/render3d/killFx.ts`：碎片、刀光、光柱、冲击罩、亡魂，全部用固定数量的对象池。新形状也要加进它的 `warmUp()`。
- 一刀两断在 `GlbActor.sever`：复制一份网格，两份各丢弃切面一侧的像素。代码雕刻的回退模型不会被切开，只会溶解。
- 着色器里 `pow()` 的底数要先 `clamp`，负数会变成 NaN，经过泛光就是一团白斑。
- 武器刃口朝向由 `weaponGeometry` 末尾的 `rotateX(Math.PI)` 决定，`tests/longer-run.test.ts` 会检查，别再拿反。

## 容易踩的坑

- 卡牌选中动画只能用位移和透明度：`filter` 和缩放会让第一次选牌停约 0.5 秒。

- 新特效要加进 `effects.ts` 的 `warmUp()`，否则第一次出现时会卡顿。
- 地面在图层 1，镜像相机看不到它；不该出现在倒影里的东西也放图层 1。
- 点光源数量在每个画质档位内固定，中途增减会让全部着色器重新编译。
- 带文字的元素不要用 `translateX(-50%)` 居中，也不要给触屏按钮加缩放过渡：文字落在半像素上时浏览器要现编译着色器，首次会停 0.2–0.3 秒。选武器卡片的渐变背景要固定尺寸，原因相同。
- HUD 不要用 `backdrop-filter`，首次合成会停约 1 秒。
- 开发模式下 `window.__ember` 可以跳房间和改状态，生产包里没有。

## 已知限制

- 首次打开要编译着色器。测试机上首次访问约 2 秒出现菜单、约 5.5 秒出现 3D 场景（改之前约 7 秒才出现标题页）；之后有缓存会快很多。
- `npm run build:single` 会把 `dist/` 换成单文件版本，部署前最后一步必须是 `npm run build`。
- 减少闪光、高对比弹幕只对 3D 渲染器生效。
- 切到后台会自动暂停并静音。
- 没有在真手机和真手柄上测过，只用 Chrome 模拟过。

## 检查

```bash
npm run typecheck && npm test && npm run build
```
