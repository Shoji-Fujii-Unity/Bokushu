# 墨守 — Bokushu

自由配置型の戦術タワーディフェンスゲーム。スマートフォンとPCの両方で、横長画面で遊べます。

---

## 日本語

### 概要
「墨守 — Bokushu」は、32×16マスの戦場グリッドに防衛施設を自由に配置し、敵部隊の波状攻撃から防衛中枢を守り抜く戦術タワーディフェンスゲームです。地上部隊は施設の隙間を縫って最短経路を動的に検索するため、迷路を築いて火力集中ゾーンを作る戦略が鍵となります。

### 遊び方
- **PC**：空き区画をクリックして施設を建造。数字キー **1〜9・0** で施設選択、**Shift** 押下で連続建造、**右クリック** または **Esc** で解除（一時停止中は再開）、**Space** で一時停止。建造済み施設をクリックすると強化・撤去ができます。
- **スマホ**：画面のタップで建造・強化・撤去。端末は横向きでプレイしてください（縦向き時は横画面への回転案内が表示されます）。
- 建造前に区画へカーソルを合わせると、射程と敵の迂回予測ルートをリアルタイムに確認できます。
- 防衛中枢に敵が到達すると耐久値を失い、0になると防衛線崩壊となります。
- 特殊地形：**霊脈区画（青藍）**＝射程+15%、**鉱脈区画（琥珀）**＝攻撃速度・毒威力+20%。
- 準備時間中に「即時開始」ボタンを押すと次波をすぐ呼び出し、軍資金ボーナス（+10G）を獲得できます。2倍速（2x）切替にも対応しています。

### 主な特徴
- **全8戦線**（霧の辺境原／断崖の峡谷／暗黒の深林／氷封の戦湖／焦土の溶岩裂谷／黒曜の防壁要塞／瘴霧の朽湿原／業火の最終防衛線）、各10〜16波、大魔将戦あり
- **10種の防衛施設**（速射砲／榴弾砲／氷結塔／雷撃塔／瘴気塔／電磁砲／分光雷塔／重迫撃砲／極寒塔／徹甲狙撃）、各3段階強化・撤去可能。徹甲狙撃は敵の装甲を完全貫通します
- **11種の敵部隊**（先鋒兵／疾駆兵／重装兵／飛空兵／重盾兵／治癒術師／大魔将／鬼火／爆破兵／再生重兵／影霊）。飛空兵・鬼火・影霊は地形と施設を無視して直進し、爆破兵は中枢に大きな打撃を与えます
- **サウンド On/Off 切替**：重厚な戦術効果音と、和弦・太鼓・低弦・金管による16小節シームレスループBGM（メニュー曲＋戦線テーマ3曲）を実行時にステレオ合成
- **日本語・English・中文対応**（ブラウザ言語からの自動判定＋手動切替）
- **ローカルセーブ**（`localStorage`）：戦線解放進捗・防衛評価（★）・最高戦果・音響設定・言語設定を保存

### 実行方法
`index.html` をブラウザで直接開くか、ローカルサーバー経由で起動します：
```bash
python -m http.server 8000
```
→ http://localhost:8000 を開きます。

### ライブラリ
オーディオ再生に **Howler.js 2.2.4**（cdnjs から取得し `vendor/howler.min.js` として同梱。読み込み失敗時は CDN へフォールバック）を使用しています。

---

## English

### Overview
**Bokushu (墨守)** is a free-placement tactical tower defense game playable in landscape orientation on both smartphones and PCs. On a 32×16 tactical grid, ground hostiles dynamically pathfind around your fortifications toward the Bastion Core—allowing you to sculpt kill-zones without ever completely sealing the route.

### How to Play
- **PC**: Click an open tile to build. Keys **1–9 & 0** select turrets, hold **Shift** to chain-build, **Right-click** or **Esc** cancels (or resumes while paused), and **Space** pauses. Click any built turret to inspect, upgrade, or dismantle it.
- **Phone**: Tap to build, upgrade, or dismantle. Play in landscape orientation (a rotate prompt appears in portrait).
- Hover over tiles before building to preview firing range and the live rerouted enemy march path.
- Hostiles reaching the Bastion Core reduce its integrity. At 0 integrity, the bastion falls.
- Strategic terrain: **Leyline Vein (Teal)** = +15% range, **Ore Vein (Amber)** = +20% fire rate & blight DPS.
- During prep time, click "Call Wave" to trigger the next assault early for a +10G bonus. A 2x speed toggle is included.

