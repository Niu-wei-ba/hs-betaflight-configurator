# EdgeTX 遥控器 · 2026.12 Web / PWA

从未连接飞控的左侧菜单进入「EdgeTX 遥控器」。无需登录。遥控器选择 USB 存储模式，也可用读卡器。建议先在复制出的目录试用，完整备份请保存到电脑上的另一处。

## 使用与恢复

1. 桌面 Chrome / Edge 在 HTTPS 或本机地址下点击「连接遥控器」，选择含 `edgetx.sdcard.version` 的目录。无法选择盘符时可单独授权 `SOUNDS`、`IMAGES` 或 `THEMES`。没有目录写入能力时，导入目录或 ZIP，编辑后导出并手动复制。导出修改 ZIP 不会执行删除。
2. 确认型号或分辨率、目标语言和主题。扫描得到的版本属于 SD 资源。多尺寸背景不能证明机型，主题和语言选择也不会改动遥控器配置。黑白屏可管理语音、文件和备份。
3. 编辑、试听或预览，将结果加入清单。壁纸优先覆盖当前尺寸，再找通用背景。桌面模拟元素不会写入图像。语音默认输出单声道 16 kHz、16 位 PCM WAV。自定义音轨在遥控器端绑定，主题和语音包在安装后手动启用。
4. 在「查看并应用」核对每个路径。每次点击「选择备份位置并应用」，选择电脑上的文件夹。先生成独立的 EdgeTX ZIP 并回读校验，成功后才写卡。取消或备份失败均不会写入。移动和重命名使用复制、回读验证、删除。出现权限、配额、冲突或校验问题时停止后续操作。确认完成后安全弹出磁盘，再重载遥控器资源。
5. 中断时重新授权同一张卡、同一目录范围，在「备份恢复」查看已校验文件，整次或逐项恢复。若当前内容与写入前后均不符，请先导出原文件和现文件，手动比对。新备份保存在所选目录。重新打开页面后用「从备份 ZIP 恢复」，保留包内的 .edgetx-restore.json 以便撤销新增项。
6. 完整和分类备份可流式导出。ZIP 恢复只合并文件，按清单确认同名覆盖。导入上限为 512 MiB、20,000 项，超限请在电脑上解压，分批上传。配置只能只读预览或手动管理文件。没有固件刷写、Lua 执行或模型绑定功能。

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
