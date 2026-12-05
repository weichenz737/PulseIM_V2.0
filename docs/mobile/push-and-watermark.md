# 原生消息通知

## Android

前台服务中的普通消息检查与来电检查使用独立工作线程，不依赖 WebView 和 JS 定时器。普通消息每次检查完成后间隔 2 秒继续检查；切到桌面及更新原生会话配置时立即检查，不等待下一轮。消息启用本地保存模式时读取 `/api/v1/local-sync/notifications`，兼容旧模式时读取已有会话接口。来电接口响应慢或超时不会阻塞普通消息检查。轮询仍有网络耗时，并非实时推送；检查频率提高也会增加后台网络请求。

只在返回桌面/后台时检查普通消息；未读变化产生系统通知并更新启动器角标，同一快照不重复通知。遵循免打扰及声音、震动、预览设置。临近过期时续期会话，返回 App 时同步续期后的 token；退出登录/切换账号清除原生会话状态。

这条路径适用于 App 返回桌面但进程/前台服务仍运行。系统强制停止、厂商禁止后台运行、设备离线时无法保证即时送达；生产环境对进程被终止后的消息还需厂商推送或 FCM。数字角标是否展示由启动器支持与用户设置决定。

真机回归：`BackgroundMessagePollerTest` 使用设备内本地 HTTP 服务验证 WebView 不执行时仍产生通知及重复快照去重；`BackgroundMessageLatencyTest` 验证来电接口阻塞时普通消息仍按自己的周期送达，以及切后台唤醒无需等待下次定时检查。测试使用独立临时会话及静默通知，不修改真实登录会话，不向真实聊天发送测试消息。

## iOS APNs 上线配置

iOS 本地通知与角标已接入，系统挂起后的消息由 APNs 发送。缺少下列签名和服务端配置时，不能把后台收信视为已上线：

1. Apple Developer 中为 `com.pulse.im` 开启 Push Notifications，重新生成包含 `aps-environment` 的签名描述文件。项目通过 App.entitlements 提供该权限，Debug 使用 development、Release 使用 production；TestFlight/正式包须使用 production。
2. 创建 APNs Auth Key，将 `.p8` 放到 API 容器只读密钥挂载目录，不提交仓库。配置 Team ID、Key ID。
3. API 的 Spring Boot 环境变量示例：

   ```text
   PULSE_APNS_ENABLED=true
   PULSE_APNS_TEAM_ID=<Apple Team ID>
   PULSE_APNS_KEY_ID=<APNs Key ID>
   PULSE_APNS_PRIVATE_KEY_PATH=/run/secrets/pulse-apns.p8
   PULSE_APNS_TOPIC=com.pulse.im
   ```

4. 用签名后的真机 App 登录、允许通知。App 从系统获取 APNs token，绑定到鉴权设备。每个设备独立区分 sandbox/production；账号切换覆盖绑定，已撤销会话不发送通知。
5. 返回桌面后，从另一个测试账号发送消息，确认通知、角标、通知点击打开 App，以及读取消息后角标归零。

当前服务端 APNs 入口每 5 秒检查后台设备未读状态（未配置时完全关闭），HTTP/2 + ES256 发送，使用未读汇总通知、不包含聊天正文，支持角标归零和失效 token 清理。服务端多个 API 实例部署时，应只在一个实例启用此调度，避免重复推送。

通知由服务器/APNs 发送，不依赖 iOS WebView 后台长连接。推送密钥和有效签名前，不能通过模拟器构建或单元测试替代端到端收信验证。
