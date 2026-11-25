# Design QA — 会话消息类型面板

- Source visual truth: `C:\Users\18738\AppData\Local\Temp\codex-clipboard-80f0aeaa-a77f-4b9c-b1d4-4a1d412dbf22.png`
- Original icon mapping: `frontend/mobile/src/views/ChatView.vue` at repository `HEAD`
- Implementation capture: Codex in-app Browser tab 1, captured 2026-11-02 after opening `.plus-panel` (tool capture; the browser surface does not expose a local screenshot path)
- Source pixels: 417 × 815
- Implementation pixels: 419 × 813; CSS viewport 419 × 813; device pixel ratio 1
- State: personal chat, message-type panel expanded below the composer

## Full-view comparison evidence

The panel stays beneath the input row, keeps the four-column/two-row arrangement, and does not cover the conversation or move into a detached bottom popup. The implementation restores the product's original Material Symbols icon mapping for all seven message types.

## Focused region comparison evidence

- Panel bounds: 387 × 195 CSS px at x=16, y=610.
- Grid columns: four equal 88.75 px tracks.
- Icon controls: 54 × 54 px rounded squares.
- Labels: 12 px, centered below each icon.
- Visible actions: 相册、拍摄、文件、红包、转账、语音通话、视频通话.
- Interaction: clicking the composer collapses the panel immediately; no message is sent during the test.

## Required fidelity surfaces

- Fonts and typography: existing app font stack retained; labels use the original compact 12 px hierarchy.
- Spacing and layout rhythm: four-column grid, 16 px row gap, and 7 px icon-to-label gap fit the existing mobile composer width without clipping.
- Colors and visual tokens: existing `--pulse-*` surface, border, text, and pressed tokens retained for light/dark theme compatibility.
- Image quality and asset fidelity: uses the app's existing Material Symbols font; no emoji, custom SVG, or placeholder asset substitutions.
- Copy and content: all seven original action labels are preserved.

## Findings

No actionable P0/P1/P2 visual differences remain for the requested icon restoration. Existing unrelated Vue transition warnings were present in the page console; no new error was introduced by this change.

## Comparison history

1. Initial state: message types were plain text buttons without icons.
2. Fix: restored each action's original icon field, icon container, label hierarchy, and pressed/disabled styling while preserving the inline panel placement.
3. Post-fix evidence: all seven icons render in a four-column grid; composer focus closes the panel.

## Follow-up polish

None required for this request.

final result: passed

## 收款码与个人二维码实现 QA — 2026-11-09

本段评审范围为本轮三个已确认视觉稿对应的页面和图片，其他既有 QA 记录保持不变。功能发布和手机 APK 安装状态另见 `docs/design/receive-code-review/implementation/verification.md`。

### 视觉证据与归一化

源：`docs/design/receive-code-review/receive-code-page.png`、`saved-qr-image-v3.png`、`saved-personal-qr-image-v2.png`。

实际组件在 vivo WebView USB 调试环境渲染，HTTP 为隔离测试数据，截图标记测试状态。页面对比归一化为 390×844（实际捕获同尺寸，DPR 1）；图片源 1086×1448，实际 Canvas 1080×1440，同为 3:4，比较板均缩放至 540×720。

三张左右对比板均已打开并检查：`implementation/compare-page.png`、`implementation/compare-payment.png`、`implementation/compare-profile.png`（均位于上述设计目录）。最终实际图片同时单独打开，核对 Pulse ID、二维码静区、标题和底部提示；这些细节在全图下也清楚可读。

### 发现、修复及复查

- P2：原有 wd-profile 的上下 padding 被新卡片继承，卡片过高。已清除并调整间距；最终卡片高 436.33 CSS px，与设计的约 435 px 接近。
- P2：早期导出二维码偏小。改为约 500 px 黑色码区，保持整数模块与四模块白色静区。
- P1：放大过程中二维码白底曾遮挡 Pulse ID 下沿。已重新安排 ID、白色静区和提示行的垂直位置；最终两张图片均完整显示 ID，无覆盖，重新扫码通过。

### 五项必检面

