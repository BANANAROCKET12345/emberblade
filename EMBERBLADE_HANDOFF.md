# EMBERBLADE 交接文档

更新：2026-12-31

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

角色建模：`sculpt.ts` 是雕刻工具（`sculpt` 融合形体、`lock` 发束/甲片/角、`skirt` 衣摆），`hero.ts` 是主角和披风，
`models.ts` 是敌人和 Boss，`rig.ts` 负责拼装和缓存。加载时只生成当前武器的主角；其余武器、敌人和 Boss 由
`prepareInBackground` 在标题页后台逐件生成，新增角色要能被 `heroJobs` 或 `enemyJobs` 覆盖到。着色器在 `warmUp` 里用
`compileAsync` 并行编译，新增材质变体要让它在那一刻已经在场景里，否则首次绘制会卡顿。
界面也一样：`paintCombatUi`（`src/main.ts`）在加载画面背后先把战斗 HUD 和触屏按钮的各种状态（按下、弹反、冷却、奥义就绪）画一遍；新增按钮状态要加进 `TOUCH_LOOKS`。`tests/models.test.ts` 会检查三角面预算。

## 界面

- `src/ui.css`（`skin` 层，优先级最高）是外观：图标、鎏金边框、战斗 HUD、塔罗卡牌、按钮；`src/style.css` 只剩弹窗和触屏的布局。
- 图标都在 `src/ui/icons.ts`，页面用 `<i data-icon="名字">`，画布用 `drawIcon`。不要用表情符号，测试会拦。
- 标题字体是裁剪过的，只含用到的字。改了界面或数据里的文字后，如果 `tests/fonts-icons.test.ts` 失败，运行
  `node scripts/font-charset.mjs > src/fonts/charset.txt`，再用 fontTools 按这份字表重新裁剪 Noto Serif SC（字重 900）成 `ember-serif.woff2`。

## 房间与平衡

- `src/data/rooms.ts` 的 `planRoom` 决定目标、波次和敌人组合；第一幕第一间固定，方便新手。
- 血量和伤害倍率在 `src/data/enemies.ts`。旧版自动试玩一局只有约 1.4 分钟且从不阵亡，现在约 2.7 分钟；真人会更久，数值还需要真人试玩来校准。

## 容易踩的坑

- 卡牌选中动画只能用位移和透明度：`filter` 和缩放会让第一次选牌停约 0.5 秒。

- 新特效要加进 `effects.ts` 的 `warmUp()`，否则第一次出现时会卡顿。
- 地面在图层 1，镜像相机看不到它；不该出现在倒影里的东西也放图层 1。
- 点光源数量在每个画质档位内固定，中途增减会让全部着色器重新编译。
- 带文字的元素不要用 `translateX(-50%)` 居中，也不要给触屏按钮加缩放过渡：文字落在半像素上时浏览器要现编译着色器，首次会停 0.2–0.3 秒。选武器卡片的渐变背景要固定尺寸，原因相同。
- HUD 不要用 `backdrop-filter`，首次合成会停约 1 秒。
- 开发模式下 `window.__ember` 可以跳房间和改状态，生产包里没有。

## 已知限制

- 首次打开要编译着色器，测试机上约 5 秒，有加载画面；之后有缓存会快很多。
- 减少闪光、高对比弹幕只对 3D 渲染器生效。
- 没有在真手机和真手柄上测过，只用 Chrome 模拟过。

## 检查

```bash
npm run typecheck && npm test && npm run build
```
