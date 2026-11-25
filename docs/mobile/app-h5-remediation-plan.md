# 移动 App 与 H5 来电恢复及代码修改方案

适用端为 Android App、iOS App 和移动 H5。代码基线为 `PulseIM_V2.0` 的 `9735fff` 及当前工作树。优先交付一个用户能直接验证的结果：主叫仍在等待时，被叫重新打开 App 或 H5，即可看到同一次来电，并能真正接通；已经结束的来电只显示通话记录。下列接口、状态和验收指标均为拟议改动。

## 一、为什么重新进入时看不到来电

以单聊为例。A 拨给 B，B 的 App 进程已退出。按当前代码，在网络正常时大致会经历以下过程。

| 时机 | 当前行为 | B 看到的结果 |
| --- | --- | --- |
| 发起时 | A 发送 `CALL_INVITE` 并在本机播放回铃。IM 尝试向 B 的在线连接投递，必要时走 Redis Pub/Sub。服务端没有为 B 保存可在登录后查询的待接邀请。 | B 没有连接时会错过邀请。A 听到回铃只能说明 A 仍在等待。 |
| 约 0～12 秒 | A 每 2 秒最多补发 6 次，收到 `CALL_RINGING` 就提前停止补发。 | B 很快上线时可能接到其中一次，因而问题并非每次重进都出现。 |
| 例如第 20 秒 | A 的单聊等待上限为 45 秒。B 此时完成登录和 WebSocket 鉴权，客户端会发送自己积压的信令，但没有获取别人之前发来的有效邀请。 | A 仍在响铃，B 的会话页、消息列表均可能没有提示。 |
| 取消或超时后 | 单聊由主叫写入 `msgType=9`、`clientMsgId=callrec_<callId>` 的通话结果。 | B 此时收到的是通话结果。它能说明上一通发生了什么，不能用来接听。 |