- 字体：保留系统中文/Latin 字体栈，主标题、姓名、ID、说明层级清楚。原生字体与生成稿的字重细节略有差异，记为 P3；没有截断，长昵称通过增高处理。
- 间距布局：白色圆角卡、身份、居中大码、并排按钮、独立收款分组和底部说明均保留。小屏允许纵向滚动，按钮无横向溢出。
- 颜色：浅蓝底、蓝色主按钮和品牌、白色卡、深色正文、绿色入账金额保持设计语义；页面沿用现有钱包颜色变量。
- 图片与图标：使用真实 QRCode 生成的清晰码，实际相册保存并识别通过；使用 Vant 官方钱币/好友图标。轮廓和币种符号与生成稿不同，属既有图标库适配，记 P3。实际用户/二维码与设计示例内容不同属预期。
- 文案：包含我的钱包、保存收款码、本次收款、付款人/金额/时间，个人图片为添加好友/查看资料；设计的示例数据标识不进入生产组件，QA 截图单独标注测试数据。空态与错误重试可见。

### 结论

本轮视觉实现无剩余 P0/P1/P2。前端 9 项、后端 9 项针对性测试及构建通过；部署前 API 完整回归 98 项通过。两台手机均已安装最终 1.0.116 APK，真实相册写入、本人二维码识别与钱包跳转通过。用户授权后已部署服务端，两机真实服务器 https://117.72.220.127 的钱包、收款会话和收款增量接口均返回 code 0，页面空态无错误。未发起真实付款，非空到账行为由隔离测试覆盖。

final result: passed


# Wallet App visual correction — 2026-11-05

Source boards: generated_images/01a1a707-7069-7621-8684-d31016788504/
- Home: exec-0c8c6407-afdd-4c2d-9a73-bb82a296933e.png
- Receive and transfer: exec-6a2df425-8239-4494-98fb-a2ac2d75ce48.png
- Withdrawal: exec-70efe54f-671c-47af-973a-699a5b560260.png
- Bills with frozen funds: exec-3e7419cc-914a-43dd-8c00-aa066682c605.png

Evidence: .local/wallet-compare-home.png, wallet-compare-bills.png,
wallet-compare-receive.png, wallet-compare-withdraw.png. Each comparison
places the source on the left and the physical Android capture on the right.
Captured on Xiaomi 13, Android 13; 1080x2400 physical pixels, approximately
393 CSS px wide, DPR 2.75. Native status/navigation bars excluded from the
comparison; source device framing excluded. Both sides normalized to 390 px
wide without changing aspect ratio. Real account identity, amounts, record
count and QR content differ from the source samples.

Fix history:
1. Removed the large date filter from the wallet home. Restored the blue
   balance card, four shortcuts, payment security, income/expense summary,
   and compact recent transaction rows.
2. Added receive identity, actual generated QR, save/share controls. Split
   withdrawal into channel/amount and account/receipt steps. Restored bill
   summary, type tabs, date controls, frozen balance and posted entry labels.
3. First physical captures exposed missing Material font ligatures and a
   vertical bill summary. Replaced wallet icons with bundled Vant icons and
   corrected the summary direction. Recaptured and compared.
4. Increased the type hierarchy after the combined source/device comparison.
   Latest home and bill captures use the installed final APK.

Typography/layout: clear title, balance, section and row hierarchy; no
clipped form controls. Source arrangement and colors restored. Native text
rasterization and library icon silhouettes are P3 differences, so this is
not a pixel-identical copy of the generated board. The source's bank-name
field was omitted intentionally to retain the confirmed name/card-number
requirements. The first withdrawal action is labelled Next to reflect the
actual two-step flow. System back returns from the account step to amount.

Verified: native production frontend build; Android debug assembly; replace
installation preserving account data; app launch; wallet shortcuts; receive
QR generation; withdrawal amount/next flow and account form; bill loading.
No withdrawal or money transfer was submitted during visual verification.
Full payment execution and all error/dark-mode states are outside this
visual QA scope.

No remaining P0/P1/P2 visual blockers in the verified screens. P3 follow-up:
icon silhouettes and exact generated-image type proportions can be tuned
further with user feedback.

final result: passed

## 流光蓝手机测试版 — 2026-11-17

本轮交付为 1.0.130（com.pulse.im.debug），已在小米 13 和 vivo X21 覆盖安装并启动。

参考图位于 generated_images。消息和会话使用 exec-018418ee-927e-40d3-9fb2-92f3172566d2.png，登录和搜索使用 exec-5f4f5a6d-62ae-4491-93d4-4018563a4fc3.png，朋友圈和圈子使用 exec-647440f7-5571-4c8e-a2d5-00260bc8dbf1.png。品牌图使用 exec-4ac97a12-2e4f-4786-86f1-87a7e1729bcf.png。

