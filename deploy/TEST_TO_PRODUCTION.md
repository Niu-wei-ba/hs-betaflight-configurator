# 花生 FPV 地面站正式发布

| 版本      | 正式基准分支                   | 正式路径        |
| --------- | ------------------------------ | --------------- |
| 2026.12.1 | `feature/betaflight-2026.12.1` | `/v/2026.12.1/` |
| 2026.6.2  | `feature/betaflight-2026.6.1`  | `/v/2026.6.1/`  |
| 2025.12.2 | `feature/betaflight-2025.12.2` | `/v/2025.12.2/` |

2026.12 系列以 `origin/feature/betaflight-2026.12.1` 为正式开发基准。新需求从该分支创建工作分支，在 `betaflight.hs-fpv.com/v/2026.12.1/` 验证后，将通过验收的改动合入正式基准。Dev 分支为 `feature/betaflight-2026.12.1-dev`。三个版本各自维护分支与发布目录。

正式域名为 `bf.hs-fpv.com`。首次访问默认进入 2026.6.2。`/?version-picker=1` 提供三个版本，首页优先恢复兼容浏览器中保存的版本选择，旧浏览器仍回退到 2025.12.2。

## 2026.12 前端

使用正式基准分支的干净工作树构建，记录完整提交号。Node 版本见 `.nvmrc`。

```bash
npm ci
npm run lint
VITE_WEB_BASE_PATH=/v/2026.12.1/ \
VITE_VERSION_PORTAL_URL='/?version-picker=1' \
VITE_FIRMWARE_API_PREFIX=/api/2026.12.1 \
npm run build
```

将 `src/dist/` 上传到站点根目录下的 `apps/2026.12.1/releases/web-2026.12.1-<sha>-<UTC 时间戳>/`，对照本地产物校验 SHA-256。切换前记录旧 `current`，并将旧产物中缺失的哈希资源复制到新版本的 `assets/`，新产物同名文件优先。通过临时软链接与原子重命名切换该版本的 `current`。

正式站 HTTPS 配置包含 `deploy/nginx/bf-2026.12.1.inc`。服务器上的包含文件位于 `/www/wwwroot/bf.hs-fpv.com/deploy/bf-2026.12.1.inc`。改动 Nginx 前先备份现有配置，运行 `nginx -t` 后再 reload。其他两个版本的发布指针和共享 API 不参与本版本发布。

## 2026.12 固件代理

`/api/2026.12.1/` 转发到 `127.0.0.1:4182/api/`。容器为 `bfc_firmware_api_prod_2026_12_1`，后端首发提交为 `94a756d223134a3ec120b106096a9345f5e7dc2a`。使用只开放固件与指定公共资源路由的运行模式（`FIRMWARE_DEV_ONLY=1`），以站点根下 `firmware-2026.12.1/cache` 单独保存任务和产物，固件元数据只读挂载。教程、预设和 Google 地图沿用正式站同源共享接口。

## 正式入口与回滚

`deploy/version-portal/` 是正式入口的源码。只有入口发生变更时才将该目录发布到 `portal/releases/`，验证固定版本路径及其 API 后再切换 `portal/current`。保留已有根路径 Service Worker 清理逻辑。

首次发布固定路径或更新入口后，按需在 EdgeOne 刷新受影响的 HTML 和 Service Worker URL。用普通公开 URL 复测缓存，避免只看带查询参数的验收地址。

上线后用正式域名验证站点默认入口、保存的版本、旧浏览器回退和三个版本的页面。验证新版 PWA 的作用域、固件目标、指定提交构建和下载，以及预设、地图、高程和 NOAA。核对旧版指针和共享 API。

前端问题可将该版本的 `current` 指回上一个产物。入口问题可恢复原 `portal/current`。如需撤回首次上线，先恢复入口，再恢复正式站 Nginx 配置并 reload，最后停用 2026.12 专用容器。留存发布目录与备份以便排查。
