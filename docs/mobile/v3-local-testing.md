# 3.0 本地测试环境

开发分支为 `codex/3.0`。已核对线上 `117.72.220.127` 的当前发布目录和四个应用容器均来自 `20261125-2348911`，与本分支的 `2348911` 代码基线一致；3.0 在此基础上继续开发，未发布到线上。

## 地址

| 用途 | 地址 |
| --- | --- |
| 手机 **Pulse 3.0 QA** 的服务器设置 | `http://127.0.0.1:5173`，需 USB 连接并开启端口转发 |
| 当前电脑上的移动 H5 | `http://127.0.0.1:15173/` |
| 当前电脑上的管理后台 | `http://127.0.0.1:15174/admin/` |
| API 健康检查 | `http://127.0.0.1:18083/actuator/health` |

手机和管理后台使用同一套本地数据。不要把上述地址与线上 `/pulseim/admin/` 混用。

## 数据副本与持久化

2026-11-26，经用户授权，从线上导出数据库、MinIO 文件和传统上传目录，恢复到独立本地环境。线上原始数据库版本为 v95，本地已迁移至 v97。该副本不向线上回写，也不持续同步线上变化。

- PostgreSQL：`pulse-v3-postgres`，宿主端口 `15443`，数据卷 `pulse-v3-postgres-data`，数据库 `pulse_v3_native`。
- 本地 JWT 使用独立签名密钥并持久保存在 `.local/v3-runtime/jwt-secret`，不复制线上签名密钥；切换到恢复库后，旧的本地登录令牌失效。
- Redis：`pulse-v3-redis`，宿主端口 `16393`，数据卷 `pulse-v3-redis-data`；不复制线上在线会话缓存。
- MinIO：`pulse-v3-minio-snapshot`，宿主端口 `19997`，独立数据卷。
- 传统上传目录：`.local/v3-runtime/uploads`。
- 数据容器使用持久化卷与 `unless-stopped` 重启策略，不使用 `--rm` 或临时内存文件系统。
- 本地副本清除了线上 APNs 设备令牌，避免本地测试向线上设备发送推送。短信仍使用本地开发验证码，不发送真实短信。
- 备份位于忽略提交的 `.local/v3-backups`。不要提交备份、数据库目录或任何服务端凭据。

恢复后需重新登录。线上备份内的账号、资料和管理后台账号可用于本地测试；此前只在临时本地环境注册的账号不在这份线上备份内，需重新注册。

## 启动和连接恢复

先打开 Docker Desktop，确认已有测试数据容器，然后在仓库根目录运行：

```sh
python3 scripts/dev/start-v3-services.py
```

脚本不会新建或覆盖数据库；缺少数据容器时会退出并提示先恢复备份。API、IM、两个前端和 ADB 以独立进程运行，避免随终端／调试执行会话结束而停止。后端代码改变后应先重新构建 JAR，再停止本地对应服务并重新启动；前端开发服务读取当前工作树。

独立 ADB 放在 `.local/tools/platform-tools-37.0.3`，不覆盖系统 SDK。Google 的 [Platform Tools 发布说明](https://developer.android.com/tools/releases/platform-tools) 列出了 37.0.3 对 Apple Silicon/macOS 27 回溯崩溃的修复；旧 37.0.1 在本机已出现 `libunwind` 崩溃。脚本会给已连接且已授权的设备恢复 `tcp:5173 → tcp:15173` 转发。

## 验收范围

App 测试包与原 `com.pulse.im.debug` 独立安装，包名 `com.pulse.im.v3qa`，显示名 **Pulse 3.0 QA**。构建、自动化、静音浏览器信令验证与人工真机听音验收分别记录在 `app-h5-remediation-plan.md`；未验证的项目不视为发布验收通过。
