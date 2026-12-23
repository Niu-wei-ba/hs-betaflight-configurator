-- SPDX-License-Identifier: GPL-2.0-only
-- Flight Wingman by Mariator-pro, monochrome adaptation.
local core, w, owner, fault, startup
local modules={"lipo","link","gps"}
local page, row, editing, options, note, lastSearch, manual = 1, 1
local function init()
  page,row,editing,options,note,lastSearch,manual = 1,1,nil,nil,nil,nil,{}
  owner = model.getInfo().filename
  if not core then
    local chunk = loadScript("/SCRIPTS/WINGMAN/core.lua")
    core = chunk and chunk()
  end
  startup=1
  w = core and core.begin and core.begin()
  fault = not w
  if w then w.mono = true end
end

local function background()
  if owner ~= model.getInfo().filename then init() end
  if fault or not w then return end
  if startup then
    local name=modules[startup]
    if name then
      fault=not pcall(core.loadModule,w,name)
      startup=startup+1
    else
      fault=not pcall(core.start,w)
      startup=nil
    end
    return
  end
  if not pcall(core.tick,w) then fault=true return end
  if w.armed or (w.linkUp and not w.armedKnown) then
    if page==4 then page=1 end
    editing,options=nil,nil
  end
  if w.searching and not lastSearch then page=3 end
  if w.armed and lastSearch then page=1 end
  lastSearch=w.searching
end

local function format(pattern,n)
  if n == nil then return "--" end
  return string.format(pattern,n)
end
local function line(i,value,selected)
  lcd.drawText(1,i*9,tostring(value),SMLSIZE+(selected and INVERS or 0))
end
local function heading(title)
  lcd.drawFilledRectangle(0,0,LCD_W,9,FORCE)
  line(0,"WINGMAN  "..title.."  "..page.."/4",true)
