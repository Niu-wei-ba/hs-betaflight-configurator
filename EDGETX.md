# EdgeTX 遥控器 · 2026.12 Web / PWA

从未连接飞控的左侧菜单进入「EdgeTX 遥控器」。无需登录。遥控器选择 USB 存储模式，也可用读卡器。建议先在复制出的目录试用，完整备份请保存到电脑上的另一处。

## 使用与恢复

连接目录或点击「重新扫描」会完整检查资源。写入后仅更新本次涉及的文件，复用当前连接中未改动的语音和图片检查结果。如果用电脑文件管理器或其他程序改过卡内文件，请手动重新扫描。每次写入仍需选择备份目录，并校验原文件、备份和写入后的文件。

1. 桌面 Chrome / Edge 在 HTTPS 或本机地址下点击「连接遥控器」，选择含 `edgetx.sdcard.version` 的目录。无法选择盘符时可单独授权 `SOUNDS`、`IMAGES` 或 `THEMES`。没有目录写入能力时，导入目录或 ZIP，编辑后导出并手动复制。导出修改 ZIP 不会执行删除。
2. 确认型号或分辨率、目标语言和主题。扫描得到的版本属于 SD 资源。多尺寸背景不能证明机型，主题和语言选择也不会改动遥控器配置。黑白屏可管理语音、文件和备份。
3. 编辑、试听或预览，将结果加入清单。壁纸优先覆盖当前尺寸，再找通用背景。桌面模拟元素不会写入图像。语音默认输出单声道 16 kHz、16 位 PCM WAV。自定义音轨可在「语音绑定」中分配给开关，主题和语音包在安装后手动启用。
4. 在「查看并应用」核对每个路径。每次点击「选择备份位置并应用」，选择电脑上的文件夹。先生成独立的 EdgeTX ZIP 并回读校验，成功后才写卡。取消或备份失败均不会写入。移动和重命名使用复制、回读验证、删除。出现权限、配额、冲突或校验问题时停止后续操作。确认完成后安全弹出磁盘，再重载遥控器资源。
5. 中断时重新授权同一张卡、同一目录范围，在「备份恢复」查看已校验文件，整次或逐项恢复。若当前内容与写入前后均不符，请先导出原文件和现文件，手动比对。新备份保存在所选目录。重新打开页面后用「从备份 ZIP 恢复」，保留包内的 .edgetx-restore.json 以便撤销新增项。
6. 完整和分类备份可流式导出。ZIP 恢复只合并文件，按清单确认同名覆盖。导入上限为 512 MiB、20,000 项，超限请在电脑上解压，分批上传。

## 旧版 EdgeTX 语音绑定

选择包含 `RADIO`、`MODELS` 和 `SOUNDS` 的根目录或完整备份。在「语音绑定」中核对机型、配置版本和当前模型。工具栏的 SD 版本来自资源包，语音绑定根据 `RADIO/radio.yml` 和模型文件中的 `semver` 选择读写格式。请勿手改版本号。

- 支持相应机型的 2.8.x、2.9.x、2.10.x、2.11.x、2.12.x、3.0.x 和 3.1.x 配置。2.9.x 可编辑兼容的 2.8.x 模型。其他跨系列模型请先在遥控器上加载并保存。
- Boxer 2.8.x 和 2.9.x 支持 SA 至 SF，以及已校准的 POT3 六段开关。音轨名最多 6 个字符，不含 `.wav`。对长文件名，可在「语音管理」中选择「绑定到开关」，另存短文件名并保留原音轨。
- 2.8.x 和 2.9.x 使用两段式播放定义，例如 `armed,!1x`。修改音轨时保留原有的重复秒数。选择全局或模型范围后，核对启动播报选项并加入清单。重新扫描后如原配置已更换，清除失效草稿，再按当前配置绑定。

## 本地验证

使用 Node.js 24 和 npm，在此分支执行以下命令。首次运行先执行 `npm ci`。

```sh
npm run lint
npx vitest run test/edgetx test/js/sidebar_items.test.ts
VITE_WEB_BASE_PATH=/v/2026.12.1/ npm run build
npm run preview -- --host 127.0.0.1 --port 4198 --base /v/2026.12.1/
```

样本测试默认跳过。设置环境变量 `EDGETX_FIXTURES` 指向以下 ZIP 所在目录即可启用。只用官方原包，按下表改文件名，无需解压。核对上游提供的摘要，主题的 latest 可能更新，样本变化时先检查结构、授权和数量。

