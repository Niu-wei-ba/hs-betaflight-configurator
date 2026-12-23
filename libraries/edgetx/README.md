# EdgeTX TX16S 与 GX12 网页模拟器

## 来源与版本

- 上游为 [EdgeTX/edgetx](https://github.com/EdgeTX/edgetx/tree/68d4858c322ae91973daab8df1ef772281c2a13f)，提交 `68d4858c322ae91973daab8df1ef772281c2a13f`。Copyright © EdgeTX 及其贡献者，许可见 [GNU GPL v2](./LICENSE)。发布模拟器时请保留版权和许可声明，并提供对应版本的完整源码、构建脚本和本地修改。
- [官方 TX16S 模块](https://edgetx-simulator.edgetx.workers.dev/edgetx-tx16s-simulator.wasm)适用于 RadioMaster TX16S / Mark II。文件内版本为 `pre-3.1.0-main (68d4858c)`，大小 5,431,353 字节，SHA-256 为 `9a345f675313ecbdc1ee6023534df077123f71c3f64b5ea13f3468562c1a3072`。
- [官方 GX12 模块](https://edgetx-simulator.edgetx.workers.dev/edgetx-gx12-simulator.wasm)在本仓库保存为 `edgetx-gx12-simulator.wasm`。文件内版本为 `pre-3.1.0-main`，构建于 2026-12-21，大小 1,500,247 字节，SHA-256 为 `7692851c6c5d9be0c8a5403605dd67a4932a8ee1879216c9e84c5e7b8a442f15`。官方地址随夜间构建更新。地面站通过 Vite 打包本地副本，运行时无需访问上游。
- 本目录的七个 TypeScript 文件来自同一提交的 [web/src/lib](https://github.com/EdgeTX/edgetx/tree/68d4858c322ae91973daab8df1ef772281c2a13f/web/src/lib)。`wasm-runner.ts` 与 `worker.ts` 启动 WASI 线程，`fs-worker.ts`、`fs-proxy-*.ts` 和 `opfs-backend.ts` 管理虚拟 SD 卡。`aux-serial-stubs.ts` 提供空串口接口。地面站负责界面、128×64 单色屏解码和 480×272 RGB565 彩屏解码。

## 在花生版地面站试用

运行 `npm run dev` 后打开地面站，在「EdgeTX 遥控器」中选择「遥控器模拟器」。也可以在 Web 入口追加 `?edgetx-simulator=1`。本地预览优先使用新版桌面 Chrome 或 Edge。

1. 首次打开默认进入 TX16S 彩屏。点击顶部机型按钮可以切换到 GX12 黑白屏，浏览器会记住上次选择。切换前保存当前模型，固件发出 `sdDone` 后再关闭文件线程。两款机型都采用上游的快速启动选项，跳过开机动画、校准和硬件告警。
2. TX16S 支持鼠标或单指操作触屏。点击左上角打开菜单，按 MDL 后点 Model name 可以用软键盘改名。全新虚拟卡使用 [初始模型](../../src/js/edgetx/simulator/tx16s-model1.yml)，源自该固件新建的 MODEL01，去除注册号，添加 Outputs、ModelBmp 和 Timer。只要 MODELS 或 RADIO 下有已有文件就跳过此步骤。六段开关使用 ADC 5，S1、S2、LS 和 RS 分别使用 ADC 4、6、7 和 8。
3. GX12 按 MDL 选择模型，再用 PAGE+ 切到 SETUP。用上下滚轮、ENT 和 RTN 修改名称。点击「保存并关机」，重新开机后核对 LCD 上的模型名。
4. 在 TX16S 按 SYS，触摸 Tools → Apps → HSdemo。在 GX12 按 SYS 选 HSdemo，再按 ENT。拖动摇杆可以同时核对脚本与下方通道数据。支持导入单个 UTF-8 的 `.lua` 源文件，大小不超过 512 KB。TX16S 支持工具脚本，文件名主体最多 32 个英文字母、数字、短横线或下划线，中间可含空格。GX12 支持工具和遥测脚本，文件名主体最长 6 个字符且不能含空格。替换文件会移除同名编译缓存。
5. 页面中的飞机、射频链路和飞控均为模拟。模拟结果不能用来判断真机飞前检查、链路或返航是否正常。

本地还对上游的 WASI、文件代理和 OPFS 代码补充了严格类型和启动错误处理。文件线程在真正空闲时才让出事件循环，避免模型列表每帧查询 SD 卡时反复等待定时器。虚拟卡的 RADIO 和 MODELS 目录合并连续小写入，读取、截断、同步或关闭会先写回缓冲区。更新时请保留这些差异，使用同一提交的 WASM 和主机接口。

## 模拟飞机与浏览器定位

开机后默认连接一架未解锁的模拟飞机。地面站通过固件的 `simuSendTelemetry` 输入 CRSF 帧。模拟的链路质量为 100%，6S 电池电压为 24.6 V，飞行模式为 ACRO。点击「断开飞机」可观察失联状态，点击「连接飞机」可恢复。

- 点击「使用浏览器定位」并授权。浏览器提供经纬度和精度，若可用也提供海拔、速度和航向。卫星数 15、3D 定位状态和 PDOP 1.1 是模拟值。定位需要 HTTPS 或本机地址。先请求普通精度的位置，允许使用浏览器 30 秒以内的定位结果，再跟踪实时位置。定位超时会尝试切换精度。请检查系统定位服务和站点权限，若内置浏览器无法定位，可复制模拟器链接在 Chrome 或 Edge 中重试。链接只包含机型和页面入口，不包含位置或虚拟卡数据。权限被拒绝、定位失败或停止定位时，不使用预设坐标。停止定位后，花生寻机会保留最后一次位置并标为「最后位置」或 LAST GPS。
- 坐标直接送入本机模拟器。当前 Lua 脚本可以读取位置并写入虚拟卡，例如花生寻机的寻机记录。关机、切换机型、断开飞机、退出试运行和离开页面会停止定位。同一机型安装脚本和进入试运行时会延续已启用的定位。
- 新卡使用来自相同固件的 [GX12 初始模型](../../src/js/edgetx/simulator/gx12-model00.yml) 或 TX16S 初始模型，预置遥测传感器。保留已有模型的传感器和混控。已有模型如缺少 GPS，请启用定位后从 EdgeTX 遥测菜单搜索传感器，或直接用商店试运行。

## 从 Lua 商店安装到模拟器

进入「Lua 商店」，在脚本卡片或详情页底部选择 GX12 或 TX16S，点击「安装到模拟器」。也可以直接打开模拟器顶部的「Lua 商店」，点击「一键安装」。网页入口可追加 `?edgetx-simulator=1&radio=gx12&lua-shop=1` 打开 GX12 商店，换成 `radio=tx16s` 可打开彩屏商店。链接只展开商店，不触发安装。

- 商店按屏幕尺寸匹配安装包。两款机型支持工具脚本，GX12 还支持遥测脚本，TX16S 还支持桌面组件。在线目录使用签名校验的 `catalog/index-v2.json`，脚本和配套文件校验大小与 SHA-256。在线索引不可用时仍展示内置的花生寻机与 Flight Wingman。
- 安装到模拟器只使用当前浏览器的虚拟 SD 卡，无需连接真机。运行中的模拟器先保存并关机，更新脚本、清除相应编译缓存并回读后重新启动。花生寻机遇到同名自定义文件会提示确认。Flight Wingman 的多目录包遇到未知版本或大小写冲突时会停止安装，保留原文件。关闭占用同一机型的其他模拟器后可以重试。
- 「试运行」使用独立的 `hs-gx12-trial` 或 `hs-tx16s-trial` 虚拟卡，每次重建临时模型并复制已校验的文件。正常退出时删除临时卡中的日志和模型并回到原模型。异常关闭遗留的临时卡会在下次试运行时清理。
- TX16S 试运行使用独立的简体中文菜单配置，中文字体随菜单语言加载。语音目录仍为 `SOUNDS/en`。若 Wingman 显示「更新」，请先更新虚拟卡中的脚本。试运行不改变原虚拟卡的语言。手动绑定组件时可在遥控器的系统设置中将菜单语言改为简体中文。GX12 的 Wingman 黑白界面沿用英文。
- Flight Wingman 试运行绑定示例电池。网页固件没有导出飞控请求回调，仅在该脚本的临时模型中循环送入模拟的只读 MSP 回复，供脚本匹配飞控、失控保护和 GPS 信息。显示的 BTFL SIM、GPS Rescue 和飞前检查结果只描述模拟飞机。
- 要在自己的虚拟模型中保留显示位置，GX12 按 MDL → DISPLAY → Script 选择脚本，按 TELE 查看。TX16S 进入 UI Setup → Screen 1 → Setup widgets，选择区域并添加组件。试运行默认按组件目录名绑定。Flight Wingman 的目录名为 `WINGMAN`，按注册名 `Wingman` 绑定。

## GX12 真机投屏

投屏使用真机输入驱动网页里独立运行的 GX12 固件。画面、模型和 Lua 工具来自浏览器中的虚拟 SD 卡。GXProbe 只发送操作数据，不传输 LCD 像素，也不同步真机模型。模拟器不会向遥控器发送串口命令。

1. 在已安装 `SCRIPTS/TOOLS/GXProbe.lua` 的 GX12 上将 USB-VCP 设为 LUA，连接 USB 数据线时选择 Serial。打开工具中的 GXProbe，让它保持在前台，检查 Time 持续增加。
2. 在桌面 Chrome 或 Edge 中打开 HTTPS 或本机地面站，选「遥控器模拟器 → GX12 黑白屏 → 真机投屏」，在系统弹窗选 GX12 串口。也可以通过 `?edgetx-simulator=1&radio=gx12` 直接进入 GX12 页面。
3. 看到「实时投屏」及递增的帧数后，短按 SYS 打开模拟器工具菜单。若左右手油门显示不符，在「跟随模拟器」下拉框中指定真机的 Mode 1–4。这个选项只改变摇杆的显示布局。
4. 点击「断开投屏」释放串口。真机长按 RTN 可退出脚本。超过 1.2 秒收不到新帧时，模拟器释放按键并恢复手动控制。保持连接时，重新收到有效数据即可继续。

接收格式为每行一帧的 `GX,time,event,rud,ele,thr,ail,sa,sb,sc,sd,se,sf,sg,sh`。时间单位为 10 毫秒，静止时约每秒 10 帧，有事件时立即发送。不可用的输入用 `-` 表示。脚本未上报的旋钮、侧滑杆、微调和 SW1–SW6 可用网页控件操作。TX16S 彩屏模拟器独立运行，未接入 GX12 的串口协议。

### macOS 本地调试

不支持 Web Serial 的内置浏览器可用只读串口桥。在装有 pyserial 的 Python 3.9+ 环境中，从仓库根目录分别运行以下两个命令。

```sh
npm run dev -- --host 127.0.0.1 --port 5192 --strictPort
python3 scripts/edgetx-gxprobe-bridge.py
```

打开 [本地投屏](http://127.0.0.1:5192/?edgetx-simulator=1&radio=gx12&gxprobe=local)。该模式限开发环境，桥只接受来自指定本机页面的事件流请求，仅在有订阅时读取 GX12 串口。若要改用 Web Serial，请先断开所有串口桥页面。按 Ctrl+C 停止串口桥。

## 从源码构建

在独立目录准备 Git、CMake、Python 3.13、uv 和 WASI SDK 25。按[上游构建说明](https://github.com/EdgeTX/edgetx/blob/68d4858c322ae91973daab8df1ef772281c2a13f/web/README.md#building-wasm-modules)，可通过 `WASI_SDK_PATH` 指定 SDK，也可让脚本自动获取。通过 `FLAVOR` 分别选择两个目标。

```sh
git clone https://github.com/EdgeTX/edgetx.git
cd edgetx
git checkout --detach 68d4858c322ae91973daab8df1ef772281c2a13f
git submodule update --init --recursive
uv sync --python 3.13
. .venv/bin/activate
FLAVOR=tx16s tools/build-wasm-modules.sh
shasum -a 256 output/edgetx-tx16s-simulator.wasm
FLAVOR=gx12 tools/build-wasm-modules.sh
shasum -a 256 output/edgetx-gx12-simulator.wasm
```

构建时间、版本后缀和工具链会影响二进制摘要。要恢复原始字节，请从本仓库对应提交取回文件并核对上面的 SHA-256。

## 托管与维护

在 HTTPS 或 localhost 下运行。以 [Nginx 示例](../../deploy/nginx/betaflight.hs-fpv.com.conf) 的 `/v/2026.12.1/` 为基准，按以下范围配置响应头。CDN 和 Service Worker 也要保留这些响应头。

| 资源 | 响应头 |
| --- | --- |
| `edgetx-simulator.html` | `X-Frame-Options: SAMEORIGIN`、`Content-Security-Policy: frame-ancestors 'self'`、`Document-Isolation-Policy: isolate-and-credentialless`、`Cross-Origin-Embedder-Policy: require-corp`、`Cross-Origin-Opener-Policy: same-origin` |
| `assets/worker-<hash>.js` 和 `assets/fs-worker-<hash>.js` | `Cross-Origin-Embedder-Policy: require-corp`，保留站点默认禁止嵌入策略 |
| 其余页面 | 保持 `X-Frame-Options: DENY` 和 `Content-Security-Policy: frame-ancestors 'none'` |

嵌入时在模拟器 iframe 上下文确认 `crossOriginIsolated` 为真、`SharedArrayBuffer` 可用。浏览器若不支持子页面独立隔离，可直接在新标签页打开同源的 `edgetx-simulator.html`。虚拟卡位于当前来源的 OPFS 目录 `edgetx-web/hs-tx16s` 和 `edgetx-web/hs-gx12`，清除站点数据会一并删除。它不读写真机 SD 卡。

更新上游时应对比 `wasm-runner.ts` 的本地修改，保留通道输出类型、完整模块解析、取消加载和终止 Worker 的处理。同步检查 [运行逻辑](../../src/composables/useEdgeTxRadio.ts) 与 [屏幕和按键映射](../../src/js/edgetx/simulator/radio.ts)。使用仓库指定的 Node.js 版本运行 `npx vitest run test/edgetx/simulator.test.ts`，再执行 `VITE_WEB_BASE_PATH=/v/2026.12.1/ npm run build`。核对两类 Worker 的实际文件名与 Nginx 匹配规则，在浏览器验证开机、菜单、通道、Lua 和关机重启后的模型数据。
