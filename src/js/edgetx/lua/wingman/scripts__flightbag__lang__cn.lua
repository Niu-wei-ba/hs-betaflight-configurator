-- =====================================================================
-- lang/cn.lua  --  Chinese texts of the Flight Bag settings tool
-- =====================================================================
-- SD card path: /SCRIPTS/FLIGHTBAG/lang/cn.lua
-- Every text by area and id; the complete set and the fallback of the
-- other languages. {name} is a placeholder. Plain quotes and dots only:
-- the radio's font has no typographic ones. The ids of `ui` are internal
-- and may change with these files; all other ids never change once
-- released (other programs go by them).
-- =====================================================================
-- SPDX-License-Identifier: GPL-2.0-only
-- Copyright (C) 2026 Mariator-pro
-- =====================================================================

return {
  -- Topic pages: name in the menu, title on the page
  pages = { warnings = "警告", alerts = "提示", batteries = "电池", models = "模型",
            flights = "飞行记录", display = "显示" },
  titles = { warnings = "警告", alerts = "提示", batteries = "电池", models = "模型",
             flights = "飞行记录", display = "显示" },

  -- Rows of the settings pages
  rows = {
    on = "开", off = "关", mixed = "不同", default = "默认",
    mixedHint = "各脚本设置不同,请重新选择",
    noConfig = "暂无设置文件", create = "创建",
    damaged = "设置文件已受损", reset = "重新创建",
    resetAsk = "替换受损的设置文件? 原内容将被清空",
  },
  sounds = { off = "关", default = "默认" },

  -- Messages of the rules for batteries, models and saving
  rules = {
    manufacturerRequired = "请输入厂家",
    lowAboveCritical = "低电量告警值须高于极低电量告警值",
    lastPack = "已是最后一块电池,请删除整组配置",
    parallelKeepTwo = "{models} 使用并联,至少需要两块电池",
    parallelUnassign = "{models} 使用并联,请先取消关联",
    maxPacks = "每组最多 {n} 块",
    deleteOne = "删除电池配置并保存使用记录?",
    deleteAll = "删除配置并保存全部 {n} 块电池的记录?",
    parallelNeedsTwo = "并联至少需要两块电池",
    saveFailed = "{app} 保存失败,请检查存储卡",
  },

  -- App popup
  popup = {
    updateNeeded = "版本不兼容,请更新 Flight Bag",
    noConfig = "暂无设置文件",
    damaged = "设置文件已受损",
    offInWingman = "此模型已关闭该模块", notUsed = "此模型未使用",
    files = "文件", create = "创建", reset = "重新创建",
    resetAsk = "替换受损的设置文件? 原内容将被清空",
  },

  -- Models page: sensor rows and Wingman's module switches
  models = {
    voltage  = { label = "电压", hint = "按整组电压计算电量并告警" },
    current  = { label = "电流", hint = "按实时电流计算可用时间" },
    capacity = { label = "容量", hint = "默认从零累计耗电量,用于低电量告警" },
    capacityUnit = { label = "容量单位", hint = "飞控上报可用电量 (%) 时需设置电池容量",
                     choices = { mah = "已用 mAh (默认)", pct = "可用 %" } },
    lipo = { label = "电池", hint = "显示电量,选择电池并告警" },
    link = { label = "信号", hint = "显示信号数据及告警" },
    gps  = { label = "GPS", hint = "位置,找机及定位提示" },
    none = "无",
    ownGlobal = "全局",
    ownList = "{mods} ({own})",
    ownHint = "仅此模型生效,全局样式为 {v}",
  },

  -- Flight Bag's own pages on the radio (internal ids)
  ui = {
    back = "返回", save = "保存", delete = "删除", close = "关闭", exit = "退出",
    yes = "是", no = "否", ok = "确定", retry = "重试", cancel = "取消",
    apply = "应用", remove = "移除", play = "播放", done = "完成", clear = "清空",
    discard = "取消修改?",
    saved = "已完成",
    saveFailed = "保存失败,请检查存储卡",
    pageFailed = "{page} 无法打开,请重新复制 {path} 到存储卡",
    pageError = "错误 {msg}",
    noApps = "未找到设置,请先安装脚本后再打开 Flight Bag",
    nothing = "没有可用设置",
    soundPicker = "{label} 提示音",

    -- Last flights
    noQr = "无 QR 码",
    noFlights = "暂无飞行记录",
    noFlightsHint = "飞行后遥测断开时记录位置",
    roller = "滚轮", olderNewer = "较旧 / 较新",
    currentCache = "当前模型缓存", browsePositions = "切换位置",
    lastPosition = "最后位置", lat = "LAT", lon = "LON",
    noClock = "时间未知",

    -- Batteries
    noBatteries = "暂无电池,请添加",
    addNew = "[+] 新建",
    lipoBroken = "电池设置文件不可用",
    lipoBrokenFix = "请在主页打开 Lipo Nanny 修复",
    name = "名称", auto = "自动", manufacturer = "厂家", chemistry = "类型",
    capacity = "容量", cells = "串数", packs = "电池组", statistics = "统计",
    batteryLow = "低电量", batteryCritical = "极低电量",
    pctDefault = "{v} % (默认)",
    resetName = "重置名称",
    titleEditName = "编辑名称", titleEditManufacturer = "编辑厂家",
    titleAddBattery = "添加电池", titleEditBattery = "编辑电池",
    switchGroup = "切换分组", wheel = "滚轮", slot = "位置", enter = "确认", edit = "编辑",
    step = "步长 {n}",
    titlePacks = "电池组 {name}", titleStats = "统计 {name}",
    colId = "编号", colCycles = "循环", colWear = "损耗", colBought = "入手日期", colDelete = "删除",
    colLifeMah = "累计 mAh", colVmin = "最低电压", colLastUsed = "上次使用",
    addPack = "[+] 添加电池",

    -- Models
    noModels = "暂无模型配置",
    active = "当前",
    addCurrent = "[+] 添加当前模型",
    titleAddModel = "添加模型 {name}", titleEditModel = "编辑模型 {name}",
    battery = "电池", showInWingman = "在 Wingman 中显示", sdLogs = "存储卡日志",
    oneBattery = "{n} 组电池", manyBatteries = "{n} 组电池",
    parallelDrop = "启用并联会移除不足两块的 {batteries},确认?",
    cellsDrop = "修改串数会取消关联 {batteries},确认?",
    deleteModel = "删除模型 {name} 的配置?",
    titleBattery = "电池 {name}",
    parallelPacks = "并联电池", batteries = "电池", selected = "已选 {n} 项",
    sensors = "传感器", custom = "自定义", default = "默认",
    titleSelect = "选择 {cells}S 电池", titleSelectParallel = "选择 {cells}S 并联电池组",
    noMatching = "没有匹配的电池组",
    titleSensors = "传感器 {name}",
    sensorDefault = "{name} (默认)",
    sensorPicker = "{label} 传感器",
    activateToEdit = "请切到该模型再修改传感器",
    resetSensors = "恢复 CRSF 默认值",
    titleShowInWingman = "显示模块 {name}",

    -- SD logs
    titleLogs = "存储卡日志 {name}",
    setUp = "设置",
    log = "记录", armSwitch = "解锁开关", interval = "间隔",
    armed = "已解锁", alwaysOn = "常开",
    chooseArm = "选择解锁开关",
    onlyActive = "仅对当前模型生效",
    noTriggerShort = "无触发", disabledSuffix = ",已关闭",
    noTrigger = "模型未设触发",
    noTriggerHelp = "选择解锁开关并应用后才会记录",
    disabled = "模型中已关闭",
    disabledHelp = "特殊功能已关闭,应用后将重新开启",
    logSensorsSome = "日志传感器 {found}/{total}",
    logSensorsAll = "已找到全部 {total} 个传感器",
    discoverHelp = "运行脚本后,在模型遥测页查找新传感器",
    logHint = "设置日志写入时间",
    armSwitchHint = "选择解锁开关位置,解锁时记录",
    intervalHint = "日志记录间隔",
    chooseArmFirst = "请先选择解锁开关",
    noFreeSlot = "特殊功能已满,请先释放一个",
    removeLogs = "移除此模型的日志设置?",
  },

  -- Flight Bag (EdgeTX UI) only: texts its pages have beside those of ui (internal ids)
  uix = {
    settings = "设置",
    saveFailedRetry = "保存失败,请检查存储卡.重试?",
    show = "显示", defaultMark = "默认", newer = "较新", older = "较旧",
    addBattery = "添加电池", editBattery = "编辑电池", nameAuto = "名称 (自动)",
    packsOf = "电池组 {name}", statsOf = "统计 {name}",
    addModel = "添加模型 {name}", editModel = "编辑模型 {name}",
    batteryOf = "电池 {name}", sensorsOf = "传感器 {name}",
    select = "选择 {cells}S 电池", selectParallel = "选择 {cells}S 并联电池组",
    showInWingmanOf = "显示模块 {name}", logsOf = "存储卡日志 {name}",
  },
}
