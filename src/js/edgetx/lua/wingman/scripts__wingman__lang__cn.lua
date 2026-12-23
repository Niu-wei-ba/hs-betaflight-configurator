-- =====================================================================
-- lang/cn.lua  --  Chinese texts of Wingman in the Flight Bag tool
-- =====================================================================
-- SD card path: /SCRIPTS/WINGMAN/lang/cn.lua
-- Every text by area and id; the complete set and the fallback of the
-- other languages. {name} is a placeholder. Plain quotes and dots only:
-- the radio's font has no typographic ones.
-- =====================================================================
-- SPDX-License-Identifier: GPL-2.0-only
-- Copyright (C) 2026 Mariator-pro
-- =====================================================================

return {
  fields = {
    mascot     = { label = "待机图案", hint = "等待页面的图案或模型图片",
                   choices = { quad = "四轴", scout = "侦察机", model = "模型图片" } },
    flightTime = { label = "飞行时间", hint = "电量旁的时间显示",
                   choices = { timer = "计时器 1", timeleft = "预计剩余时间" } },
    gpsView    = { label = "页面样式", hint = "地平仪建议遥测比例 1:4 或更快",
                   choices = { compass = "罗盘", horizon = "地平仪", tiles = "方块" } },
    barStyle   = { label = "条形样式", hint = "电量和信号条外观",
                   choices = { solid = "实心", segments = "分段", zones = "分区" } },
    switchPage = { label = "开关页面", hint = "等待菜单显示开关及飞控模式" },
    channelPage = { label = "通道页面", hint = "等待菜单显示通道输出" },
    packSuggest = { label = "电池推荐", hint = "等待页推荐电池并显示列表" },
    language   = { label = "语言", hint = "设置工具界面语言",
                   choices = { en = "English", de = "Deutsch", cn = "中文" } },
  },
  resets = {
    settings = { label = "恢复默认设置", ask = "恢复默认外观，保留模型设置、飞控模式和通用设置。",
                 desc = "恢复默认外观，保留模型设置、飞控模式和通用设置。" },
    factory  = { label = "清空全部",
                 ask = "清空所有模型的显示设置和飞控模式？",
                 desc = "恢复所有模型显示，清空飞控模式，保留通用设置" },
  },
  setup = {
    coreMissing = "缺少 {app} 核心",
    coreOld     = "{app} 核心过旧",
    coreNew     = "{app} 核心过新",
  },
  files = { core = "核心", config = "配置", widget = "组件" },
}
