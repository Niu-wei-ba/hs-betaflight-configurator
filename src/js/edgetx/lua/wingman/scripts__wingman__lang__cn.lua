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
    mascot     = { label = "待机图像", hint = "等待页显示图像或模型图片",
                   choices = { quad = "四轴", scout = "Scout", model = "模型图片" } },
    flightTime = { label = "飞行时间", hint = "与电量一起显示的时间",
                   choices = { timer = "计时器 1", timeleft = "预计可用时间" } },
    gpsView    = { label = "页面样式", hint = "地平仪建议遥测比例 1:4 或更快",
                   choices = { compass = "航向盘", horizon = "地平仪", tiles = "方块" } },
    barStyle   = { label = "条形样式", hint = "电量条和信号条的样式",
                   choices = { solid = "实心", segments = "分段", zones = "分区" } },
    switchPage = { label = "开关页面", hint = "等待菜单显示开关及飞控模式" },
    channelPage = { label = "通道页面", hint = "等待菜单显示通道输出" },
    packSuggest = { label = "电池建议", hint = "等待页显示电池建议和列表" },
    language   = { label = "语言", hint = "设置工具界面语言",
                   choices = { en = "English", de = "Deutsch", cn = "中文" } },
  },
  resets = {
    settings = { label = "恢复默认设置", ask = "恢复默认样式. 模型设置,飞控模式和通用设置不变",
                 desc = "恢复默认样式. 模型设置,飞控模式和通用设置不变" },
    factory  = { label = "清空全部",
                 ask = "清空所有模型的显示设置和飞控模式?",
                 desc = "恢复所有模型显示,清空飞控模式. 通用设置不变" },
  },
  setup = {
    coreMissing = "缺少 {app} 主模块",
    coreOld     = "{app} 主模块过旧",
    coreNew     = "{app} 主模块过新",
  },
  files = { core = "主模块", config = "配置", widget = "组件" },
}
