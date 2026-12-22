-- SPDX-License-Identifier: GPL-3.0-or-later
local function run(event)
  if event == EVT_VIRTUAL_EXIT then return 2 end
  lcd.clear()
  lcd.drawText(1, 0, "HS-FPV  /  LUA", INVERS)
  for i = 1, 4 do
    local y = 12 * i
    local value = getValue("ch" .. i)
    lcd.drawText(1, y, "CH" .. i)
    lcd.drawRectangle(24, y, 70, 7)
    lcd.drawFilledRectangle(25, y + 1, math.max(1, math.min(68, 34 + math.floor(value * 34 / 1024))), 5)
    lcd.drawNumber(127, y, math.floor(value * 100 / 1024), RIGHT)
  end
  return 0
end
return { run = run }