| 上游 | 测试目录内文件 |
| --- | --- |
| [SD 2.12.3](https://github.com/EdgeTX/edgetx-sdcard/releases/tag/v2.12.3) | bw128x64.zip、bw212x64.zip、c320x240.zip、c320x480.zip、c480x272.zip、c480x320.zip、c800x480.zip |
| [SD 2.10.5](https://github.com/EdgeTX/edgetx-sdcard/releases/tag/v2.10.5) 和 [SD 2.11.5](https://github.com/EdgeTX/edgetx-sdcard/releases/tag/v2.11.5) | 各自的 c480x272.zip 改为 v2.10.5.zip、v2.11.5.zip |
| [语音 2.12.3](https://github.com/EdgeTX/edgetx-sdcard-sounds/releases/tag/v2.12.3) | 标准中文、英文包分别改为 cn.zip、en.zip |
| [主题合集](https://github.com/EdgeTX/themes/releases/tag/latest) | themes.zip，初始样本为 66 套 |

## 官方资源同步

- 在装有 curl 的环境运行 `node scripts/sync-edgetx.ts`。默认只在系统临时目录的 `edgetx-sync` 生成资源和索引。核对版本、摘要、语言、主题作者和授权声明。只有标准 cn、en 及脚本白名单内且声明仍匹配的主题会镜像，其他资源走官方链接。
- 发布前记录现有 `catalog/index.json` 的 SHA-256。由受信环境注入 `COS_SECRET_ID` 和 `COS_SECRET_KEY`，执行 `node scripts/sync-edgetx.ts --publish`。密钥不得进入 Vite 环境变量、源码或构建包。发布限下载桶 `edgetx/` 前缀。先校验版本化对象、CDN 响应和跨域头，最后发布可变索引。
- 从本地、Dev 和正式站分别检查 [在线索引](https://download.hs-fpv.com/edgetx/catalog/index.json) 的跨域读取和安装预览。需要回退时，核对历史索引 `catalog/history/<上一版 SHA-256>.json` 的摘要，将其复制回同前缀的 `catalog/index.json`，保持 JSON 类型和 `no-cache, max-age=0, must-revalidate`，重新验证。保留历史包。

## 实机验收清单

浏览器沙盒和官方样本测试不能替代实机。优先用 T15 Pro、TX15、TX16S，记录操作系统、浏览器版本、遥控器固件与 SD 资源版本。用备份副本测试拔线和空间不足。

- [ ] 原生目录选择、子目录授权、拒绝写权限、断开重连和重新扫描。
- [ ] 导入、真实麦克风录制、整包安装后，遥控器重启可播放。
- [ ] 通用与带尺寸壁纸、开机图、模型图、主题切换，逐台查看显示效果。
- [ ] 对比操作前后的 RADIO、MODELS 文件哈希，检查修改资源未误改配置。
- [ ] 恢复后核对 SHA-256 并再次重启，原音和画面恢复。
- [ ] 实机通过后进入 2026.12 Dev，验证 PWA 更新、离线编辑和在线安装，再进行用户验收。

## Lua 商店

在 2026.12 网页或 PWA 的「EdgeTX 遥控器」里打开「Lua 商店」。未连接时可以浏览教程和下载 ZIP。打开遥控器页面后，即使断网也能安装内置的花生寻机。联网后点「刷新资源」可重新获取已签名的目录。

1. 授权 SD 卡根目录。仅授权 SCRIPTS 或 WIDGETS 时只会安装匹配的版本，需要另行确认根目录 LOGS 可写。型号不明确时先选择屏幕。SD 资源版本不能证明固件版本。
2. 选「一键安装」，核对来源和清单。每次写入均要选择电脑上的备份文件夹，取消会停止操作。商店单独处理脚本，待修改清单不会随脚本一起写入。写入后请安全弹出、重启，并按自动打开的说明启用。
3. 黑白屏使用 `SCRIPTS/TELEMETRY/HSFind.lua`，在当前模型的 MDL → DISPLAY 空白遥测页选择 Script → HSFind。长按 EXIT 或 RTN 直到返回主屏，短按只显示提示。彩屏使用 `WIDGETS/HSFind/main.lua`，在模型主屏添加普通桌面组件 HSFind，进入全屏扫码。起飞前确认 GPS 遥测有效并检查 LIVE 状态。二维码包含位置，请勿随意分享。
4. 更新时只清理列出的同名编译缓存。卸载前先移除绑定，寻机日志会保留。内容不明的同名文件不会自动卸载。展开「恢复脚本备份」选择本次记录，或导入写入前保存的可信 ZIP。先核对原卡和授权范围，恢复同样会生成新的备份。混合多项业务的备份请到「备份恢复」处理。

### 人工审核与发布

- HSFind 的两个源文件和七张模拟图取自花生寻机通用包。变更需从 hs-fpv 项目的 tools/gx12 重新生成并验证。保持 Lua 文件字节一致，勿自动转换换行。只将公钥 `src/js/edgetx/lua/public.json` 提交到仓库。
- 以 `src/js/edgetx/lua/hsfind/index.json` 为样例，添加同级的脚本 ID 目录。按版本填写署名、许可、更新记录、中文说明和适配范围。每个屏幕只能对应一个版本，每个版本指定固定目标文件、字节数和 SHA-256。将已发布的旧版摘要加入对应文件的 history。将源码与资源放到描述文件旁，在 previews 中提供与尺寸匹配的 PNG。脚本变更必须人工审查代码、验证授权并提升版本号。
- 支持 SCRIPTS 下的 TELEMETRY、TOOLS、FUNCTIONS、MIXES、RGBLED 和 WIDGETS 下以 main.lua 为入口的独立组件目录。LOGS 仅可由安装器按需建目录。不能指定配置或固件路径。浏览器不会执行 Lua。
- 使用 Node 24 和 curl，在受信环境运行 `node scripts/sync-edgetx-lua.ts`。工具从 `EDGETX_LUA_KEY` 或 `~/.config/hs-fpv/edgetx-lua-signing.pem` 读取 P-256 私钥。私钥需单独加密备份，禁止放入仓库、前端环境变量或 COS。工具会验证描述文件、大小、哈希和预览尺寸，生成 ZIP 与签名索引并在系统临时目录输出。签名为对 payload 原始 UTF-8 字节的 ECDSA SHA-256 签名，使用 IEEE P1363 编码和 Base64。
- 核对输出后，在发布环境注入 COS_SECRET_ID 和 COS_SECRET_KEY，运行 `node scripts/sync-edgetx-lua.ts --publish`。仅发布到 edgetx/lua/，先校验资源的 CDN 回读与跨域，再切换 catalog/index.json。发版期间避免并行发布。旧索引存放在 catalog/history/，可验证历史签名后恢复索引。已随网页内置的同一版本优先使用本地文件，远程回滚不会降级内置版本。
- 发布后在 Chrome 验证刷新索引、下载、旧版更新、安装后启用及备份恢复。正式上线前仍需在真实遥控器上验收，不能把模拟目录测试当作实机通过。
