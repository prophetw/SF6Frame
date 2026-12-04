## 数据来源

- supercombo: https://wiki.supercombo.gg/w/Street_Fighter_6/Frame_Data

## 常用连段击倒数据

运行 `pnpm data:combo-knockdowns` 即可更新 [combo-knockdowns.json](./combo-knockdowns.json)。
`pnpm data:combo-knockdowns --check` 会读取并校验来源，适合在写入前核对覆盖情况。

脚本以[对战补丁记录](https://update-tracker.org/en/topics/sf6/)确定当前版本，按
[スト6ラボ的角色名册和经典操作攻略](https://sf6-lab.net/)读取常用连段，再用
[スト6原典](https://sf6-genten.com/)及 [Shoryu](https://shoryu.site/) 补充部分角色。
2026 年 10 月 13 日 Arjun 补丁的变更已经核对。遇到更新的补丁时，脚本要求每名角色都有标明适用版本的攻略。
抓取失败、补丁版本不明、角色覆盖不全或数值冲突时，脚本返回错误并保留上次导出的数据。

每条记录包含完整输入、击倒优势和来源。资料给出估计值或范围时保留相应标记。
带 `routeSource` 的条目用公开连段和已知的地面收尾帧数推算，成立条件会随预设显示。
招式名沿用攻略的原文，部分路线已换成数字键输入。

在压起身计算器选择攻击方后，可以按指令或帧数搜索「常用连段击倒」。
点击预设会用收招后的帧差计算起身时机。范围预设默认取下限，也可手动选帧。
Yasmine 的连段可查询，目前计算器还缺她的独立招式帧资料。

## 帧数说明

```js

const action1 = {
    "name": "Axe Kick",
    "input": "4HK",
    "damage": "400x2",  // 2段伤害
    "startup": "10(20)", 
    "active": "5(5)3",  // 表示 2段持续 中间相隔5帧   5帧+5帧+3帧 总持续时间13帧
    "recovery": "21",
    "onBlock": "-4",
    "onHit": "0",
}

const action2 = {
   "name": "Solar Plexus Strike",
    "input": "6HP",
    "damage": "400x2", // 2段伤害
    "startup": "20",
    "active": "2,3", // 第一段伤害2帧 第二段伤害3帧  2+3=5帧 总持续时间5帧
    "recovery": "16",
    "onBlock": "+3",
    "onHit": "+6",
    "category": "unique",
}

const action3 = {
    "name": "Crouch MP",
    "input": "2MP",
    "damage": "600",
    "startup": "6",
    "active": "4",
    "recovery": "13(15)",  // 13帧击中 15帧未击中空挥
    "onBlock": "0",
    "onHit": "+5",
    "category": "normal",
}

```
