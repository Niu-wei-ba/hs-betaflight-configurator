-- =====================================================================
-- lang/cn.lua  --  Chinese texts of Link Sentinel in the Flight Bag tool
-- =====================================================================
-- SD card path: /SCRIPTS/SNTNL/lang/cn.lua
-- Every text by area and id; the complete set and the fallback of the
-- other languages. {name} is a placeholder. Plain quotes and dots only:
-- the radio's font has no typographic ones.
-- =====================================================================
-- SPDX-License-Identifier: GPL-2.0-only
-- Copyright (C) 2026 Mariator-pro
-- =====================================================================

return {
  fields = {
    warnOffsetDb   = { label = "信号预警", hint = "距信号极限 {v} 时预警" },
    rqlyThreshold  = { label = "信号紧急告警", hint = "弱信号下 LQ 低于 {v} 时告警" },
    audio          = { label = "声音", hint = "关闭后仍可振动" },
    haptic         = { label = "振动" },
    hapticStrength = { label = "强度", choices = { "弱", "正常", "强" } },
    language       = { label = "语言", hint = "设置工具界面语言",
                       choices = { en = "English", de = "Deutsch", cn = "中文" } },
  },
  sounds = {
    stage1 = { label = "信号预警", hint = "信号将到极限" },
    stage2 = { label = "信号紧急告警", hint = "信号将到极限,同时 LQ 低" },
    lost   = { label = "失联", hint = "飞行中失联,默认关闭" },
    conn   = { label = "已连接", hint = "新航次连接,默认关闭" },
    rec    = { label = "信号恢复", hint = "失联后重新连接,默认关闭" },
  },
  resets = {
    settings = { label = "恢复默认设置", ask = "重置 Link Sentinel 设置?",
                 desc = "恢复信号默认设置,通用设置不变" },
  },
  setup = {
    damaged        = "设置文件已受损",
    missingSensors = "缺少传感器 {sensors}",
    checkSensors   = "请检查传感器配置",
  },
  files = { core = "主模块", config = "配置", widget = "组件", func = "功能", sounds = "声音" },
}