### Features
- **8 fronts** (Misty Frontier / Ironstone Gorge / Shadowed Deepwood / Frozen Basin / Scorched Caldera / Obsidian Rampart / Blighted Mire / Infernal Bastion), 10–16 waves each, including Overlord boss waves
- **10 turret types** (Bolt Turret / Howitzer / Frost Spire / Arc Coil / Blight Vent / Railgun / Prism Arc / Heavy Mortar / Cryo Core / AP Sniper), 3 upgrade tiers each, dismantlable. AP Sniper completely ignores enemy armor
- **11 hostile types** (Vanguard / Raider / Juggernaut / Interceptor / Phalanx / Mender / Overlord / Wisp / Sapper / Regenerator / Phantom). Airborne units bypass terrain; Sappers inflict double core damage
- **Audio On/Off toggle**: Runtime-synthesized tactical SFX and 16-bar seamless stereo orchestral/taiko BGM (menu theme + 3 battle themes)
- **Japanese / English / Chinese localization** (auto-detected + manual toggle)
- **Local save data** (`localStorage`): unlocked fronts, star ratings, best scores, audio and language preferences

### How to Run
Open `index.html` directly in a browser, or run a local HTTP server:
```bash
python -m http.server 8000
```
→ open http://localhost:8000

### Library
Audio playback uses **Howler.js 2.2.4** (bundled from cdnjs as `vendor/howler.min.js`, with automatic CDN fallback).

---

## 中文

### 概要
**墨守（Bokushu）** 是一款支持智能手机与电脑横屏游玩的自由布阵战术塔防游戏。战场采用 32×16 精细网格，地面敌军会动态绕开防御设施寻找通往要塞核心的最短路径，玩家可自由构筑迷宫与火力交叉网（不可完全封死行进路线）。

### 玩法
- **电脑**：点击空地建造设施。数字键 **1–9 与 0** 选择防御塔，按住 **Shift** 连续建造，**右键** 或 **Esc** 取消（暂停时继续），**空格** 暂停。点击已建造的设施可升级或拆除。
- **手机**：点按建造、升级或拆除。请保持横屏游玩（竖屏时将显示旋转提示）。
- 建造前将指针悬停于空地，可实时预览射程与敌军绕行后的行进路线。
- 敌军突破至要塞核心会扣除耐久，耐久归零即防线失守。
- 特殊地形：**灵脉地块（青蓝）**＝射程+15%，**矿脉地块（琥珀）**＝攻速与瘴毒威力+20%。
- 准备阶段点击「提前迎敌」可立即召唤下一波敌军并获得 +10G 军费奖励；支持 2 倍速切换。

### 主要特性
- **8 个战线关卡**（迷雾边原／断崖峡谷／幽暗深林／冰封战湖／焦土熔岩谷／黑曜壁垒／瘴雾朽沼／业火终末阵），每关 10–16 波，含魔王首领战
- **10 种防御设施**（速射炮／榴弹炮／冰结塔／雷击塔／瘴气塔／电磁炮／棱镜塔／重迫击炮／极寒塔／穿甲狙击），均可升至 3 级并支持拆除；穿甲狙击可完全无视敌军护甲
- **11 种敌军单位**（先锋兵／疾驱兵／重装兵／飞空兵／重盾兵／治愈术师／魔王／鬼火／爆破兵／再生重兵／影灵），飞行单位无视地形直线突袭，爆破兵对核心造成双倍伤害
- **音效开关**：运行时实时合成厚重战术音效与 16 小节无缝循环立体声战鼓弦乐配乐（主菜单曲＋3 首战场主题曲）
- **日语／英语／中文三语支持**（自动检测＋手动切换）
- **本地存档**（`localStorage`）：自动保存关卡解锁进度、星级评价、最高战果、音效与语言设置

### 运行方式
直接用浏览器打开 `index.html`，或启动本地静态服务器：
```bash
python -m http.server 8000
```
→ 打开 http://localhost:8000

### 依赖库
音频播放采用 **Howler.js 2.2.4**（自 cdnjs 获取并随附于 `vendor/howler.min.js`，缺失时自动回退至 CDN）。
