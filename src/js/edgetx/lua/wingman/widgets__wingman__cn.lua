-- SPDX-License-Identifier: GPL-2.0-only
-- Keep state codes, telemetry identifiers and formatting arguments unchanged.
local names = {
  -- Keep compass points and LAT/LON in the notation supported by the radio font.
  ["ahead"]="前方",["behind"]="后方",["ARMED"]="已解锁",["CHECK"]="检查",["GO"]="就绪",["OK"]="正常",
  ["LOOKING FOR THE MODEL"]="等待连接",["No telemetry yet"]="暂无遥测",
  ["No channel has a mix"]="无混控",["Configuration error"]="设置错误",["Please check"]="请检查",
  ["Tool Flight Bag"]="工具 Flight Bag",["Widget error"]="组件错误",["Restart radio"]="请重启",
  ["Core missing"]="缺少主模块",["Reinstall"]="重新安装",["MODEL ON USB"]="USB 已连接",
  ["CHECKING BATTERY"]="检查电池",["Connect a battery"]="请接入电池",["Calculating..."]="计算中",
  ["BATTERY"]="电池",["PACK"]="电压",["PER CELL"]="单节",["LEFT"]="可用",["USED"]="已用",
  ["REMAINING"]="可用电量",["CURRENT"]="电流",["TIME LEFT"]="可用时间",["TIMER"]="计时器",
  ["NO PACK"]="无电池",["NO BATTERY"]="无电池",["No battery"]="无电池",
  ["No battery warnings"]="无电量告警",["PACK READY"]="电池正常",["BATTERY LOW"]="电量低",
  ["SELECT PACK"]="选择电池",["SELECTED"]="已选",["SUGGESTED PACK"]="建议电池",
  ["LINK"]="信号",["LINK OK"]="信号正常",["LINK LOST"]="失联",["GPS LOST"]="定位中断",["LINK WARNING"]="信号弱",
  ["LINK CRITICAL"]="信号极弱",["MODE UNKNOWN"]="模式未知",["MODE"]="模式",["MODE (Full)"]="模式",
  ["RANGELIMIT"]="信号极限",["WARNING"]="警告",["CRITICAL"]="紧急",["TX POWER (DYN)"]="动态功率",
  ["TX POWER (MAX)"]="最大发射功率",["TX POWER"]="发射功率",["FIX"]="定位",["SATS"]="卫星",
  ["SATS "]="卫星 ",["ALT"]="高度",["ALT "]="高度 ",["SPD"]="速度",["DIST"]="距离",["HOME"]="起飞点",
  ["READY TO FLY"]="准备就绪",["READY"]="就绪",["NO HOME"]="无起飞点",["AT HOME"]="在起飞点",
  ["RETURN TO HOME"]="返航",["FAILSAFE"]="失控保护",["LANDING"]="降落中",["LAND"]="降落",
  ["TX PWR"]="发射功率",["TX PWR (DYN)"]="动态功率",["TX PWR (MAX)"]="最大发射功率",
  ["NO FIX"]="未定位",["GPS READY"]="已定位",["FIX SETTLING"]="定位中",["MODEL"]="模型",
  ["LAST POSITION"]="最后位置",["LAST POS"]="最后位置",["POSITION "]="位置 ",
  ["SEARCH MODEL"]="找机",["FROM HOME"]="距起飞点",["SIGNAL"]="信号",["SIGNAL "]="信号 ",
  ["live"]="实时",["Mute"]="静音",["Close"]="关闭",["Sound on"]="开启声音",["Flight page"]="飞行页",
  ["Wait page"]="等待页",["Charge"]="电量",["CHARGE"]="电量",["FLIGHT TIME"]="飞行时间",
  ["FLOWN"]="航程",["MAX ALTITUDE"]="最大高度",["MAX ALT"]="最高",["MAX DIST"]="最大距",
  ["MAX DISTANCE"]="最大距离",["MAX SPEED"]="最大速度",["MAX SPD"]="最快",["MAX CURRENT"]="最大电流",
  ["MAX CURR"]="最大电流",["USED CAPACITY"]="已用容量",["USED CAP"]="已用",["LAST PER CELL"]="结束单节",
  ["LAST CELL"]="结束单节",["PACK CYCLES"]="电池循环",["LOW LQ"]="最低 LQ",["LOW LINK QUALITY"]="最低 LQ",
  ["MAX RANGELIMIT"]="最高信号比",["MAX TX POWER"]="最大发射功率",["MAX TX PWR"]="最大功率",
  ["RF MODE"]="射频模式",["ALERTS"]="告警",["SWITCHES"]="开关",["BUTTONS"]="按键",["CHANNELS"]="通道",
  ["PACKS"]="电池组",["RESTED"]="静置",["CYCLES"]="循环",["LAST FLOWN"]="上次飞行",["never"]="未使用",
  ["never flown"]="未使用",["today"]="当天",["NONE"]="无",["none"]="无",["Select"]="选择",["Open"]="打开",
  ["Exit"]="退出",["Last flight"]="上次飞行",["Packs"]="电池组",["Switches"]="开关",["Buttons"]="按键",
  ["Channels"]="通道",["THEN"]="然后",["Battery not charged"]="电池未充满",["Link critical"]="信号极弱",
  ["Link warning"]="信号弱",["GPS fix lost"]="定位中断",["Max altitude"]="高度超限",["Max distance"]="距离超限",
  ["Failsafe"]="失控保护",["Return to home"]="返航",["All modules ready"]="检查通过",
  ["Arming blocked"]="禁止解锁",["Failsafe: drop"]="失控保护 DROP 不返航",["Failsafe: land"]="失控时降落",
  ["Flight mode unknown"]="飞行模式未知",["Battery unknown"]="电量未知",["Link unknown"]="信号未知",
  ["Failsafe unknown"]="失控保护未知",["Rescue unknown"]="返航条件未知",["SD ERROR"]="存储失败",
}
return function(s)
  if names[s] then return names[s] end
  if type(s)~="string" or #s<5 then return s end
  local t = string.sub(s,1,4)
  if t=="LOOK" then return "等待连接..." end
  if t=="Armi" then return (string.gsub(s,"^Arming blocked: ","禁止解锁 ")) end
  if t=="GPS " then return (string.gsub(s,"GPS Rescue: (%d+) of (%d+) sats","返航卫星 %1/%2")) end
  if t=="Flig" then return (string.gsub(s,"Flight page in (%d+) s","%1 秒后进入飞行页")) end
  if t=="Wait" then return (string.gsub(s,"Wait page in (%d+) s","%1 秒后返回")) end
  if t=="Sugg" then return (string.gsub(s,"^Suggested: ","建议 ")) end
  if t=="Batt" then return (string.gsub(s,"^Battery ","电量 ")) end
  if t=="ALER" then return (string.gsub(s,"ALERTS","告警")) end
  if t=="Log " then return (string.gsub(s,"Log sensors: (%d+) of (%d+) found","日志传感器 %1/%2")) end
  if string.find(s,"^%d") then
    return (string.gsub(string.gsub(string.gsub(s," s old$"," 秒前")," min old$"," 分钟前")," SATS$"," 星"))
  end
  return s
end
