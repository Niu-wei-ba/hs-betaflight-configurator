-- SPDX-License-Identifier: GPL-3.0-or-later
local function run(event)
  if event == EVT_VIRTUAL_EXIT then return 2 end
  local ink = lcd.RGB(22, 42, 68)
  local blue = lcd.RGB(0, 115, 192)
  local track = lcd.RGB(204, 224, 238)
  local white = lcd.RGB(255, 255, 255)
  lcd.clear()
  lcd.drawFilledRectangle(0, 0, 480, 272, white)
  lcd.drawFilledRectangle(0, 0, 480, 48, ink)
  lcd.drawText(16, 9, "HS-FPV", MIDSIZE + lcd.RGB(255, 192, 20))
  lcd.drawText(463, 10, "CHANNEL MONITOR", RIGHT + MIDSIZE + white)
  for i = 1, 4 do
    local y = 10 + i * 52
    local value = getValue("ch" .. i)
    local length = math.min(136, math.floor(math.abs(value) * 136 / 1024))
    lcd.drawText(18, y, "CH" .. i, MIDSIZE + ink)
    lcd.drawFilledRectangle(98, y + 10, 272, 10, track)
    if length > 0 then
      lcd.drawFilledRectangle(value < 0 and 234 - length or 234, y + 10, length, 10, blue)
    end
    lcd.drawFilledRectangle(233, y + 4, 2, 22, ink)
    lcd.drawText(461, y, math.floor(value * 100 / 1024) .. "%", RIGHT + MIDSIZE + ink)
  end
  return 0
end
return { run = run }