end
local function summary()
  local post = w.post or (w.phase=="WAITING" and w.postKeep)
  local g,l,b=w.gpsRes or {},w.linkRes or {},w.lipo or {}
  local m=w.mods.lipo
  heading(post and "SUMMARY" or w.phase)
  if post then
    line(1,"TIME "..(post.time or "--").."   USED "..format("%.0f",post.batt and post.batt.used).."mAh")
    line(2,"MAX ALT "..format("%.0f",post.gps and post.gps.maxAlt).." m")
    line(3,"DIST "..format("%.0f",post.gps and post.gps.flown).." m")
    line(4,"MIN LQ "..format("%.0f",post.link and post.link.minLq).."%")
    line(5,"ALERTS "..#post.alerts)
  else
    local pct = b.selectedProfile and m.calculateRestPct(b)
    local mode = w.linkUp and (w.mode or "--") or "NO LINK"
    local armedText = w.armedKnown and (w.armed and "ARMED" or "DISARMED") or "ARM ?"
    line(1,mode.."  "..armedText, w.armed)
    line(2,format("%.1f",b.voltage).." V   "..format("%.0f",pct).."%   "..format("%.1f",b.current).." A")
    local linkEnabled = not w.on or w.on.link ~= false
    local valid = l.status == "running" and not l.held and not l.linkLost and w.linkUp
    local lq = valid and l.snapshot and l.snapshot.rqly or nil
    local rss = valid and l.linkRssi or nil
    line(3,linkEnabled and ("LQ "..format("%.0f",lq).."%   RSS "..format("%.0f",rss).." dBm") or "LINK OFF")
    if w.on and w.on.gps==false then line(4,"GPS OFF") else line(4,"SAT "..(g.sats or "--").."  ALT "..format("%.0f",g.alt).."m  "..format("%.0f",g.distanceM).."m") end
    local status = w.preStatus and w.phase=="PRE" and (w.preStatus.line or w.preStatus.ready)
    if w.setupError then status="SETUP: SEE CONFIGURATOR"
    elseif not w.linkUp or l.linkLost then status="LINK LOST"
    elseif w.gps and w.gps.ioError then status="SD ERROR: SCAN QR"
    elseif w.alert then status=w.alert
    elseif b.pendingSelection then status="SELECT PACK"
    elseif g.fixLost then status="GPS LOST"
    elseif linkEnabled and not valid then status="LINK DATA --"
    elseif (l.stage or 0)>0 then status="LOW LINK"
    elseif pct then
      local low,crit=m.getThresholds(b)
      if pct<=crit then status="CRITICAL BAT" elseif pct<=low then status="LOW BAT" end
    end
    line(5,string.sub(status or (w.armed and "FLIGHT" or "MONITOR"),1,math.floor(LCD_W/5)),status~=nil)
  end
  line(6,"ENT: next   Hold EXIT")
end

local function diagnostics()
  heading("CHECK")
  local p=w.preStatus
  local reason = w.armReason or (w.armBlocked and "ARM BLOCKED") or (w.phase=="PRE" and p and p.line) or ""
  line(1,w.fcInfo or "FC / MSP --")
  line(2,not w.linkUp and "NO LINK" or not w.armedKnown and "ARM ?" or w.armed and "ARMED" or w.phase=="PRE" and p and p.ready or w.phase)
  line(3,string.sub(reason,1,24))
  line(4,string.sub(reason,25,48))
  local g=w.gps
  line(5,g and g.lastLat and (format("%.5f",g.lastLat).."  "..format("%.5f",g.lastLon)) or "GPS --")
  line(6,"ENT: find   Hold EXIT")
end

local function finder()
  if not w.mods.gps then heading("FIND") line(2,"GPS CORE MISSING") return end
  local g=w.gps or {}
  local v=w.search
  if not v then
    local p=g.lastLat and {lat=g.lastLat,lon=g.lastLon} or g.previous
    if not p then heading("FIND") line(2,"NO POSITION") line(6,"ENT: settings") return end
    v={lat=p.lat,lon=p.lon,live=w.linkUp and g.lastAt==w.lastTick*10,stamp=p.stamp,unsaved=p.unsaved}
    v.url=w.mods.gps.mapUrl(v.lat,v.lon)
    core.updateQr(manual,v)
    if not v.qr then core.stepQr(manual) end
  end
  if v.qr then
    for _,run in ipairs(v.qr.runs) do
      lcd.drawFilledRectangle(3+(run[2]-1)*2,3+(run[1]-1)*2,run[3]*2,2,FORCE)
    end
  else lcd.drawText(8,25,"QR...",SMLSIZE) end
  local function label(i,s) lcd.drawText(66,i*9,s,SMLSIZE) end
  label(0,v.live and "LIVE" or v.unsaved and "RAM ONLY" or v.stamp and "SAVED" or "LAST GPS")
  label(1,format("%.5f",v.lat))
  label(2,format("%.5f",v.lon))
  label(3,v.stamp and string.sub(v.stamp,1,10) or (v.sector or "").." "..format("%.0f",v.distM).." m")
  label(4,v.stamp and string.sub(v.stamp,12) or format("%.0f",v.signal)..(v.rawRssi and " dBm*" or " dBm"))
  label(5,(g.ioError or g.logError) and "SD ERROR" or w.searching and ((w.finderMuted or w.finderSound==false) and "Muted" or "Hold: mute") or "Hold EXIT")
  label(6,"ENT: next")
end

local function enterSettings()
  local b=w.lipo
  if not b or not b.config then note="SETUP ON PC" return end
  local cfg=b.config
  local low,crit=w.mods.lipo.getThresholds(b)
  options={low,crit,cfg.audio~=false,cfg.haptic==true,profile=b.selectedProfile and b.selectedProfile.id,gen=cfg.generation}
  options.original={low,crit,options[3],options[4]}
  row=1
end

local function thresholdTarget(cfg)
  if not options.profile then return cfg end
  for _,p in ipairs(cfg.batteries) do
    if p.id==options.profile then return p end
  end
end

local function save()
  local b,m=w.lipo,w.mods.lipo
  -- Auto-selection may finish while the settings page is open.
  if (b.selectedProfile and b.selectedProfile.id)~=options.profile then return "RELOAD PROFILE" end
  if b.saveJob then return "RELOAD CONFIG" end
  local cfg=m.loadConfig(true)
  if not cfg or cfg.generation~=options.gen then return "RELOAD CONFIG" end
  local target=thresholdTarget(cfg)
  if not target then return "RELOAD PROFILE" end
  local orig=options.original
  local low,crit=options[1]~=orig[1],options[2]~=orig[2]
  local voice,vibration=options[3]~=orig[3],options[4]~=orig[4]
  if not (low or crit or voice or vibration) then return "NO CHANGES" end
  if options[1]<=options[2] then return "LOW MUST EXCEED CRIT" end

  -- Unset per-profile fields must keep inheriting the global limits.
  if low then target.warnPct=options[1] end
  if crit then target.critPct=options[2] end
  local pending={{m,cfg}}
  if voice or vibration then
    if not w.mods.gps or not w.mods.link then return "MISSING CORE" end
    for _,mod in ipairs({w.mods.gps,w.mods.link}) do
      local c,err=mod.loadConfig(true)
      if err=="missing" then c=mod.defaultConfig() end
      if not c then return "CONFIG ERROR" end
      if (voice and c.audio~=options[3]) or (vibration and c.haptic~=options[4]) then
        pending[#pending+1]={mod,c}
      end
    end
  end
  for _,item in ipairs(pending) do
    local mod,c=item[1],item[2]
    if voice then c.audio=options[3] end
    if vibration then c.haptic=options[4] end
    if not mod.saveConfig(c) then return "SD ERROR: CHECK ALL" end
    local back=mod.loadConfig(true)
    if not back or back.generation~=c.generation or back.audio~=c.audio or back.haptic~=c.haptic then
      return "READBACK FAILED"
    end
    for _,k in ipairs(mod.SOUND_KEYS) do
      if back.sounds[k]~=c.sounds[k] then return "READBACK FAILED" end
    end
    if mod==m then
      local saved=thresholdTarget(back)
      if not saved or saved.warnPct~=target.warnPct or saved.critPct~=target.critPct then
        return "READBACK FAILED"
      end
      b.config,b.lastGeneration=back,back.generation
      if options.profile then b.selectedProfile=saved end
    else
      mod.applyConfigOverrides(back)
    end
  end
  return "SAVED"
end
local function settings(delta,confirm)
  heading("SETUP")
  if not options then
    line(2,note or "SETUP ON PC") line(5,"ENT: back")
    if confirm then page,note=1,nil end
    return
  end
  if confirm then
    if row>=5 then
      if row==5 then note=save() else note="CANCELLED" end
      options,editing=nil,nil
      line(2,note)
      return
    elseif row<=2 then editing=not editing
    else options[row]=not options[row] end
  end
  if editing then options[row]=math.min(99,math.max(1,options[row]+delta))
  else row=(row+delta-1)%6+1 end
  for i,key in ipairs({"Low %","Critical %","Voice","Vibration","Save","Cancel"}) do
    local v=options[i]
    line(i,key.."  "..(i<=2 and tostring(v) or i<=4 and (v and "ON" or "OFF") or "")..(editing and row==i and " *" or ""),row==i)
  end
end
local function run(event)
  background()
  lcd.clear()
  if fault then line(1,"WINGMAN CORE ERROR") return 0 end
  if startup then line(1,"LOADING "..startup.."/4") return 0 end
  if event and (event==EVT_EXIT_BREAK or event==EVT_VIRTUAL_EXIT or event==EVT_EXIT_LONG) then
    if w.searching then core.closeSearch(w) end
    page,options,editing,lastSearch,manual=1,nil,nil,nil,{}
    summary()
    return 2
  end
  local confirm=event and (event==EVT_ENTER_BREAK or event==EVT_VIRTUAL_ENTER)
  local delta=0
  if event and (event==EVT_VIRTUAL_NEXT or event==EVT_PLUS_FIRST or event==EVT_ROT_RIGHT) then delta=1
  elseif event and (event==EVT_VIRTUAL_PREV or event==EVT_MINUS_FIRST or event==EVT_ROT_LEFT) then delta=-1 end
  if w.searching and event and event==EVT_ENTER_LONG then w.finderMuted=not w.finderMuted end
  if w.lipo and w.lipo.pendingSelection and w.armedKnown and not w.armed and w.linkUp then
    local b,m=w.lipo,w.mods.lipo
    local list=m.activeSelectionList(b)
    if #list>0 then
      b.popupCursor=((b.popupCursor or 1)+delta-1)%#list+1
      local pick=list[b.popupCursor]
      heading("PACK")
      line(2,string.sub(pick.profile.name or "PACK",1,19).." #"..pick.pos)
      line(4,"Wheel +/-   ENT: select")
      if confirm then m.commitSlot(b,pick) end
      return 0
    end
  end
  if page==4 then settings(delta,confirm) return 0 end
  if confirm or delta~=0 then
    page=(page-1+(confirm and 1 or delta))%4+1
    if page==4 then
      if w.armed or (w.linkUp and not w.armedKnown) or (not w.linkUp and w.phase=="FLIGHT") then page=1
      else enterSettings() end
    end
  end
  if page==1 then summary() elseif page==2 then diagnostics() elseif page==3 then finder() else settings(0,false) end
  return 0
end
return {init=init,run=run,background=background}
