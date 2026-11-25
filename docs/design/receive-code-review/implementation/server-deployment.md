# 正式服务器 API 更新记录

日期：2026-11-09（Asia/Shanghai）。用户明确授权“更新至服务器”。

- 服务器：`https://117.72.220.127`。
- 当前发布：`/opt/pulseim/releases/20261109-qr116`，`/opt/pulseim/current` 已指向该目录。
- API JAR SHA256：`e5c560199db4f5a67ddb0c19845d9188ff3e06cdad0bf1fcb9123725a00d783b`。本地、上传文件、运行容器内 `/app/app.jar` 三者一致。
- API 完整回归 98 项通过，无失败、错误或跳过。
- 更新前执行 PostgreSQL 全库自定义格式备份，保存于新发布目录 `pre-qr116.dump`，权限 600，已通过 pg_restore --list 可读性检查。
- 旧 API 镜像保留为 `pulseim-qr116-api:rollback`，旧发布为 `/opt/pulseim/releases/20261106-wallet-refresh-r2`。
- 只重建和更新 pulse-api。当前 API healthy，health 返回 UP，启动以来 ERROR 级日志行数为 0。
- 已核对 `wallet_transaction.source` 和 `idx_wallet_qr_receipts` 存在；没有删除或覆盖既有账单。

## 两台实际手机验证

小米 8585a5ed 与 vivo a596ca8b 均为 App 1.0.116，配置保持服务器 IP。使用各自现有登录身份读取正式服务器：钱包、receive-session、receive-payments 均 code 0，进入游标有效、增量列表结构正确、无下一页。

实际收款页面显示“等待扫码付款”，此前的“服务器内部错误”已消失；我的钱包按钮跳转正常。未发起真实付款。保存图片和本人二维码内容在此前最终 APK 回归中已通过。

## 回退资料

发布目录的 `previous-release`、`previous-api-image` 记录原目录与精确镜像 ID。回退时将旧镜像重新标记为 Compose 使用的 API 镜像，从旧发布目录仅重建 pulse-api 容器并恢复 current 链接。新增 nullable 字段与索引可保留，兼容旧版 API。

数据库备份用于灾难恢复；应用回退不自动恢复全库，以免覆盖发布后产生的合法交易。升级脚本在启动/健康/迁移核对失败时自动恢复旧 API 镜像，本次未触发回退。