这条代码路径可以解释反馈。可用两台测试设备按下文时序确认。群聊需要单独处理：群呼会每 2 秒重邀仍标为 `invited` 的成员，45 秒计时器只停止主叫回铃；房间可以继续通话，每位成员的邀请应有各自的到期时间。[单聊重试与超时](../../frontend/mobile/src/stores/voiceCall.ts#L321) · [IM 投递](../../backend/pulse-im-server/src/main/java/com/pulse/im/handler/CallSignalInboundHandler.java#L180) · [登录后处理](../../frontend/mobile/src/im/ws.ts#L336) · [单聊结果写入](../../frontend/mobile/src/stores/voiceCall.ts#L461) · [群呼邀请](../../frontend/mobile/src/stores/groupCall.ts#L335)

## 二、先修复响铃期间重新进入

### 服务端保存邀请，并裁决接听与取消

1. 在 IM 处理首个有效 `CALL_INVITE` 时，先登记通话和被叫，再实时投递。建议用 PostgreSQL 保存 `callId`、会话、主被叫、音频或视频、服务端创建及到期时间、状态和递增版本，以便 API 和多个 IM 节点读取同一结果。单聊用同一个 `callId` 去重；群呼用 `callId + 被邀请人` 去重。重复邀请沿用原截止时间。客户端首帧有时缺少 `conversationId`，应先解析或创建双方的私聊会话，之后再开放恢复。身份取自已认证连接，群邀请同时核对成员关系。
2. 在现有 `/api/v1/calls` 下增加拟议的 `GET /pending`。根据登录身份返回仍可接听的邀请、`serverNow`、`expiresAt` 和 `version`。单聊附主叫资料、会话和媒体类型；群聊附群信息、当前邀请人或主持人及进入房间所需的成员信息。服务端用自己的时钟过滤过期项，客户端用剩余时间倒计时。[现有通话 API](../../backend/pulse-api/src/main/java/com/pulse/api/controller/CallController.java)
3. 单聊沿用现有 `CALL_RINGING / ACCEPT / REJECT / HANGUP` 信令。收到响铃回执仍允许该用户重新进入；接听、拒接、主叫取消和超时均按当前状态及到期时间原子更新。首次有效接听绑定获胜设备，重复接听返回同一结果；其他设备收到状态变化后停铃。只向获胜设备路由后续协商。群呼分别维护房间和成员状态，成员拒绝或超时只关闭自己的邀请，主持人转移后使用新主持人；整场结束才关闭全部邀请。
4. 多节点采用“先提交，再通知”。跨节点广播覆盖参与者的相关设备，接收端按 `callId + version` 合并。同一邀请晚于挂断到达、恢复查询晚于实时取消返回，均以较新状态为准。到期扫描应能在实例重启后继续。通话记录写入以既有 `callrec_<callId>` 和数据库唯一约束去重；保留旧客户端写结果的兼容期，由服务端补写主叫异常退出等遗漏的终态，结果可重试。通话记录继续走正常消息同步。[跨节点投递](../../backend/pulse-im-server/src/main/java/com/pulse/im/service/ImPushService.java#L78) · [通话记录处理](../../backend/pulse-api/src/main/java/com/pulse/api/service/CallLogService.java#L98)

单聊建议区分“待接听”“已接听、协商中”“媒体已连通”和“已结束”。只有待接听状态能恢复为来电。接听成功后切换到独立的协商超时，避免第 40 秒接听仍被第 45 秒的响铃超时挂断；协商失败的通话不能记为已接通。主叫进程异常退出时，待接邀请最迟在原截止时间关闭。媒体已连通后再断线，则沿用独立的媒体重连宽限期。

### App 和 H5 共用一条来电恢复路径

1. 在根组件注册单聊和群聊监听器后，于首次 WS 鉴权成功、断线重连成功、App 回前台或 H5 页面重新可见时查询待接来电。合并同时触发的查询，绑定发起查询时的服务器、用户和登录会话。即使用户停留在首页，也能通过全局通话层接听。[根组件](../../frontend/mobile/src/App.vue#L410) · [WS 鉴权事件](../../frontend/mobile/src/im/ws.ts#L336)
2. 实时邀请和查询结果调用同一个单聊或群聊来电处理函数。单聊恢复时重建被叫 `VoiceCallSession`、设置主叫和媒体类型、显示界面、发送响铃回执；同一设备收到重复邀请只确认一次界面。已有同一通来电时不重启铃声或延长倒计时。点击接听复用现有麦克风／摄像头授权与媒体准备流程，服务端确认后走 `ACCEPT → OFFER → ANSWER / ICE`。保留 iOS 在用户手势内启动媒体的时序；接听落败、邀请过期或权限被拒时释放设备并提示。群聊复用 `CALL_GROUP_JOIN` 及逐对媒体协商。[单聊来电处理](../../frontend/mobile/src/stores/voiceCall.ts#L890) · [单聊接听](../../frontend/mobile/src/stores/voiceCall.ts#L750) · [WebRTC 协商](../../frontend/mobile/src/im/voiceCallSession.ts#L569) · [群聊接听](../../frontend/mobile/src/stores/groupCall.ts#L438)
3. 整理 WS 断线队列。当前客户端会在鉴权成功后冲刷积压的非 ICE 通话信令。给待发送动作绑定账号、通话和截止时间；只有仍在等待的主叫才能重发首次邀请。已取消、过期或属于旧媒体连接的邀请、接听、SDP 全部丢弃，防止旧信令创建新来电。切换账号同时清除旧通话定时器、通知动作、媒体轨道和异步回调。H5 多标签沿用 WS 主标签机制，同账号只有一个标签负责响铃和接听。[待发信令](../../frontend/mobile/src/im/ws.ts#L223)
4. 原生通知上的“接听／拒绝”可能早于页面初始化。目前内存中的 `callId` 与通知不符就直接返回。建议暂存一次性通知动作，登录恢复后检查该账号、该通话的最新状态，再执行一次；已结束则关闭通知并展示结果。普通启动只展示有效来电，接听由用户决定。H5 在浏览器限制自动播放时仍应立即显示可点击的来电界面。[通知动作入口](../../frontend/mobile/src/App.vue#L435) · [来电通知](../../frontend/mobile/src/native/callNotification.ts) · [浏览器媒体自动播放](https://developer.mozilla.org/en-US/docs/Web/Media/Guides/Autoplay)

### 进程关闭期间的系统提醒作为后续能力

本次反馈的首要验收点是**手动重新进入时能接听**，这条链路可以先独立交付。如果还要求用户不打开 App 就在锁屏上看到来电，应在服务端登记邀请后另发原生来电推送。Android 当前后台轮询读取未读消息，iOS 现有 APNs 发送未读汇总。两者都缺少用于接听的活动邀请信息。[项目通知现状](push-and-watermark.md) · [现有 APNs 发送逻辑](../../backend/pulse-api/src/main/java/com/pulse/api/service/ApnsPushService.java#L122)

- Android 按目标设备选择厂商推送或 FCM，通知携带通话标识和截止时间，点击后复核状态。分别验证锁屏、系统回收、用户强行停止以及通知权限被拒的表现。[Android 消息投递优先级](https://firebase.google.com/docs/cloud-messaging/android-message-priority)
- iOS 若要呈现系统来电，单独接入 PushKit VoIP token 和 CallKit 来电上报，并用已签名真机验证冷启动接听、取消和设备切换。[Apple VoIP 来电处理](https://developer.apple.com/documentation/pushkit/responding-to-voip-notifications-from-pushkit)
- H5 本期验收页面打开、刷新和恢复可见时的来电。关闭全部页面后的浏览器推送可另行立项；首次交付不依赖这项能力。

## 三、通话验收清单

准备 A、B 两个测试账号；多设备用 B 的两台设备，群呼再加入 C。单聊分别跑语音和视频，覆盖 Android、iOS、H5，并至少做一次 App 与 H5 互拨。以下均为修改后的验收用例。

| 场景 | 操作 | 通过标准 |
| --- | --- | --- |
| 原反馈 | B 进程退出或关闭页面，A 拨号，第 20 秒 B 手动进入并接听。 | B 在鉴权并取得有效邀请后显示 A；A 停止回铃。语音双方都能听到，视频双方都能看到对方。挂断后同一会话只有一条结果。 |
| 两端截止时间 | B 在第 40 秒进入但不接，第 46 秒再进入。另起一通在第 43 秒点击接听。 | 第一通只等待剩余约 5 秒，第二次打开只看到未接结果。第二通若在截止前由服务端确认接听，则继续媒体协商。 |
| 取消与乱序 | B 正在加载待接列表时 A 取消；再让旧邀请或旧查询响应晚到。 | 不重新弹窗，铃声和通知清除。旧通知上的接听显示通话已结束。 |
| 多端竞争 | B 的 App、H5 同时收到同一邀请并点击接听；另测同设备上两个浏览器标签。 | 只有一个设备进入媒体协商，另一端提示已处理；同浏览器不重复响铃。 |
| 冷启动与账号切换 | 从通知点击接听启动 App；另测 B 的恢复请求在途时切换到 C。 | 有效动作只执行一次。C 看不到 B 的来电，旧账号不继续占用麦克风或摄像头。 |
| 群呼 | B 暂离，A 与 C 在房间。B 分别在邀请有效期内、到期后、主持移交后和整场结束后重进。 | 有效邀请可入房并互通媒体；单个邀请到期不打断其他人；已结束的群呼不重新响铃。 |
| 故障恢复 | 主被叫连接不同 IM 节点；分别测试 B 短断线、主叫进程退出、终态提交后通知中断和系统媒体权限拒绝。 | 正常短断线可恢复；失效通话按截止时间收敛。终态可重试，历史仅一条，媒体设备释放。 |

联调时按 `callId` 核对服务端创建／到期、被叫鉴权、实时或补查展示、接听裁决、媒体连通和终态写入这几个时间点。可直接区分邀请未恢复、界面未展示和已接听但媒体协商失败。日志仅需标识、状态和耗时。

## 四、合并上次审查的移动端与 H5 修改项

下表保留 App、H5 的功能及其依赖的 API、IM、数据库和构建配置。提现管理页面展示及后台角色授权由管理端另行安排。

| 顺序 | 改动及代码入口 | 验收 |
| --- | --- | --- |
| P1　账号与离线消息 | 发件箱按服务器和用户分区，入队时固定发送身份，重试前再次校验。旧条目只有在归属可确定时才发。清群历史、隐藏会话、删除和批量已读在 HTTP 前固定本地库。通话恢复共用同一账号识别方式。[发件箱](../../frontend/mobile/src/im/messageOutbox.ts#L103) · [实际发送](../../frontend/mobile/src/api/message.ts#L345) · [清理历史](../../frontend/mobile/src/api/conversation.ts#L1194) | A 离线发消息后切换到同群的 B，B 不代发，切回 A 后仅发送一次。A 的清空请求在切号后返回，B 的记录完整。SQLite、IndexedDB 各测一次。 |
| P1　扫码付款和提现 | 一次用户确认生成一个稳定请求号，客户端超时重试复用它。服务器以用户、业务种类和请求号唯一约束，在同一事务扣款并记录结果。同号且参数一致返回原结果，金额或收款人变化则拒绝复用。参考充值已实现的逻辑。[钱包入口](../../frontend/mobile/src/api/wallet.ts) · [扣款逻辑](../../backend/pulse-api/src/main/java/com/pulse/api/service/WalletOperationsService.java#L31) · [充值实现](../../backend/pulse-api/src/main/java/com/pulse/api/service/WalletRechargeService.java#L96) | 首次已提交但响应丢失，重试后转账双方各一条流水、只扣一次；提现只有一笔申请和一次冻结。两次独立确认相同金额仍可分别交易。 |
| P1　资料与余额、注销与充值 | 保存头像或昵称只写实际修改的资料字段，避免整行回写旧余额。充值申请与注销共用用户行锁，存在待审充值或提现时阻止注销，提示先处理资金事项。[资料更新](../../backend/pulse-api/src/main/java/com/pulse/api/service/SocialService.java#L2806) · [注销检查](../../backend/pulse-api/src/main/java/com/pulse/api/service/AdminUserService.java#L895) | 保存资料与入账交错时余额与流水一致；提交充值与注销竞争时，不出现已线下付款却失去入账账号的待审单。 |
| P1　IM 离线历史 | 重试当前消费者和其他失效消费者的 Redis Stream 待处理记录。用数据库唯一约束去重；迁移前检查存量重复。预览和未读只基于实际插入的消息更新，并按消息顺序保护最新预览。[落库与重放](../../backend/pulse-im-server/src/main/java/com/pulse/im/service/ImMessageBatchConsumer.java#L117) · [回收逻辑](../../backend/pulse-im-server/src/main/java/com/pulse/im/service/ImMessageBatchConsumer.java#L203) | 单实例数据库短暂不可用后无需重启即可补齐历史；数据库提交后、Redis 确认前中断，恢复后消息、未读和预览均正确。 |
| P2　附件删除后又出现 | 留住上传中的本地预览；持久化成功后消费上传完成缓存。删除、清空和到期需要让相应缓存失效，包括落库确认晚于删除的情况。[上传缓存](../../frontend/mobile/src/stores/attachmentUploads.ts#L23) · [页面合并](../../frontend/mobile/src/views/ChatView.vue#L348) | 上传中来回切页不丢进度；刚发出的附件删除后，刷新或重进均不再出现。 |
| P2　同步与 H5 未读性能 | 服务端按会话批量取可见消息，保留入群时间、个人隐藏和到期条件。H5 避免为算角标读取全会话正文，改为在消息写事务内维护摘要，处理多标签与过期消息。手工“标为未读”单独持久化，打开会话时清除。[增量同步](../../backend/pulse-api/src/main/java/com/pulse/api/service/LocalMessageSyncService.java#L69) · [IndexedDB 计数](../../frontend/mobile/src/localMessages/database.ts#L156) · [未读操作](../../frontend/mobile/src/api/conversation.ts#L1176) | 固定同一会话 100 条消息，记录改动前后 SQL 次数，成员与隐藏列表查询不随消息条数增长。刷新角标不加载全部正文；手工标记跨刷新保留，过期消息不多计。 |
| P2　构建和维护 | 开发 Compose 将 `frontend/shared` 纳入移动端镜像构建上下文，并与 Dockerfile 的复制路径配套调整。把移动测试、Web 构建及该镜像构建接入仓库实际跟踪的 CI。优先从聊天页抽出附件生命周期；按构建大小与中文显示效果评估约 17.8 MB 字体的系统字体替代或子集化。[Compose](../../deploy/docker-compose.yml#L139) · [Dockerfile](../../frontend/mobile/Dockerfile) · [CI 忽略规则](../../.gitignore#L49) · [字体](../../frontend/mobile/src/styles/flow-blue.css#L1) | 全新检出可构建 H5 镜像，CI 自动运行移动测试。拆分后附件用例持续通过。字体改动同时比较首次加载字节数、常用汉字和生僻昵称的显示。 |

## 五、建议交付顺序

1. 先提交服务端邀请状态、查询、超时和终态幂等测试，覆盖同一通话的重复邀请、多端抢接、取消与补查竞争。服务端先上线，旧版继续使用现有信令。新版在鉴权时声明恢复能力，服务端据此发送新增事件。混合版本回归需覆盖旧版主叫、新版被叫及其反向组合。
2. 再提交 App／H5 共用的来电恢复、账号隔离和真实媒体接听。先用两台设备跑第 20 秒冷启动场景，再跑验收表。用开关单独启停恢复查询，便于小范围验证。
3. 钱包和 IM 按各自事务边界独立提交并补并发、重放测试。随后处理附件、H5 性能和构建优化。原生离线来电推送按目标设备单独验收。

回归入口为 `frontend/mobile` 下的 `node --test tests/*.test.mjs` 和 `npm run build`，以及 `backend` 下的 `mvn verify`。钱包数据库测试需指向隔离 PostgreSQL 并设置 `PULSE_WALLET_TEST_URL`、`PULSE_WALLET_TEST_USER`、`PULSE_WALLET_TEST_PASSWORD`。上次审查基线为移动端 117 项、后端 120 项通过；本方案中的来电时序和真机通话属于新增验收。
