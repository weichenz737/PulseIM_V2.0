# 后台通知、群聊 @ 与头像修复发布

2026-12-12（Asia/Shanghai），按用户要求重新打包并发布 PulseIM **3.0.5 / 30023**。业务代码提交 `84ba6a402f47a661cf780302f97dead116245374`。

## 发布内容

- 后台或锁屏时不自动把挂载聊天页收到的新消息标为已读；前台恢复后再同步真实已读状态。
- Android 后台角标和通知由原生接收服务维护，WebView 旧的未读数不再误清原生通知；异步通知清理增加版本检查，退出账号仍允许显式清理。
- 原生通知权限或通道关闭时，不把投递失败记录成成功，恢复权限后可重试。
- 群聊长按头像的计时器和 contextmenu 共用单次手势标记，防止一次操作插入两次 @；两次独立长按仍可再次提醒同一人。
- 提醒成员列表、单人语音／视频、群通话、邀请列表和悬浮窗统一使用已有的缓存头像组件。
- 同时包含前轮 30022 的默认头像、单层头像显示、首次消息头像缓存和私聊打开等待修复。

## 构建与验证

- 合并后的移动端 270 项测试通过，无失败或跳过；原生前端构建和 Android Java 编译通过。
- 本轮 H5 与 native 构建通过；Android Release 构建、iOS arm64 Archive 与 Ad Hoc 导出通过。
- Android 包名 `com.pulse.im.debug`，版本 `3.0.5 / 30023`，不可调试，证书 SHA256 沿用 `9e4ef814f09a364983e2297932e5a68e535be8b2eddf8c17e7702531f16b8c82`。
- iOS 包名 `com.pulse.im`，版本 `3.0.5 / 30023`；严格签名验证通过，保留原三台登记设备，推送权限为 production，不可调试。
- 两个平台内置的 197 个前端文件逐个校验通过，Capacitor 配置无实时开发服务器地址，默认 API 为 `https://117.72.220.127`。
- 本轮未安装手机或进行实体手机锁屏、通知和通话实测。后台接收仍基于现有轮询机制；长时间深度休眠送达不属于本轮发布验收，未新增厂商离线推送。

## 线上结果

- 发布资料和源码目录：`/opt/pulseim/releases/20261212-mobile-30023-84ba6a4`。
- H5 镜像：`pulseim-mobile:30023-84ba6a4`；沿用现有 current 目录的 Compose 配置，仅重建 mobile。
- 线上 197 个前端文件和 7 个首页引用资源哈希一致，嵌套路由验证通过。
- API、IM、H5、管理后台、桌面网页五个服务均 healthy。API JAR 仍为 `c5a9fcdc1578097997bdb5388331f1dc8437cd39e3493b139e17f999fcb2536e`；业务后端与数据库结构未变更。
- APP 更新配置由 `3.0.4 / 30022` 更新至 `3.0.5 / 30023`。保持用户现有的启用、非强制更新策略，公开接口的版本、APK 大小和 URL 已核对。
- 服务器 APK／IPA 及服务器 HTTPS 完整下载的 SHA256 与本地一致；另外从本机检查版本接口、iOS 安装页、OTA 清单、HEAD 大小及 HTTP 206 Range 下载。

[Android APK](https://117.72.220.127/pulseim/downloads/PulseIM-3.0.5-30023.apk) · [iOS Safari 安装页](https://117.72.220.127/pulseim/ios-test/v3-30023-073a09873e8b9adf/)（限三台已登记设备）。

| 产物 | 字节 | SHA256 |
| --- | ---: | --- |
| PulseIM-3.0.5-30023.apk | 25932207 | `50171e832ab4dede693013af0925f10db8fc4368c10e1e6919d1319ec9c87db6` |
| PulseIM-3.0.5-30023-AdHoc.ipa | 15953912 | `073a09873e8b9adf8938560e7df3613a288c8a9e7bf14a24b1438b13da882b01` |

## 回滚资料

- 发布目录内 `v3-images.before.yml`、`previous-mobile-image` 保存原 H5 配置和镜像；回滚镜像标签为 `pulseim-mobile-rollback:30023`。
- 如需回滚 H5，先确认没有后续发布，再恢复 `/opt/pulseim/current/deploy/v3-images.yml` 并仅重建 mobile 服务，随后检查健康状态和公开首页。
- `app-version.before.json` 保存旧更新配置；`restore-app-version.sql` 仅在版本仍为 30023 时恢复旧记录。执行前应确认没有新的更新策略变更。
- 新旧安装包保留。服务器回滚不会自动降低已安装客户端的版本；客户端回退应通过更高 versionCode 发布经过确认的代码。

本地构建与校验资料在 `.local/package-30023`、`.local/publish-30023`，安装包在 `.local/releases/PulseIM-3.0.5-30023`。
