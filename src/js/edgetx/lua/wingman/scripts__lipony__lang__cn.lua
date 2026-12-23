-- =====================================================================
-- lang/cn.lua  --  Chinese texts of Lipo Nanny in the Flight Bag tool
-- =====================================================================
-- SD card path: /SCRIPTS/LIPONY/lang/cn.lua
-- Every text by area and id; the complete set and the fallback of the
-- other languages. {name} is a placeholder. Plain quotes and dots only:
-- the radio's font has no typographic ones.
-- =====================================================================
-- SPDX-License-Identifier: GPL-2.0-only
-- Copyright (C) 2026 Mariator-pro
-- =====================================================================

return {
  fields = {
    warnPct        = { label = "低电量", hint = "电量降至 {v} 时告警" },
    critPct        = { label = "极低电量", hint = "电量降至 {v} 时紧急告警" },
    audio          = { label = "声音", hint = "关闭后仍可振动" },
    haptic         = { label = "振动" },
    hapticStrength = { label = "强度", choices = { "弱", "正常", "强" } },
    flightTime     = { label = "飞行时间", hint = "与电量一起显示的时间",
                       choices = { timer = "计时器 1", timeleft = "预计可用时间" } },
    language       = { label = "语言", hint = "设置工具界面语言",
                       choices = { en = "English", de = "Deutsch", cn = "中文" } },
  },
  sounds = {
    warn   = { label = "低电量", hint = "达到低电量告警值" },
    crit   = { label = "极低电量", hint = "达到极低电量告警值" },
    charge = { label = "电池未充满", hint = "接入时已低于告警值" },
    nopack = { label = "未选择电池", hint = "解锁前没有选择电池" },
  },
  resets = {
    settings = { label = "恢复默认设置", ask = "重置电池设置? 电池,模型和统计不变",
                 desc = "恢复告警和提示音. 电池,模型,统计和通用设置不变" },
    stats    = { label = "清空统计",
                 ask = "删除循环,电量,最低电压,日期和旧记录? 电池和模型不变",
                 desc = "删除循环,电量,最低电压,日期和旧记录. 电池和模型不变" },
    factory  = { label = "清空全部",
                 ask = "删除所有电池,模型,统计和旧记录并重置设置?",
                 desc = "清空电池,模型,统计和旧记录. 通用设置不变" },
  },
  setup = {
    noConfig       = "暂无设置文件",
    damaged        = "设置文件已受损",
    modelNotSetUp  = "模型未设置",
    noBatteries    = "此模型未分配电池",
    noCellMatch    = "没有 {cells} 串电池",
    missingSensors = "缺少传感器 {sensors}",
    checkSensors   = "请检查传感器配置",
  },
  rules = {
    lowAboveCritical = "低电量告警值须高于极低电量告警值",
  },
  files = { core = "主模块", config = "配置", widget = "组件", sounds = "声音" },
}
