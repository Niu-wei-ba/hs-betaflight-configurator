-- =====================================================================
-- lang/cn.lua  --  Chinese texts of GPS Homer in the Flight Bag tool
-- =====================================================================
-- SD card path: /SCRIPTS/GPSHOMER/lang/cn.lua
-- Every text by area and id; the complete set and the fallback of the
-- other languages. {name} is a placeholder. Plain quotes and dots only:
-- the radio's font has no typographic ones.
-- =====================================================================
-- SPDX-License-Identifier: GPL-2.0-only
-- Copyright (C) 2026 Mariator-pro
-- =====================================================================

return {
  fields = {
    homeMinSats    = { label = "最少卫星数", hint = "有效定位需要的卫星数" },
    maxAlt         = { label = "最大高度", hint = "超过相对起飞点的高度时告警" },
    maxDist        = { label = "最大距离", hint = "超过离家距离时告警" },
    audio          = { label = "声音", hint = "关闭后仍可振动" },
    haptic         = { label = "振动" },
    hapticStrength = { label = "强度", choices = { "弱", "正常", "强" } },
    language       = { label = "语言", hint = "设置工具界面语言",
                       choices = { en = "English", de = "Deutsch", cn = "中文" } },
  },
  sounds = {
    ready = { label = "定位就绪", hint = "卫星定位稳定" },
    fix   = { label = "已设起飞点", hint = "解锁或第一次稳定定位时记录" },
    lost  = { label = "定位中断", hint = "持续数秒未定位" },
    rec   = { label = "定位恢复", hint = "重新定位成功" },
    alt   = { label = "最大高度", hint = "超过最大相对高度" },
    dist  = { label = "最大距离", hint = "超过最大离家距离" },
  },
  resets = {
    settings = { label = "恢复默认设置", ask = "重置 GPS Homer? 飞行记录不变",
                 desc = "重置定位设置. 记录,声音开关,振动和语言不变" },
    flights  = { label = "清空飞行记录", ask = "清空飞行记录? 设置不变",
                 desc = "清空飞行记录,设置不变" },
  },
  setup = {
    damaged        = "设置文件已受损",
    compassMissing = "缺少航向盘文件",
    reinstall      = "请重新安装 GPS Homer",
    missingSensors = "缺少传感器 {sensors}",
    checkSensors   = "请检查传感器配置",
  },
  files = { core = "主模块", config = "配置", flights = "飞行记录", widget = "组件", func = "功能", sounds = "声音" },
}
