# 3.0 线上发布记录

2026-11-27 15:31（Asia/Shanghai），按用户明确授权将当前 3.0 前后端发布到 `117.72.220.127`。业务代码基线为 `c96d6f9`，Android Release 打包同时补充 R8 自动建议的两个 Tink 编译期注解告警规则。

## 发布内容与验收

- 发布目录：`/opt/pulseim/releases/20261127-v3-c96d6f9`；`/opt/pulseim/current` 已切换到该目录。
- API、IM、手机 H5、管理后台、桌面网页共五个应用容器全部 healthy；PostgreSQL、Redis、MinIO、TURN 数据与配置沿用线上环境，未导入本地测试副本。
- 数据库由 v95 原位升级至 v97，两个消息唯一索引和通话结果重试索引已确认存在；切换前后用户 511、消息 1957，既有数据未被覆盖。API／IM 启动后 ERROR 日志计数均为 0。
- 当前 API JAR SHA256：`bb10e9718d701773e9a4727c7cf3e6300597542d7d78bd630daee986fc71e289`；IM JAR：`ee8427eac6bc28264ef3688b1478e14abeedf4e31e64abe926f552a0f526997b`。本地构建、上传文件和运行容器内文件一致。
- `/pulseim/`、`/pulseim/admin/`、`/pulseim/desktop/` 均返回 200；首页及引用的 16 个 JS／CSS 文件与本地构建哈希一致。根路径／带前缀的 API bootstrap 均成功，`/ws` 与 `/pulseim/ws` 均完成 TLS WebSocket 升级。
- 发布前已完成 174 项前端、151 项后端回归，无失败或跳过；本轮 Android Release 构建和签名验证通过。线上验收仅进行健康、资源、迁移、公开配置和连接检查，未创建真实钱包交易或自动拨打通话。
- 首轮因移动硬盘文件模式随打包保留，网页文件不可被 Nginx 工作账号读取，健康检查自动回滚到原应用。随后将目录 755／文件 644 固化到三个网页镜像，用 Nginx 账号验证后重新发布成功；修复随镜像保留，容器重建不会再次丢失。

## APK 交付

- 下载：<https://117.72.220.127/pulseim/downloads/PulseIM-3.0.0-30012.apk>。
- 版本名称 `3.0.0`，版本号 `30012`，包名 `com.pulse.im.debug`，大小 25,926,710 字节。
- 沿用线上 1.0.150 的包名和签名，签名证书 SHA256：`9e4ef814f09a364983e2297932e5a68e535be8b2eddf8c17e7702531f16b8c82`。该包为 Release 构建，默认服务器为 `https://117.72.220.127`，内置离线页面，无 Vite 实时调试地址。
- APK SHA256：`44c71f60de4bd58b031214a01de1d6920a37e0d9c64ba50470a7897af7807b2e`，本地与服务器一致，公开下载 HEAD／Range 验证通过。
- 发布过程没有修改 `sys_app_version`，仍为原 150／启用／强制更新配置；用户自行在后台上传新版并设置策略。

## 备份与回滚

- 原发布目录：`/opt/pulseim/releases/20261125-2348911`。
- 新发布目录内 `backups/pre-v3.dump` 为切换前全库备份，3,305,718 字节、权限 600，已通过 `pg_restore --list` 校验；备份摘要在同目录 `SHA256SUMS`。
- `previous-release`、`previous-images` 保存旧目录和精确镜像 ID；另保留 `pulseim-v3-rollback-{api,im,mobile,admin,desktop-web}:20261127` 镜像标签。生产环境变量仅在服务器内复制，未进入仓库或输出日志。
- 应用回退使用旧发布目录的 Compose 配置，仅重建上述五个应用容器，并将 `current` 链接改回旧目录后检查、重载 Nginx。原应用镜像标签未覆盖，首轮自动回滚已实际验证旧服务可在新增的 v97 字段／表下恢复健康。
- 应用回退不自动恢复全库备份，以免覆盖发布后产生的合法消息与交易。

## iOS 3.0.0 重新打包

同日按用户要求重新构建真机 Release 归档并导出 Ad Hoc IPA，版本 `3.0.0`、构建 `30012`、包名 `com.pulse.im`，默认连接 `https://117.72.220.127`。沿用现有 Apple Distribution 身份和两台设备的 `Pulse-AdHoc-Test_new` 描述文件，未更改已登记设备范围。

- IPA：15,948,696 字节；SHA256 `a4a05070849f58f46674e127c55fb30fd8950860eeda865d9f88091f25cc9ae8`。
- Xcode archive／export 成功；导出 IPA 重新解包后通过 `codesign --verify --deep --strict`。核对 arm64 真机架构、独立框架标识、主包版本、两台设备的描述文件、生产 APNs 权限与不可调试签名。内置页面无实时开发服务器配置，线上服务地址正确。
- 打包时仅临时修改 App target 的 Release 版本和签名设置，结束后已恢复项目文件；没有对依赖框架全局覆盖 Bundle ID。
- [Safari 安装页](https://117.72.220.127/pulseim/ios-test/v3-30012-8ac27770eb69bb43/)；[IPA 文件](https://117.72.220.127/pulseim/ios-test/v3-30012-8ac27770eb69bb43/PulseIM-3.0.0-30012-AdHoc.ipa)。仅适用于描述文件已登记的两台测试设备。
- 本轮未连接实体 iPhone，尚未进行真机安装和功能复测；没有变更线上应用服务或 Android 强制更新策略。
- 服务器 IPA 与本地产物 SHA256 一致；HTTPS 安装页、OTA 清单、IPA HEAD 大小和 Range 下载四项校验通过。