证据保存在 .local/flow-blue-qa。final-comparison.jpg 将原图内容区与实际 WebView 截图置于同一比较板。final-panel.png 是发送面板，xiaomi-login.png 是小米登录页，secondary.jpg 是通用、编辑资料、聊天设置、账号安全、钱包和我的页面抽查。comparison-login-search.jpg 记录了上一轮登录、搜索的对照。

vivo CSS 视口为 360×760，截图为 1080×2280，密度为 3。小米 CSS 视口为 392×872。比较板按内容宽度等比缩放至 360px，不拉伸纵向比例。原稿没有系统状态栏，真机截图包含应用保留的安全区域。原稿演示数据与手机实际账户内容不同，圈子当前为空列表，不能据此确认有数据时的完整列表布局。

已修正的主要差异
- 旧全局气泡规则覆盖主题，导致自己的消息仍呈现高饱和渐变和白字。移除冲突后，白色接收气泡、浅蓝发送气泡和深色文字均已在最终截图确认。
- 导航标题被旧样式强制设为蓝色。共用导航标题改为深色加粗，朋友圈额外覆盖也已修正。
- 朋友圈封面原高 380px，且底部保留 48px 空隙。改为随屏幕宽度缩放的封面，资料放在封面下部，头像为白边圆角方形。
- 账号安全页将边框色用于辅助文字，字色过浅。恢复可读的 outline 色值。
- 登录页注册链接左对齐、主按钮字号被共用按钮规则覆盖。已修正，并在两台手机复查。
- 单张朋友圈图片曾强制裁切成横图。已保留实际图片比例，避免裁掉二维码和其他竖图内容。

五项检查
- 字体采用随包分发的 Noto Sans SC 可变字体。原始生成图未提供字体文件，这是视觉匹配选择。两台设备均确认字体加载，仍支持现有字号设置。
- 布局采用白色内容区、浅蓝页面背景、圆角表单与列表、统一导航。主要页面无横向溢出。
- 主色使用 #087FFF，正文使用 #11172F，背景使用 #EDF5FF，发送气泡使用浅蓝色。
- 登录品牌图和各密度 Android 启动图标使用提供的流光蓝图片，动态用户头像、封面及消息媒体显示实际数据。
- 保留实际业务文案、登录记住密码、法律链接、消息读取与发送状态。发送类型面板使用既有七项能力，按同一视觉规范延展。

交互验证
- 登录页可通过添加账号入口访问，未清除现有登录状态。
- 搜索输入“友情”可显示真实联系人结果。
- 会话详情可打开消息类型面板，显示相册、拍摄、文件、红包、转账、语音通话、视频通话。
- 切换表情后消息类型面板关闭，表情面板正常显示。
- 原生生产资源编译、Vue 类型检查与 Android assembleDebug 均通过。最终页面遍历未捕获 Runtime.exceptionThrown。
- 安装返回两次 Success，系统包信息均确认 versionName=1.0.130。

验证边界
- 本轮为 UI 与导航检查，实际消息发送、通话及支付业务未重新进行端到端测试。
- 圈子有数据的列表以及所有业务错误状态尚未覆盖。其他页面通过共用字体、图标、色彩和组件规范统一，并抽查上述二级页面。
- 生成图未提供逐屏尺寸和完整图标资源，使用现有统一图标组件进行语义映射。并非像素级复刻认证。

已检查页面的视觉与操作检查通过。完整设计覆盖的验收仍受圈子有数据状态和未遍历业务状态的限制。

final result: blocked

## 2026-11-18：流光蓝评审修改（1.0.132）

以用户本轮提供的三张流光蓝设计稿为准，在 vivo X21（360 CSS px 宽）核对列表、弹层和操作入口。

- 底部导航选中态实测 78 × 56 CSS px。消息列表移除分组文字，置顶行以浅蓝底区分。
- 会话输入区和展开的消息类型面板共用 #EDF5FF 底色；保留七项操作。个人资料标题使用 #11172F，选中收件人后的分享按钮使用 #087FFF。
- 朋友圈的作者栏、正文和操作分行；正文、图片与评论入口左对齐，更多菜单在右上，点赞在右下。照片保留实际比例。个人朋友圈未上传封面时使用从设计稿提取的海岸图。
- 「我的」头像可打开大图预览，铅笔进入资料编辑；「通用」和「关于 Pulse」同组。
- 沿用已打包的 Noto Sans SC 字体及统一图标组件。实机操作核对到封面预览与分享按钮可用，未实际上传新封面或发送名片。

Vue 类型检查、Android 调试包构建和 16 项资料导航／封面测试通过。
