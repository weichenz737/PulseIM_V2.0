import { Dispatch, FormEvent, ReactNode, SetStateAction, useEffect, useMemo, useRef, useState } from "react"

type IconName = "chat" | "contacts" | "bookmark" | "moments" | "settings" | "search" | "edit" | "phone" | "video" | "more" | "smile" | "image" | "file" | "mic" | "send" | "close" | "chevron" | "check" | "monitor" | "shield" | "bell" | "play" | "heart" | "comment"

const iconPaths: Record<IconName, ReactNode> = {
  chat: (
    <>
      <path d="M21 15a4 4 0 0 1-4 4H8l-5 3V7a4 4 0 0 1 4-4h10a4 4 0 0 1 4 4Z" />
      <path d="M8 9h8M8 13h5" />
    </>
  ),
  contacts: (
    <>
      <rect x="5" y="3" width="16" height="18" rx="2" />
      <path d="M5 7H3M5 12H3M5 17H3" />
      <circle cx="13" cy="9" r="2.5" />
      <path d="M9 17c.5-2 1.8-3 4-3s3.5 1 4 3" />
    </>
  ),
  bookmark: <path d="M6 3h12a1 1 0 0 1 1 1v17l-7-4-7 4V4a1 1 0 0 1 1-1Z" />,
  moments: (
    <>
      <circle cx="12" cy="12" r="9" />
      <circle cx="12" cy="12" r="3" />
      <path d="M12 3v6M12 15v6M3 12h6M15 12h6" />
    </>
  ),
  settings: (
    <>
      <circle cx="12" cy="12" r="3" />
      <path d="M19.4 15a1.7 1.7 0 0 0 .34 1.88l.06.06-2.83 2.83-.06-.06a1.7 1.7 0 0 0-1.88-.34 1.7 1.7 0 0 0-1.03 1.56V21h-4v-.08a1.7 1.7 0 0 0-1.03-1.56 1.7 1.7 0 0 0-1.88.34l-.06.06-2.83-2.83.06-.06A1.7 1.7 0 0 0 4.6 15 1.7 1.7 0 0 0 3.08 14H3v-4h.08A1.7 1.7 0 0 0 4.6 9a1.7 1.7 0 0 0-.34-1.88l-.06-.06 2.83-2.83.06.06A1.7 1.7 0 0 0 8.97 4.6 1.7 1.7 0 0 0 10 3.08V3h4v.08a1.7 1.7 0 0 0 1.03 1.56 1.7 1.7 0 0 0 1.88-.34l.06-.06 2.83 2.83-.06.06A1.7 1.7 0 0 0 19.4 9 1.7 1.7 0 0 0 20.92 10H21v4h-.08A1.7 1.7 0 0 0 19.4 15Z" />
    </>
  ),
  search: (
    <>
      <circle cx="11" cy="11" r="7" />
      <path d="m20 20-4-4" />
    </>
  ),
  edit: (
    <>
      <path d="M12 20h9" />
      <path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L8 18l-4 1 1-4Z" />
    </>
  ),
  phone: (
    <path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1 1 .4 2 .7 2.9a2 2 0 0 1-.5 2.1L8.1 9.9a16 16 0 0 0 6 6l1.2-1.2a2 2 0 0 1 2.1-.5c.9.3 1.9.6 2.9.7a2 2 0 0 1 1.7 2Z" />
  ),
  video: (
    <>
      <path d="M15 10 20 7v10l-5-3" />
      <rect x="3" y="5" width="12" height="14" rx="2" />
    </>
  ),
  more: (
    <>
      <circle cx="5" cy="12" r="1" />
      <circle cx="12" cy="12" r="1" />
      <circle cx="19" cy="12" r="1" />
    </>
  ),
  smile: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M8 14s1.5 2 4 2 4-2 4-2M9 9h.01M15 9h.01" />
    </>
  ),
  image: (
    <>
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <circle cx="9" cy="10" r="2" />
      <path d="m21 15-5-5L5 20" />
    </>
  ),
  file: (
    <>
      <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Z" />
      <path d="M14 2v6h6" />
    </>
  ),
  mic: (
    <>
      <rect x="9" y="2" width="6" height="12" rx="3" />
      <path d="M5 10a7 7 0 0 0 14 0M12 17v5" />
    </>
  ),
  send: (
    <>
      <path d="m22 2-7 20-4-9-9-4Z" />
      <path d="M22 2 11 13" />
    </>
  ),
  close: <path d="m18 6-12 12M6 6l12 12" />,
  chevron: <path d="m9 18 6-6-6-6" />,
  check: <path d="m5 12 4 4L19 6" />,
  monitor: (
    <>
      <rect x="2" y="3" width="20" height="14" rx="2" />
      <path d="M8 21h8M12 17v4" />
    </>
  ),
  shield: (
    <>
      <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10Z" />
      <path d="m9 12 2 2 4-4" />
    </>
  ),
  bell: (
    <>
      <path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9" />
      <path d="M10 21h4" />
    </>
  ),
  play: <path d="m9 7 8 5-8 5Z" />,
  heart: (
    <path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1.1-1.1a5.5 5.5 0 0 0-7.8 7.8l1.1 1.1L12 21l7.8-7.5 1.1-1.1a5.5 5.5 0 0 0-.1-7.8Z" />
  ),
  comment: (
    <path d="M21 15a4 4 0 0 1-4 4H8l-5 3V7a4 4 0 0 1 4-4h10a4 4 0 0 1 4 4Z" />
  ),
}

function Icon({ name, size = 20 }: { name: IconName; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {iconPaths[name]}
    </svg>
  )
}

const conversations = [
  {
    id: 1,
    name: "林然",
    avatar: "林",
    color: "sky",
    message: "好的，下午三点会议室见。",
    time: "10:42",
    unread: 2,
    online: true,
  },
  {
    id: 2,
    name: "产品设计组",
    avatar: "P",
    color: "violet",
    message: "周以安：新版原型已更新",
    time: "09:35",
    unread: 5,
  },
  {
    id: 3,
    name: "陈屿",
    avatar: "陈",
    color: "amber",
    message: "[图片]",
    time: "昨天",
    online: true,
  },
  {
    id: 4,
    name: "周末徒步计划",
    avatar: "W",
    color: "green",
    message: "小夏：天气不错，按原计划出发",
    time: "昨天",
  },
  {
    id: 5,
    name: "文件传输助手",
    avatar: "↗",
    color: "blue",
    message: "Q3-产品规划.pdf",
    time: "周一",
  },
  {
    id: 6,
    name: "苏晴",
    avatar: "苏",
    color: "rose",
    message: "下周再约咖啡吧",
    time: "周一",
  },
  {
    id: 7,
    name: "技术研发组",
    avatar: "T",
    color: "slate",
    message: "服务已恢复，大家辛苦了",
    time: "周日",
  },
]

type DemoProfile = { nickname: string; pulseId: string; signature: string; location: string; phone: string; avatarUrl?: string }

function Avatar({
  label,
  color = "sky",
  size = "md",
  online = false,
}: {
  label: string
  color?: string
  size?: "sm" | "md" | "lg" | "xl"
  online?: boolean
}) {
  return (
    <span className={`avatar avatar-${color} avatar-${size}`}>
      {label}
      {online && <i />}
    </span>
  )
}

function QrCode({ label = "登录二维码" }: { label?: string }) {
  const cells = useMemo(
    () =>
      Array.from({ length: 121 }, (_, i) => {
        const x = i % 11
        const y = Math.floor(i / 11)
        const finder = (x < 3 && y < 3) || (x > 7 && y < 3) || (x < 3 && y > 7)
        return finder || (x * 3 + y * 5 + x * y) % 7 < 3
      }),
    [],
  )
  return (
    <div className="qr-code" aria-label={label}>
      {cells.map((filled, i) => (
        <span key={i} className={filled ? "filled" : ""} />
      ))}
      <div className="qr-logo">P</div>
    </div>
  )
}

function Login({ onLogin }: { onLogin: () => void }) {
  const [method, setMethod] = useState<"qr" | "password">("qr")
  const [qrStatus, setQrStatus] = useState<"waiting" | "scanned" | "expired">("waiting")
  const [phone, setPhone] = useState("")
  const [password, setPassword] = useState("")
  const [error, setError] = useState("")
  return (
    <main className="login-page">
      <div className="login-decor decor-one" />
      <div className="login-decor decor-two" />
      <section className="login-card">
        <div className="brand brand-large">
          <span className="brand-mark">P</span>
          <span>Pulse</span>
        </div>
        <div className="login-methods"><button className={method === "qr" ? "active" : ""} onClick={() => setMethod("qr")}>扫码登录</button><button className={method === "password" ? "active" : ""} onClick={() => setMethod("password")}>密码登录</button></div>
        {method === "qr" ? <>
          <div className="login-heading">扫码登录</div>
          <p className="login-subtitle">使用 Pulse 手机端扫描二维码</p>
          <div className={`qr-stage ${qrStatus}`}><QrCode />{qrStatus === "expired" && <div className="qr-state"><strong>二维码已过期</strong><button onClick={() => setQrStatus("waiting")}>刷新二维码</button></div>}{qrStatus === "scanned" && <div className="qr-state"><strong>手机已扫码</strong><span>请在手机上确认登录</span></div>}</div>
          <div className="login-tip"><span className="scan-icon"><Icon name="phone" size={17} /></span><span>{qrStatus === "scanned" ? "等待手机端确认" : "打开 Pulse · 点击右上角“扫一扫”"}</span></div>
          <div className="login-demo-actions"><button onClick={() => setQrStatus("scanned")}>模拟扫码</button><button onClick={() => setQrStatus("expired")}>模拟过期</button></div>
          <button className="demo-button" onClick={onLogin}>{qrStatus === "scanned" ? "模拟手机确认并进入" : "进入桌面端演示"}</button>
        </> : <>
          <div className="login-heading">手机号登录</div>
          <p className="login-subtitle">演示账号流程，不连接真实服务</p>
          <form className="password-login" onSubmit={(event) => { event.preventDefault(); if (!/^1\d{10}$/.test(phone)) return setError("请输入 11 位手机号"); if (password.length < 6) return setError("密码至少需要 6 位"); setError(""); onLogin() }}><label>手机号<input value={phone} onChange={(event) => setPhone(event.target.value)} placeholder="请输入手机号" inputMode="tel" /></label><label>密码<input value={password} onChange={(event) => setPassword(event.target.value)} type="password" placeholder="请输入密码" /></label>{error && <div className="login-error-text" role="alert">{error}</div>}<button className="demo-button">登录演示</button></form>
          <button className="login-text-button" onClick={() => setError("找回密码需要在正式客户端完成手机验证码验证")}>忘记密码？</button>
        </>}
        <div className="login-footer">
          <span>隐私政策</span>
          <i /> <span>帮助中心</span>
          <i /> <span>简体中文</span>
        </div>
      </section>
    </main>
  )
}

function ProfilePanel({
  onClose,
  onSettings,
  profile,
}: {
  onClose: () => void
  onSettings: () => void
  profile: DemoProfile
}) {
  return (
    <div className="overlay settings-overlay" onMouseDown={onClose}>
      <section
        className="profile-panel"
        role="dialog"
        aria-modal="true"
        aria-label="个人信息"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <button className="close-button" onClick={onClose} aria-label="关闭个人信息">
          <Icon name="close" />
        </button>
        <div className="profile-cover" />
        <div className="profile-content">
          {profile.avatarUrl ? <img className="profile-avatar-image" src={profile.avatarUrl} alt="个人头像" /> : <Avatar label={profile.nickname.slice(-1)} color="blue" size="xl" online />}
          <div className="profile-name">
            {profile.nickname}{" "}
            <span className="verified">
              <Icon name="check" size={11} />
            </span>
          </div>
          <div className="profile-id">Pulse ID: {profile.pulseId}</div>
          <div className="profile-qr"><img src="/profile-qr.svg" alt={`我的二维码，Pulse ID：${profile.pulseId}`} /><span>使用 Pulse 手机端扫一扫，添加我为好友</span></div>
          <p className="profile-bio">
            {profile.signature}<br />{profile.location}
          </p>
          <div className="profile-stats">
            <div>
              <strong>186</strong>
              <span>联系人</span>
            </div>
            <div>
              <strong>24</strong>
              <span>群聊</span>
            </div>
            <div>
              <strong>38</strong>
              <span>收藏</span>
            </div>
          </div>
          <div className="profile-info">
            <div>
              <span>手机号</span>
              <strong>{profile.phone}</strong>
            </div>
            <div>
              <span>地区</span>
              <strong>{profile.location}</strong>
            </div>
            <div>
              <span>个性签名</span>
              <strong>{profile.signature}</strong>
            </div>
          </div>
          <button className="outline-button" onClick={onSettings}>
            <Icon name="settings" size={17} /> 账号设置
          </button>
        </div>
      </section>
    </div>
  )
}

function Toggle({
  checked,
  onChange,
}: {
  checked: boolean
  onChange: () => void
}) {
  return (
    <button
      className={`toggle ${checked ? "on" : ""}`}
      onClick={onChange}
      aria-label="切换设置"
    >
      <span />
    </button>
  )
}

function SettingsPanel({
  onClose,
  onLogout,
}: {
  onClose: () => void
  onLogout: () => void
}) {
  const [notifications, setNotifications] = useState(true)
  const [sounds, setSounds] = useState(true)
  const [preview, setPreview] = useState(false)
  const [tab, setTab] = useState("通用设置")
  const [fontSize, setFontSize] = useState("标准")
  const [language, setLanguage] = useState("简体中文")
  const [detail, setDetail] = useState<string | null>(null)
  const [passwordDraft, setPasswordDraft] = useState("")
  const [blockedUsers, setBlockedUsers] = useState(["陌生人 A", "陌生人 B"])
  const [devices, setDevices] = useState(["当前设备 · Chrome", "另一台 Windows 电脑"])
  const [cacheCleared, setCacheCleared] = useState(false)
  const [feedback, setFeedback] = useState("")
  const [feedbackSent, setFeedbackSent] = useState(false)
  const tabs = [
    { label: "通用设置", icon: "settings" },
    { label: "通知提醒", icon: "bell" },
    { label: "隐私与安全", icon: "shield" },
    { label: "设备管理", icon: "monitor" },
    { label: "存储空间", icon: "file" },
    { label: "帮助反馈", icon: "comment" },
  ]
  return (
    <div className="overlay settings-overlay">
      <section className="settings-modal">
        <aside className="settings-sidebar">
          <div className="settings-title">设置</div>
          {tabs.map((item) => (
            <button
              key={item.label}
              className={tab === item.label ? "active" : ""}
              onClick={() => setTab(item.label)}
            >
              <Icon name={item.icon as IconName} size={18} />
              {item.label}
            </button>
          ))}
          <button className="logout-button" onClick={onLogout}>
            退出登录
          </button>
        </aside>
        <div className="settings-main">
          <button className="close-button" onClick={onClose}>
            <Icon name="close" />
          </button>
          <div className="settings-heading">{tab}</div>
          {tab === "通用设置" && (
            <>
              <div className="setting-group">
                <label>消息显示</label>
                <SettingRow title="显示消息预览" detail="在通知中显示消息内容">
                  <Toggle
                    checked={preview}
                    onChange={() => setPreview(!preview)}
                  />
                </SettingRow>
                <SettingRow title="聊天字体大小" detail="当前为标准">
                  <button className="value-button" onClick={() => setDetail("聊天字体大小")}>
                    {fontSize} <Icon name="chevron" size={16} />
                  </button>
                </SettingRow>
              </div>
              <div className="setting-group">
                <label>语言与地区</label>
                <SettingRow title="语言" detail="选择应用显示语言">
                  <button className="value-button" onClick={() => setDetail("语言")}>
                    {language} <Icon name="chevron" size={16} />
                  </button>
                </SettingRow>
              </div>
            </>
          )}
          {tab === "通知提醒" && (
            <div className="setting-group solo">
              <SettingRow
                title="新消息通知"
                detail="接收来自联系人和群聊的通知"
              >
                <Toggle
                  checked={notifications}
                  onChange={() => setNotifications(!notifications)}
                />
              </SettingRow>
              <SettingRow title="消息提示音" detail="收到新消息时播放声音">
                <Toggle checked={sounds} onChange={() => setSounds(!sounds)} />
              </SettingRow>
            </div>
          )}
          {tab === "隐私与安全" && (
            <div className="setting-group solo">
              <SettingRow title="添加我的方式" detail="手机号、Pulse ID">
                <button className="value-button" onClick={() => setDetail("添加我的方式")}>
                  管理 <Icon name="chevron" size={16} />
                </button>
              </SettingRow>
              <SettingRow title="登录密码" detail="上次修改于 3 个月前">
                <button className="value-button" onClick={() => setDetail("登录密码")}>
                  修改 <Icon name="chevron" size={16} />
                </button>
              </SettingRow>
              <SettingRow title="黑名单" detail={`已屏蔽 ${blockedUsers.length} 位用户`}>
                <button className="value-button" onClick={() => setDetail("黑名单")}>
                  查看 <Icon name="chevron" size={16} />
                </button>
              </SettingRow>
            </div>
          )}
          {tab === "设备管理" && (
            <div className="device-list">{devices.map((device, index) => <div className="device-card" key={device}>
              <div className="device-icon">
                <Icon name="monitor" />
              </div>
              <div>
                <strong>{device}</strong>
                <span>{index === 0 ? "上海 · 当前在线" : "最近在线：昨天 20:18"}</span>
              </div>
              {index === 0 ? <span className="safe-label">当前设备</span> : <button className="device-revoke" onClick={() => setDevices(devices.filter((item) => item !== device))}>退出设备</button>}
            </div>)}</div>
          )}
          {tab === "存储空间" && <div className="settings-extra"><p>聊天文件缓存 · {cacheCleared ? "0 MB" : "128 MB"}</p><button className="primary-action" onClick={() => setCacheCleared(true)}>清理本地缓存</button><small>清理只影响本机预览，消息与服务器文件仍保留。</small></div>}
          {tab === "帮助反馈" && <div className="settings-extra"><details><summary>文件上传失败怎么办？</summary><p>检查网络连接、文件大小与格式，然后重试。正式版应显示服务器返回的具体原因。</p></details><details><summary>怎样管理已登录设备？</summary><p>在设备管理中查看会话并退出不再使用的设备。</p></details><textarea value={feedback} onChange={(event) => setFeedback(event.target.value)} placeholder="描述问题或建议" /><button className="primary-action" disabled={!feedback.trim()} onClick={() => { setFeedbackSent(true); setFeedback("") }}>提交反馈</button>{feedbackSent && <small>反馈已记录在本地演示状态中</small>}</div>}
          {detail && <div className="settings-detail-overlay"><div className="settings-detail-card"><button onClick={() => setDetail(null)} aria-label="关闭"><Icon name="close" size={17} /></button><h3>{detail}</h3>{detail === "聊天字体大小" && ["小", "标准", "大"].map((size) => <button className="detail-option" key={size} onClick={() => { setFontSize(size); setDetail(null) }}>{size}{fontSize === size && " ✓"}</button>)}{detail === "语言" && ["简体中文", "English"].map((value) => <button className="detail-option" key={value} onClick={() => { setLanguage(value); setDetail(null) }}>{value}{language === value && " ✓"}</button>)}{detail === "添加我的方式" && <p>手机号和 Pulse ID 均可被搜索。正式版会同步隐私设置。</p>}{detail === "登录密码" && <><input value={passwordDraft} onChange={(event) => setPasswordDraft(event.target.value)} type="password" placeholder="输入新密码（至少 6 位）" /><button className="primary-action" disabled={passwordDraft.length < 6} onClick={() => { setPasswordDraft(""); setDetail(null) }}>保存演示状态</button></>}{detail === "黑名单" && <div className="blocked-list">{blockedUsers.map((name) => <div key={name}>{name}<button onClick={() => setBlockedUsers(blockedUsers.filter((item) => item !== name))}>移出</button></div>)}{blockedUsers.length === 0 && <p>黑名单为空</p>}</div>}</div></div>}
          <div className="version">Pulse 桌面端 · 原型预览</div>
        </div>
      </section>
    </div>
  )
}

function SettingRow({
  title,
  detail,
  children,
}: {
  title: string
  detail: string
  children: ReactNode
}) {
  return (
    <div className="setting-row">
      <div>
        <strong>{title}</strong>
        <span>{detail}</span>
      </div>
      {children}
    </div>
  )
}

const photos = {
  street:
    "https://images.unsplash.com/photo-1739715642545-222d31456c50?crop=entropy&cs=tinysrgb&fit=crop&fm=jpg&q=80&w=900",
  skyline:
    "https://images.unsplash.com/photo-1653640149490-2fefb23faa66?crop=entropy&cs=tinysrgb&fit=crop&fm=jpg&q=80&w=900",
  park: "https://images.unsplash.com/photo-1577455070172-716b309d7691?crop=entropy&cs=tinysrgb&fit=crop&fm=jpg&q=80&w=900",
}

const availableGroupMembers = ["林然", "陈屿", "苏晴", "程晓", "李梦", "周以安", "张扬", "沈知行"]

function AddFriendDialog({ onClose, onSend }: { onClose: () => void; onSend: (name: string) => void }) {
  const [query, setQuery] = useState("")
  const [submitted, setSubmitted] = useState("")
  return <div className="file-preview-overlay" onMouseDown={onClose}>
    <div className="file-preview-dialog add-friend-dialog" role="dialog" aria-modal="true" aria-label="添加好友" onMouseDown={(event) => event.stopPropagation()}>
      <button className="detail-close" onClick={onClose} aria-label="关闭"><Icon name="close" size={18} /></button>
      {submitted ? <><div className="friend-request-success">✓</div><h2>好友申请已发送</h2><p>已向 {submitted} 发送申请，等待对方确认。</p><button className="primary-action" onClick={onClose}>完成</button></> : <><h2>添加好友</h2><p>输入昵称或 Pulse ID，查找并发送好友申请</p><form onSubmit={(event) => { event.preventDefault(); const name = query.trim(); if (name) { onSend(name); setSubmitted(name) } }}><input autoFocus className="contact-dialog-input" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="昵称或 Pulse ID" /><button className="primary-action" disabled={!query.trim()}>发送好友申请</button></form></>}
    </div>
  </div>
}

function CreateGroupDialog({ onClose, onCreate }: { onClose: () => void; onCreate: (name: string, members: string[]) => void }) {
  const [name, setName] = useState("")
  const [query, setQuery] = useState("")
  const [members, setMembers] = useState<string[]>([])
  const visible = availableGroupMembers.filter((person) => person.includes(query.trim()))
  return <div className="overlay settings-overlay" onMouseDown={onClose}>
    <section className="workspace-dialog create-group-dialog" role="dialog" aria-modal="true" aria-label="创建群聊" onMouseDown={(event) => event.stopPropagation()}>
      <header className="workspace-dialog-header"><div><strong>创建群聊</strong><small>填写群名称，搜索并选择至少一位好友</small></div><button onClick={onClose} aria-label="关闭"><Icon name="close" size={19} /></button></header>
      <div className="workspace-dialog-body">
        <label className="dialog-field">群聊名称<input autoFocus value={name} onChange={(event) => setName(event.target.value)} placeholder="输入群聊名称" /></label>
        <p className="dialog-section-label">添加群成员</p>
        <div className="dialog-search"><Icon name="search" size={17} /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="搜索好友昵称" /></div>
        <div className="dialog-choice-list member-list">{visible.map((person) => <label key={person}><input type="checkbox" checked={members.includes(person)} onChange={() => setMembers(members.includes(person) ? members.filter((item) => item !== person) : [...members, person])} /><Avatar label={person.slice(0, 1)} size="sm" />{person}</label>)}{visible.length === 0 && <div className="empty-state">没有找到好友</div>}</div>
        <div className="dialog-footer"><span>已选择 {members.length} 位成员</span><button className="primary-action" disabled={!name.trim() || members.length === 0} onClick={() => onCreate(name.trim(), members)}>创建并进入</button></div>
      </div>
    </section>
  </div>
}

function ContactsView({ onChat, customGroups, pendingFriends, onSendFriendRequest, friendRemarks, onFriendRemarkChange }: { onChat: (name: string, group?: boolean, members?: string[]) => void; customGroups: string[]; pendingFriends: string[]; onSendFriendRequest: (name: string) => void; friendRemarks: Record<string, string>; onFriendRemarkChange: (name: string, remark: string) => void }) {
  const [query, setQuery] = useState("")
  const [selectedContact, setSelectedContact] = useState<string | null>(null)
  const [showGroups, setShowGroups] = useState(false)
  const [groupQuery, setGroupQuery] = useState("")
  const [appliedGroupQuery, setAppliedGroupQuery] = useState("")
  const [requests, setRequests] = useState(["许诺", "唐宁"])
  const [showRequests, setShowRequests] = useState(false)
  const [extraContacts, setExtraContacts] = useState<string[]>([])
  const [addFriend, setAddFriend] = useState(false)
  const [editingRemark, setEditingRemark] = useState(false)
  const [remarkDraft, setRemarkDraft] = useState("")
  const [createGroup, setCreateGroup] = useState(false)
  const [blocked, setBlocked] = useState<string[]>([])
  const groups = [
    {
      letter: "C",
      people: [
        ["陈屿", "陈", "amber"],
        ["程晓", "程", "green"],
      ],
    },
    {
      letter: "L",
      people: [
        ["林然", "林", "sky"],
        ["李梦", "李", "violet"],
      ],
    },
    {
      letter: "S",
      people: [
        ["苏晴", "苏", "rose"],
        ["沈知行", "沈", "slate"],
      ],
    },
    {
      letter: "Z",
      people: [
        ["周以安", "周", "blue"],
        ["张扬", "张", "green"],
      ],
    },
  ]
  return (
    <section className="feature-view contacts-view">
      <ViewHeader title="通讯录" subtitle={`${8 + extraContacts.length} 位示例联系人`} />
      <div className="feature-toolbar contacts-toolbar">
        <div className="view-search"><Icon name="search" size={18} /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="搜索联系人" /></div>
        <button className="publish-button" onClick={() => setAddFriend(true)}>＋ 添加好友</button>
      </div>
      <div className="contact-shortcuts">
        <button onClick={() => setShowRequests(true)}>
          <span className="shortcut-icon green">
            <Icon name="contacts" size={20} />
          </span>
          <b>新的朋友</b>
          <small>{requests.length ? `${requests.length} 个待处理申请` : "暂无待处理"}</small>
          <Icon name="chevron" size={16} />
        </button>
        <button onClick={() => { setGroupQuery(""); setAppliedGroupQuery(""); setShowGroups(true) }}>
          <span className="shortcut-icon violet">群</span>
          <b>群聊</b>
          <small>{3 + customGroups.length} 个群聊</small>
          <Icon name="chevron" size={16} />
        </button>
      </div>
      <div className="contact-groups">
        {groups.map((group) => (
          <div className="contact-group" key={group.letter}>
            <div className="group-letter">{group.letter}</div>
            {group.people.filter(([name]) => name.includes(query) || (friendRemarks[name] || "").includes(query)).map(([name, avatar, color]) => (
              <button className="contact-item" key={name} onClick={() => { setSelectedContact(name); setEditingRemark(false) }}>
                <Avatar label={avatar} color={color} />
                <span>
                  <strong>{friendRemarks[name] || name}</strong>
                  <small>Pulse 联系人</small>
                </span>
                <Icon name="chevron" size={16} />
              </button>
            ))}
          </div>
        ))}
      </div>
      {extraContacts.filter((name) => name.includes(query) || (friendRemarks[name] || "").includes(query)).map((name) => <button className="contact-item extra-contact" key={name} onClick={() => { setSelectedContact(name); setEditingRemark(false) }}><Avatar label={name.slice(0, 1)} color="green" /><span><strong>{friendRemarks[name] || name}</strong><small>新添加的联系人</small></span><Icon name="chevron" size={16} /></button>)}
      <div className="letter-index">
        A<br />C<br />L<br />S<br />Z<br />#
      </div>
      {selectedContact && <div className="contact-detail-overlay" onClick={() => setSelectedContact(null)}>
        <div className="contact-detail" onClick={(event) => event.stopPropagation()}>
          <button className="detail-close" onClick={() => setSelectedContact(null)} aria-label="关闭"><Icon name="close" size={18} /></button>
          <Avatar label={selectedContact.slice(0, 1)} color="sky" size="lg" />
          <h2>{friendRemarks[selectedContact] || selectedContact}</h2>
          <p>{blocked.includes(selectedContact) ? "已加入黑名单" : "Pulse 联系人 · 可以从这里发起会话"}</p>
          <div className="contact-detail-actions"><button className="primary-action" disabled={blocked.includes(selectedContact)} onClick={() => onChat(selectedContact)}><Icon name="chat" size={17} /> 发消息</button><button onClick={() => { setRemarkDraft(friendRemarks[selectedContact] || selectedContact); setEditingRemark(true) }}>设置备注</button><button onClick={() => setBlocked(blocked.includes(selectedContact) ? blocked.filter((name) => name !== selectedContact) : [...blocked, selectedContact])}>{blocked.includes(selectedContact) ? "移出黑名单" : "加入黑名单"}</button></div>
          {editingRemark && <form className="inline-edit-form" onSubmit={(event) => { event.preventDefault(); onFriendRemarkChange(selectedContact, remarkDraft.trim()); setEditingRemark(false) }}><input autoFocus value={remarkDraft} onChange={(event) => setRemarkDraft(event.target.value)} placeholder="输入联系人备注" /><button className="primary-action">保存备注</button></form>}
        </div>
      </div>}
      {showRequests && <div className="file-preview-overlay" onMouseDown={() => setShowRequests(false)}><div className="contact-list-dialog" role="dialog" aria-modal="true" aria-label="新的朋友" onMouseDown={(event) => event.stopPropagation()}><header><div><h2>新的朋友</h2><small>{requests.length} 个待处理申请</small></div><button onClick={() => setShowRequests(false)} aria-label="关闭新的朋友"><Icon name="close" size={18} /></button></header><div className="contact-modal-scroll"><div className="friend-request-list">{requests.map((name) => <div key={name}><Avatar label={name.slice(0, 1)} color="green" size="sm" /><span><strong>{name}</strong><small>申请添加你为好友</small></span><button onClick={() => { setExtraContacts((current) => current.includes(name) ? current : [...current, name]); setRequests((current) => current.filter((item) => item !== name)) }}>同意</button><button onClick={() => setRequests((current) => current.filter((item) => item !== name))}>拒绝</button></div>)}{requests.length === 0 && <div className="empty-state">没有待处理的好友申请</div>}</div>{pendingFriends.length > 0 && <div className="pending-friend-list"><strong>已发送的申请</strong>{pendingFriends.map((name) => <span key={name}>{name} · 等待对方确认（演示）</span>)}</div>}</div></div></div>}
      {showGroups && <div className="file-preview-overlay" onMouseDown={() => setShowGroups(false)}><div className="contact-list-dialog" role="dialog" aria-modal="true" aria-label="群聊" onMouseDown={(event) => event.stopPropagation()}><header><div><h2>群聊</h2><small>{3 + customGroups.length} 个群聊</small></div><button onClick={() => setShowGroups(false)} aria-label="关闭群聊"><Icon name="close" size={18} /></button></header><form className="contact-modal-toolbar" onSubmit={(event) => { event.preventDefault(); setAppliedGroupQuery(groupQuery.trim()) }}><div className="view-search"><Icon name="search" size={17} /><input autoFocus value={groupQuery} onChange={(event) => setGroupQuery(event.target.value)} placeholder="搜索群聊" /></div><button className="secondary-action" type="submit">搜索</button><button className="publish-button" type="button" onClick={() => { setShowGroups(false); setCreateGroup(true) }}>＋ 创建群聊</button></form><div className="contact-modal-scroll"><div className="contact-group-list">{["产品设计组", "周末徒步计划", "技术研发组", ...customGroups].filter((name) => name.includes(appliedGroupQuery)).map((name) => <button key={name} onClick={() => onChat(name, true)}><Avatar label="群" color="violet" size="sm" /><span>{name}</span><Icon name="chevron" size={16} /></button>)}{!["产品设计组", "周末徒步计划", "技术研发组", ...customGroups].some((name) => name.includes(appliedGroupQuery)) && <div className="empty-state">没有找到群聊</div>}</div></div></div></div>}
      {addFriend && <AddFriendDialog onClose={() => setAddFriend(false)} onSend={onSendFriendRequest} />}
      {createGroup && <CreateGroupDialog onClose={() => setCreateGroup(false)} onCreate={(name, members) => { setCreateGroup(false); onChat(name, true, members) }} />}
    </section>
  )
}

function FavoritesView({ savedMessages, onRemoveSaved, onForwardMessage, conversationOptions }: { savedMessages: string[]; onRemoveSaved: (text: string) => void; onForwardMessage: (text: string, targetId: number) => void; conversationOptions: typeof conversations }) {
  const [query, setQuery] = useState("")
  const [filter, setFilter] = useState("全部")
  const [preview, setPreview] = useState<string | null>(null)
  const [organizing, setOrganizing] = useState(false)
  const [selected, setSelected] = useState<string[]>([])
  const [deleted, setDeleted] = useState<string[]>([])
  const [forwarding, setForwarding] = useState<string | null>(null)
  const favorites = [
    { date: "今天", type: "链接", title: "2025 产品设计趋势与实践", detail: "少数派 · 12 分钟阅读", source: "来自 林然" },
    { date: "今天", type: "图片", title: "城市夜景摄影", detail: "3 张图片", source: "来自 陈屿", image: photos.skyline },
    { date: "今天", type: "文件", title: "Q3 产品规划.pdf", detail: "PDF · 4.8 MB", source: "来自 文件传输助手" },
    { date: "昨天", type: "笔记", title: "评审记录", detail: "下个版本重点优化首次使用流程", source: "我的笔记" },
    { date: "昨天", type: "图片", title: "周末徒步路线", detail: "路线全长 8.4 公里", source: "来自 周末徒步计划", image: photos.park },
    { date: "6月18日", type: "链接", title: "关于设计系统的十二个思考", detail: "Design Notes · 8 分钟阅读", source: "来自 产品设计组" },
  ]
  const allFavorites = [...savedMessages.map((text) => ({ date: "今天", type: "笔记", title: text, detail: "来自聊天消息", source: "我的收藏", image: undefined as string | undefined })), ...favorites]
  const visible = allFavorites.filter((item) => !deleted.includes(item.title) && (filter === "全部" || item.type === filter) && (item.title.includes(query) || item.detail.includes(query)))
  function removeFavorite(title: string) { setDeleted((current) => [...current, title]); onRemoveSaved(title); setSelected((current) => current.filter((item) => item !== title)); setPreview(null) }
  return (
    <section className="feature-view favorites-view">
      <ViewHeader title="收藏" subtitle={`${allFavorites.length - deleted.length} 条示例内容`} />
      <div className="feature-toolbar favorites-toolbar">
        <div className="view-search"><Icon name="search" size={18} /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="搜索收藏内容" /></div>
        <button className="publish-button" onClick={() => { setOrganizing(!organizing); setSelected([]) }}>{organizing ? "完成整理" : "整理收藏"}</button>
      </div>
      <div className="favorite-filters">
        {["全部", "链接", "图片", "文件", "笔记"].map((item) => <button key={item} className={filter === item ? "active" : ""} onClick={() => setFilter(item)}>{item}</button>)}
      </div>
      {["今天", "昨天", "6月18日"].map((date) => { const items = visible.filter((item) => item.date === date); return items.length > 0 && <FavoriteDay key={date} date={date} count={String(items.length)}>{items.map((item) => <div className={`favorite-card-wrap ${selected.includes(item.title) ? "selected" : ""}`} key={item.title}><FavoriteCard type={{ 链接: "link", 图片: "image", 文件: "file", 笔记: "note" }[item.type]!} title={item.title} detail={item.detail} source={item.source} image={item.image} onClick={() => organizing ? setSelected(selected.includes(item.title) ? selected.filter((value) => value !== item.title) : [...selected, item.title]) : setPreview(item.title)} />{organizing ? <span className="favorite-check">{selected.includes(item.title) ? "✓" : "○"}</span> : <div className="favorite-card-actions"><button onClick={() => setForwarding(item.title)}>转发</button><button onClick={() => removeFavorite(item.title)}>取消收藏</button></div>}</div>)}</FavoriteDay> })}
      {visible.length === 0 && <div className="empty-state">没有找到收藏内容</div>}
      {organizing && <div className="favorite-organize-bar"><span>已选 {selected.length} 项</span><button onClick={() => setSelected(visible.map((item) => item.title))}>全选</button><button disabled={!selected.length} onClick={() => setForwarding(selected.join("\n"))}>转发</button><button disabled={!selected.length} onClick={() => { selected.forEach(removeFavorite); setSelected([]) }}>删除选中</button></div>}
      {preview && <div className="file-preview-overlay" onClick={() => setPreview(null)}><div className="file-preview-dialog" onClick={(event) => event.stopPropagation()}><button className="detail-close" onClick={() => setPreview(null)} aria-label="关闭"><Icon name="close" size={18} /></button><div className="file-preview-icon"><Icon name="bookmark" size={30} /></div><h2>{preview}</h2><p>{allFavorites.find((item) => item.title === preview)?.detail}</p><div className="favorite-detail-actions"><button className="primary-action" onClick={() => { setForwarding(preview); setPreview(null) }}>转发</button><button onClick={() => removeFavorite(preview)}>取消收藏</button></div></div></div>}
      {forwarding && <div className="file-preview-overlay" onMouseDown={() => setForwarding(null)}><div className="file-preview-dialog" onMouseDown={(event) => event.stopPropagation()}><button className="detail-close" onClick={() => setForwarding(null)} aria-label="关闭"><Icon name="close" size={18} /></button><h2>转发收藏</h2><p>选择目标会话</p><div className="favorite-forward-list">{conversationOptions.map((item) => <button key={item.id} onClick={() => { onForwardMessage(forwarding, item.id); setForwarding(null); setOrganizing(false); setSelected([]) }}><Avatar label={item.avatar} color={item.color} size="sm" />{item.name}</button>)}</div></div></div>}
    </section>
  )
}

function FavoriteDay({
  date,
  count,
  children,
}: {
  date: string
  count: string
  children: ReactNode
}) {
  return (
    <div className="favorite-day">
      <div className="favorite-date">
        <strong>{date}</strong>
        <span>{count} 项</span>
      </div>
      <div className="favorite-grid">{children}</div>
    </div>
  )
}

function FavoriteCard({
  type,
  title,
  detail,
  source,
  image,
  onClick,
}: {
  type: string
  title: string
  detail: string
  source: string
  image?: string
  onClick?: () => void
}) {
  return (
    <button className="favorite-card" onClick={onClick}>
      {image ? (
        <img src={image} alt="" />
      ) : (
        <span className={`favorite-type ${type}`}>
          {type === "file" ? "PDF" : type === "note" ? "记" : "↗"}
        </span>
      )}
      <span className="favorite-copy">
        <strong>{title}</strong>
        <span>{detail}</span>
        <small>{source}</small>
      </span>
      <Icon name="more" size={17} />
    </button>
  )
}

type MomentPost = { id: number; text: string; media?: { url: string; type: "image" | "video" }; visibility: string; time?: string }
const initialMomentPosts: MomentPost[] = [
  { id: -1, text: "周末沿着公园走了一圈，天气刚好，分享一张喜欢的照片。", media: { url: photos.park, type: "image" }, visibility: "好友可见", time: "昨天 16:40" },
]

function MomentsView({ posts, setPosts, onMediaCreated }: { posts: MomentPost[]; setPosts: Dispatch<SetStateAction<MomentPost[]>>; onMediaCreated: (url: string) => void }) {
  const [composing, setComposing] = useState(false)
  const [draft, setDraft] = useState("")
  const [showOwnMoments, setShowOwnMoments] = useState(false)
  const [deletingPost, setDeletingPost] = useState<number | null>(null)
  const [draftMedia, setDraftMedia] = useState<{ name: string; url: string; type: "image" | "video" } | null>(null)
  const [visibility, setVisibility] = useState("好友可见")
  const [visibleFriends, setVisibleFriends] = useState<string[]>([])
  const [mentions, setMentions] = useState<string[]>([])
  const [interactionUnread, setInteractionUnread] = useState(true)
  const mediaInput = useRef<HTMLInputElement>(null)
  return (
    <section className="feature-view moments-view">
      <ViewHeader title={showOwnMoments ? "我的朋友圈" : "朋友圈"} subtitle={showOwnMoments ? `${posts.length} 条动态` : "分享生活中的此刻"} />
      <div className="moments-toolbar">{showOwnMoments && <button className="moments-back" onClick={() => setShowOwnMoments(false)}>← 返回朋友圈</button>}<button className="publish-button" onClick={() => setComposing(true)}><Icon name="image" size={17} /> 发布动态</button></div>
      {!showOwnMoments && interactionUnread && <button className="moment-interaction-banner" onClick={() => setInteractionUnread(false)}><Icon name="bell" size={16} /> 你有 2 条新的朋友圈互动 <span>查看并标记已读 →</span></button>}
      <div className="moments-feed">
        {showOwnMoments ? <div className="own-moments-hero"><div><span>我的动态</span><strong>以安</strong><small>记录生活，也分享思考 · 共 {posts.length} 条</small></div><Avatar label="安" color="blue" size="lg" /></div> : <button className="moments-own-profile" onClick={() => setShowOwnMoments(true)} title="进入我的朋友圈"><span>以安 · 查看我的朋友圈 →</span><Avatar label="安" color="blue" size="lg" /></button>}
        {posts.map((post) => <Moment key={post.id} avatar="安" color="blue" name="以安" time={`${post.time || "刚刚"} · ${post.visibility}`} text={post.text} images={post.media?.type === "image" ? [post.media.url] : []} videoUrl={post.media?.type === "video" ? post.media.url : undefined} likes="" comments={[]} own onDelete={() => setDeletingPost(post.id)} />)}
        {showOwnMoments && posts.length === 0 && <div className="own-moments-empty"><strong>还没有动态</strong><span>发布一条动态，记录此刻。</span><button className="primary-action" onClick={() => setComposing(true)}>发布动态</button></div>}
        {!showOwnMoments && <>
        <Moment
          avatar="苏"
          color="rose"
          name="苏晴"
          time="12 分钟前"
          text="转角遇见一家很安静的小店。窗边的位置刚好可以看一下午的书。"
          images={[photos.street]}
          likes="林然、陈屿、以安"
          comments={[
            ["林然", "这家店在哪里？"],
            ["苏晴", "回复 林然：武康路附近，下次一起。"],
          ]}
        />
        <Moment
          avatar="陈"
          color="amber"
          name="陈屿"
          time="昨天 22:16"
          text="城市入夜以后，熟悉的地方也会有不一样的轮廓。"
          images={[photos.skyline, photos.park]}
          likes="以安、苏晴、周以安"
          comments={[["以安", "光影太漂亮了。"]]}
        />
        </>}
      </div>
      {deletingPost !== null && <div className="file-preview-overlay" onMouseDown={() => setDeletingPost(null)}><div className="moment-delete-dialog" role="dialog" aria-modal="true" aria-label="删除动态" onMouseDown={(event) => event.stopPropagation()}><strong>删除这条动态？</strong><p>删除后，这条动态将从我的朋友圈和朋友圈列表中移除。</p><div><button onClick={() => setDeletingPost(null)}>取消</button><button className="danger-confirm" onClick={() => { setPosts((current) => current.filter((post) => post.id !== deletingPost)); setDeletingPost(null) }}>删除动态</button></div></div></div>}
      {composing && <div className="file-preview-overlay" onClick={() => setComposing(false)}><div className="moment-compose" onClick={(event) => event.stopPropagation()}><div className="compose-head"><strong>发布动态</strong><button onClick={() => setComposing(false)} aria-label="关闭"><Icon name="close" size={18} /></button></div><textarea value={draft} onChange={(event) => setDraft(event.target.value)} placeholder="分享此刻的想法…" /><input ref={mediaInput} className="visually-hidden" type="file" accept="image/*,video/*" onChange={(event) => { const file = event.target.files?.[0]; if (file) { const url = URL.createObjectURL(file); onMediaCreated(url); setDraftMedia({ name: file.name, url, type: file.type.startsWith("video/") ? "video" : "image" }) } event.target.value = "" }} /><div className="moment-compose-media"><button onClick={() => mediaInput.current?.click()}><Icon name="image" size={16} /> 添加图片/视频</button>{draftMedia && <span>{draftMedia.name}<button onClick={() => setDraftMedia(null)}>×</button></span>}</div>{draftMedia && (draftMedia.type === "video" ? <video className="moment-compose-preview" src={draftMedia.url} controls /> : <img className="moment-compose-preview" src={draftMedia.url} alt="待发布媒体预览" />)}<div className="moment-compose-options"><label>谁可以看<select value={visibility} onChange={(event) => setVisibility(event.target.value)}><option>好友可见</option><option>仅自己</option><option>部分可见</option></select></label><label>提醒谁看<select value={mentions[0] || "不提醒"} onChange={(event) => setMentions(event.target.value === "不提醒" ? [] : [event.target.value])}><option>不提醒</option><option>林然</option><option>陈屿</option><option>苏晴</option></select></label></div>{visibility === "部分可见" && <div className="moment-visible-list">{["林然", "陈屿", "苏晴"].map((name) => <label key={name}><input type="checkbox" checked={visibleFriends.includes(name)} onChange={() => setVisibleFriends(visibleFriends.includes(name) ? visibleFriends.filter((item) => item !== name) : [...visibleFriends, name])} />{name}</label>)}</div>}<div className="compose-footer"><span>{mentions.length ? `提醒 ${mentions.join("、")}` : "不提醒好友"}</span><button className="primary-action" disabled={(!draft.trim() && !draftMedia) || (visibility === "部分可见" && visibleFriends.length === 0)} onClick={() => { if (draft.trim() || draftMedia) { setPosts([{ id: Date.now(), text: draft.trim(), media: draftMedia ? { url: draftMedia.url, type: draftMedia.type } : undefined, visibility }, ...posts]); setDraft(""); setDraftMedia(null); setComposing(false) } }}>发布</button></div></div></div>}
    </section>
  )
}

function Moment({
  avatar,
  color,
  name,
  time,
  text,
  images,
  likes,
  comments,
  videoUrl,
  own = false,
  onDelete,
}: {
  avatar: string
  color: string
  name: string
  time: string
  text: string
  images: string[]
  likes: string
  comments: string[][]
  videoUrl?: string
  own?: boolean
  onDelete?: () => void
}) {
  const [liked, setLiked] = useState(false)
  const [favorited, setFavorited] = useState(false)
  const [replying, setReplying] = useState(false)
  const [reply, setReply] = useState("")
  const [extraComments, setExtraComments] = useState<string[]>([])
  return (
    <article className="moment-card">
      <Avatar label={avatar} color={color} />
      <div className="moment-content">
        <div className="moment-meta">
          <strong>{name}</strong>
          <span>{time}</span>
        </div>
        <p>{text}</p>
        {images.length > 0 && <div className={`moment-images images-${images.length}`}>
          {images.map((url) => (
            <img src={url} alt="朋友圈动态" key={url} />
          ))}
        </div>}
        {videoUrl && <video className="moment-video" src={videoUrl} controls />}
        <div className="moment-actions">
          <button
            className={liked ? "liked" : ""}
            onClick={() => setLiked(!liked)}
          >
            <Icon name="heart" size={17} />
            {liked ? "已赞" : "赞"}
          </button>
          <button onClick={() => setReplying(!replying)}>
            <Icon name="comment" size={17} />
            评论
          </button>
          <button onClick={() => setFavorited(!favorited)}>{favorited ? "已收藏" : "收藏"}</button>
          {own && <button onClick={onDelete}>删除</button>}
        </div>
        <div className="moment-social">
          <div className="moment-likes">
            <Icon name="heart" size={13} />
            {liked ? `${likes}、你` : likes}
          </div>
          {comments.map(([person, comment]) => (
            <p key={person + comment}>
              <strong>{person}：</strong>
              {comment}
            </p>
          ))}
          {extraComments.map((comment, index) => <p key={`${index}-${comment}`}><strong>以安：</strong>{comment}</p>)}
        </div>
        {replying && <form className="moment-reply" onSubmit={(event) => { event.preventDefault(); if (reply.trim()) { setExtraComments([...extraComments, reply.trim()]); setReply(""); setReplying(false) } }}><input value={reply} onChange={(event) => setReply(event.target.value)} placeholder="写评论…" /><button>发送</button></form>}
      </div>
    </article>
  )
}

function ViewHeader({
  title,
  subtitle,
  action,
}: {
  title: string
  subtitle: string
  action?: ReactNode
}) {
  return (
    <header className="view-header">
      <div>
        <strong>{title}</strong>
        <span>{subtitle}</span>
      </div>
      {action}
    </header>
  )
}

type SentAttachment = { name: string; size: string; kind: "image" | "video" | "file" }
type BurnSetting = { enabled: boolean; seconds: 5 | 15 | 30 }
type BurnMessage = { id: number; content: string; seconds: number; kind: "text" | "image" | "video" | "file"; readAt?: number; expired?: boolean }

function ChatDetailPanel({ selected, isGroup, initialGroupMembers, displayRemark, onRemarkChange, burnSetting, onBurnSettingChange, onOpenFiles, onClose, onNotice, onClearHistory, visible }: {
  selected: typeof conversations[number]; isGroup: boolean; initialGroupMembers?: string[]; displayRemark: string; onRemarkChange: (value: string) => void; visible: boolean;
  burnSetting: BurnSetting; onBurnSettingChange: (value: BurnSetting) => void; onOpenFiles: () => void; onClose: () => void; onNotice: (value: string) => void; onClearHistory: () => void
}) {
  const [page, setPage] = useState<"overview" | "members" | "management">("overview")
  const [members, setMembers] = useState(initialGroupMembers || ["以安", "林然", "陈屿", "苏晴"])
  const [memberQuery, setMemberQuery] = useState("")
  const [addingMember, setAddingMember] = useState(false)
  const [admins, setAdmins] = useState<string[]>([])
  const [mutedMembers, setMutedMembers] = useState<string[]>([])
  const [groupName, setGroupName] = useState(selected.name)
  const [notice, setNotice] = useState("下午三点进行产品评审")
  const [welcome, setWelcome] = useState("")
  const [nickname, setNickname] = useState("")
  const [editField, setEditField] = useState<"remark" | "name" | "notice" | "welcome" | "nickname" | null>(null)
  const [editDraft, setEditDraft] = useState("")
  const [muteAll, setMuteAll] = useState(false)
  const [allowFriend, setAllowFriend] = useState(true)
  const [allowInvite, setAllowInvite] = useState(true)
  const [joinApproval, setJoinApproval] = useState(false)
  const [searchMode, setSearchMode] = useState("群名称和群 ID")
  const [pin, setPin] = useState(false)
  const [muteNotice, setMuteNotice] = useState(false)
  const [joinRequests, setJoinRequests] = useState(["许诺", "唐宁"])
  const [owner, setOwner] = useState("以安")
  const [transferTarget, setTransferTarget] = useState("")
  const [confirmAction, setConfirmAction] = useState<"leave" | "dissolve" | "transfer" | "clear" | null>(null)
  const [scheduleText, setScheduleText] = useState("")
  const [scheduleTime, setScheduleTime] = useState("")
  const [scheduled, setScheduled] = useState<{ text: string; time: string }[]>([])
  const [showGroupQr, setShowGroupQr] = useState(false)
  const [groupAvatarUrl, setGroupAvatarUrl] = useState("")
  const avatarInput = useRef<HTMLInputElement>(null)
  useEffect(() => () => { if (groupAvatarUrl) URL.revokeObjectURL(groupAvatarUrl) }, [groupAvatarUrl])
  function edit(field: "remark" | "name" | "notice" | "welcome" | "nickname") {
    setEditField(field)
    setEditDraft({ remark: displayRemark, name: groupName, notice, welcome, nickname }[field])
  }
  function saveEdit() {
    const value = editDraft.trim()
    if (editField === "remark") onRemarkChange(value)
    if (editField === "name" && value) setGroupName(value)
    if (editField === "notice") setNotice(value)
    if (editField === "welcome") setWelcome(value)
    if (editField === "nickname") setNickname(value)
    setEditField(null)
  }
  const memberOptions = availableGroupMembers.filter((person) => !members.includes(person) && person.includes(memberQuery.trim()))
  const visibleMembers = members.filter((person) => person.includes(memberQuery.trim()))
  const row = (title: string, value: string, onClick: () => void) => <button className="detail-info-row" onClick={onClick}><span>{title}</span><em>{value}</em><Icon name="chevron" size={15} /></button>
  const toggle = (title: string, detail: string, checked: boolean, onChange: (checked: boolean) => void) => <label className="detail-toggle-row"><span><strong>{title}</strong><small>{detail}</small></span><input type="checkbox" checked={checked} onChange={(event) => onChange(event.target.checked)} /></label>
  return <div className="chat-detail-panel redesigned-detail" style={{ display: visible ? undefined : "none" }}>
    <div className="chat-detail-head"><div>{page !== "overview" && <button onClick={() => setPage("overview")} aria-label="返回群资料">←</button>}<strong>{page === "members" ? "群成员" : page === "management" ? "群管理" : isGroup ? "群聊资料" : "会话详情"}</strong></div><button onClick={onClose} aria-label="关闭详情"><Icon name="close" size={17} /></button></div>
    {page === "overview" && <>
      <button className="detail-profile-card" onClick={() => edit("remark")} title={isGroup ? "编辑群备注" : "编辑好友备注"}>{groupAvatarUrl && isGroup ? <img className="detail-group-avatar" src={groupAvatarUrl} alt="群头像" /> : <Avatar label={selected.avatar} color={selected.color} size="lg" />}<span><strong>{displayRemark || (isGroup ? groupName : selected.name)}</strong><small>{isGroup ? `${members.length} 位成员 · 点击编辑群备注` : "点击编辑好友备注"}</small></span><Icon name="chevron" size={16} /></button>
      {isGroup ? <>
        <div className="detail-section"><div className="detail-section-head"><strong>群成员</strong><button onClick={() => setPage("members")}>查看全部 {members.length} 人 →</button></div><div className="member-preview-grid">{members.slice(0, 5).map((person) => <button key={person} onClick={() => setPage("members")}><Avatar label={person.slice(0, 1)} size="sm" /><span>{person}</span></button>)}<button onClick={() => { setPage("members"); setAddingMember(true) }}><span className="member-preview-add">＋</span><span>添加</span></button></div></div>
        <div className="detail-section">{row("群聊名称", groupName, () => edit("name"))}{row("群聊头像", "更换", () => avatarInput.current?.click())}{row("群公告", notice || "暂无公告", () => edit("notice"))}{row("群备注", displayRemark || "未设置", () => edit("remark"))}{row("我在本群的昵称", nickname || "未设置", () => edit("nickname"))}{row("群 PulseID", `PULSE-G${selected.id}`, () => { navigator.clipboard?.writeText(`PULSE-G${selected.id}`); onNotice("群 ID 已复制") })}{row("群二维码", "查看", () => setShowGroupQr(true))}<input ref={avatarInput} className="visually-hidden" type="file" accept="image/*" onChange={(event) => { const file = event.target.files?.[0]; if (file) setGroupAvatarUrl(URL.createObjectURL(file)); event.target.value = "" }} /></div>
        <div className="detail-section">{row("共享文件与媒体", "查看", () => { onOpenFiles(); onClose() })}{row("群管理", joinRequests.length ? `${joinRequests.length} 条加群申请` : "查看", () => setPage("management"))}{toggle("置顶聊天", "在消息列表顶部显示", pin, setPin)}{toggle("消息免打扰", "关闭普通消息通知", muteNotice, setMuteNotice)}{row("清除聊天记录", "仅清除本机演示内容", () => setConfirmAction("clear"))}</div>
        <button className="detail-danger-action" onClick={() => setConfirmAction("leave")}>退出群聊</button>
      </> : <>
        {selected.id !== 5 && <div className="burn-setting-card"><div className="burn-setting-head"><div><strong>阅后即焚</strong><small>对方阅读后开始倒计时</small></div><label className="burn-switch"><input type="checkbox" checked={burnSetting.enabled} onChange={(event) => onBurnSettingChange({ ...burnSetting, enabled: event.target.checked })} /><span /></label></div>{burnSetting.enabled && <label className="burn-duration">销毁时间<select value={burnSetting.seconds} onChange={(event) => onBurnSettingChange({ ...burnSetting, seconds: Number(event.target.value) as 5 | 15 | 30 })}><option value={5}>5 秒</option><option value={15}>15 秒</option><option value={30}>30 秒</option></select></label>}</div>}
        <div className="detail-section">{row("共享文件与媒体", "查看", () => { onOpenFiles(); onClose() })}{row("自动删除消息", "设置", () => onNotice("自动删除消息：正式版可选择时间范围"))}</div>
      </>}
    </>}
    {isGroup && page === "members" && <><p className="detail-page-intro">查看成员身份，邀请好友，管理成员权限。</p><div className="dialog-search detail-member-search"><Icon name="search" size={16} /><input value={memberQuery} onChange={(event) => setMemberQuery(event.target.value)} placeholder="搜索群成员或好友" /></div><button className="detail-primary-row" onClick={() => setAddingMember(!addingMember)}>＋ 邀请好友入群</button>{addingMember && <div className="detail-invite-list"><strong>可邀请的好友</strong>{memberOptions.map((person) => <button key={person} onClick={() => { setMembers([...members, person]); setAddingMember(false); setMemberQuery("") }}><Avatar label={person.slice(0, 1)} size="sm" />{person}<span>添加</span></button>)}{memberOptions.length === 0 && <small>没有可邀请的好友</small>}</div>}<div className="detail-member-list">{visibleMembers.map((person) => <div className="detail-member-row" key={person}><Avatar label={person.slice(0, 1)} size="sm" /><span><strong>{person}</strong><small>{person === owner ? "群主" : admins.includes(person) ? "管理员" : "群成员"}{mutedMembers.includes(person) ? " · 已禁言" : ""}</small></span>{person !== owner && <div className="member-action-menu"><button onClick={() => setAdmins(admins.includes(person) ? admins.filter((item) => item !== person) : [...admins, person])}>{admins.includes(person) ? "取消管理" : "设为管理"}</button><button onClick={() => setMutedMembers(mutedMembers.includes(person) ? mutedMembers.filter((item) => item !== person) : [...mutedMembers, person])}>{mutedMembers.includes(person) ? "解除禁言" : "禁言"}</button><button className="danger" onClick={() => setMembers(members.filter((item) => item !== person))}>移除</button></div>}</div>)}{visibleMembers.length === 0 && <div className="empty-state">没有找到成员</div>}</div></>}
    {isGroup && page === "management" && <><p className="detail-page-intro">群主与管理员可管理公告、成员和入群规则。</p><div className="detail-section"><div className="detail-section-head"><strong>群内容</strong></div>{row("群公告", notice || "暂无公告", () => edit("notice"))}{row("群聊欢迎语", welcome || "未设置", () => edit("welcome"))}</div><div className="detail-section"><div className="detail-section-head"><strong>成员与权限</strong></div>{row("群成员", `${members.length} 人`, () => setPage("members"))}{toggle("全员禁言", "仅群主和管理员可发言", muteAll, setMuteAll)}{toggle("群成员可互加好友", "允许从成员资料添加好友", allowFriend, setAllowFriend)}{toggle("允许成员邀请好友", "关闭后仅管理员可以邀请", allowInvite, setAllowInvite)}{toggle("加群需审核", "新成员需通过审核", joinApproval, setJoinApproval)}<label className="detail-select-row">群搜索方式<select value={searchMode} onChange={(event) => setSearchMode(event.target.value)}><option>群名称和群 ID</option><option>仅群 ID</option><option>不可搜索</option></select></label></div><div className="detail-section"><div className="detail-section-head"><strong>加群申请</strong><small>{joinRequests.length} 条待处理</small></div>{joinRequests.length === 0 && <p className="detail-empty-copy">暂无待审核申请</p>}{joinRequests.map((person) => <div className="join-request-row" key={person}><Avatar label={person.slice(0, 1)} size="sm" /><span>{person}</span><button onClick={() => { setMembers([...members, person]); setJoinRequests(joinRequests.filter((item) => item !== person)) }}>同意</button><button onClick={() => setJoinRequests(joinRequests.filter((item) => item !== person))}>拒绝</button></div>)}</div><div className="detail-section"><div className="detail-section-head"><strong>定时消息</strong></div><p className="detail-empty-copy">按指定时间发送文字消息</p><div className="schedule-editor"><input value={scheduleText} onChange={(event) => setScheduleText(event.target.value)} placeholder="消息内容" /><input type="datetime-local" value={scheduleTime} onChange={(event) => setScheduleTime(event.target.value)} /><button disabled={!scheduleText.trim() || !scheduleTime} onClick={() => { setScheduled([...scheduled, { text: scheduleText.trim(), time: scheduleTime }]); setScheduleText(""); setScheduleTime("") }}>添加定时消息</button></div>{scheduled.map((item, index) => <div className="scheduled-preview" key={`${item.time}-${index}`}><span>{item.text}<small>{item.time}</small></span><button onClick={() => setScheduled(scheduled.filter((_, current) => current !== index))}>删除</button></div>)}</div><div className="detail-section"><div className="detail-section-head"><strong>群主权限</strong></div><label className="detail-select-row">转让群主<select value={transferTarget} onChange={(event) => setTransferTarget(event.target.value)}><option value="">选择成员</option>{members.filter((person) => person !== owner).map((person) => <option key={person}>{person}</option>)}</select></label><button className="detail-primary-row" disabled={!transferTarget} onClick={() => setConfirmAction("transfer")}>确认转让</button></div><button className="detail-danger-action" onClick={() => setConfirmAction("dissolve")}>解散群聊</button></>}
    {editField && <div className="detail-inline-dialog"><form onSubmit={(event) => { event.preventDefault(); saveEdit() }}><strong>{{ remark: isGroup ? "编辑群备注" : "编辑好友备注", name: "编辑群聊名称", notice: "编辑群公告", welcome: "编辑欢迎语", nickname: "我在本群的昵称" }[editField]}</strong>{editField === "notice" || editField === "welcome" ? <textarea autoFocus value={editDraft} onChange={(event) => setEditDraft(event.target.value)} /> : <input autoFocus value={editDraft} onChange={(event) => setEditDraft(event.target.value)} placeholder="请输入内容" />}<div><button type="button" onClick={() => setEditField(null)}>取消</button><button className="primary-action" type="submit">保存</button></div></form></div>}
    {showGroupQr && <div className="detail-inline-dialog" onClick={() => setShowGroupQr(false)}><div className="detail-qr-card" onClick={(event) => event.stopPropagation()}><strong>{groupName} · 群二维码</strong><QrCode label="群二维码（原型演示）" /><small>群 ID：PULSE-G{selected.id} · 原型演示</small><button onClick={() => setShowGroupQr(false)}>完成</button></div></div>}
    {confirmAction && <div className="detail-inline-dialog"><div className="detail-confirm"><strong>{confirmAction === "transfer" ? "转让群主" : confirmAction === "dissolve" ? "解散群聊" : confirmAction === "clear" ? "清除聊天记录" : "退出群聊"}</strong><p>{confirmAction === "transfer" ? `确定转让给 ${transferTarget}？` : confirmAction === "dissolve" ? "解散后所有成员将退出，聊天记录无法恢复。" : confirmAction === "clear" ? "当前原型将清除本会话的演示聊天内容。" : "退出后将不再接收该群消息。"}</p><div><button onClick={() => setConfirmAction(null)}>取消</button><button className="primary-action" onClick={() => { if (confirmAction === "transfer") { setOwner(transferTarget); setTransferTarget(""); onNotice("群主已转让（原型演示）") } else if (confirmAction === "clear") { onClearHistory(); onNotice("聊天记录已清除") } else { onNotice(confirmAction === "dissolve" ? "群聊已解散（原型演示）" : "已退出群聊（原型演示）"); onClose() } setConfirmAction(null) }}>确认</button></div></div></div>}
  </div>
}

function ChatView({
  selected,
  isGroup,
  message,
  setMessage,
  sentMessages,
  sentAttachments,
  onAttachmentSent,
  burnSetting,
  burnMessages,
  onBurnSettingChange,
  onBurnRead,
  sendMessage,
  onUpdateMessages,
  onForward,
  onFavorite,
  conversationOptions,
  onOpenFiles,
  onClearAttachments,
  initialGroupMembers,
  displayRemark,
  onRemarkChange,
}: {
  selected: typeof conversations[number]
  isGroup: boolean
  message: string
  setMessage: (value: string) => void
  sentMessages: string[]
  sentAttachments: SentAttachment[]
  onAttachmentSent: (attachment: SentAttachment) => void
  burnSetting: BurnSetting
  burnMessages: BurnMessage[]
  onBurnSettingChange: (setting: BurnSetting) => void
  onBurnRead: (messageId: number) => void
  sendMessage: (event: FormEvent, quote?: string) => void
  onUpdateMessages: (messages: string[]) => void
  onForward: (text: string, targetId: number) => void
  onFavorite: (text: string) => void
  conversationOptions: typeof conversations
  onOpenFiles: () => void
  onClearAttachments: () => void
  initialGroupMembers?: string[]
  displayRemark: string
  onRemarkChange: (value: string) => void
}) {
  const fileInput = useRef<HTMLInputElement>(null)
  const messagesRef = useRef<HTMLDivElement>(null)
  const [fileType, setFileType] = useState("*")
  const [attachment, setAttachment] = useState<{ name: string; size: string; kind: "image" | "video" | "file"; status: "ready" | "sending" | "sent" | "failed"; previewUrl?: string; progress?: number; error?: string } | null>(null)
  const [notice, setNotice] = useState("")
  const [showInfo, setShowInfo] = useState(false)
  const [chatSearchOpen, setChatSearchOpen] = useState(false)
  const [chatQuery, setChatQuery] = useState("")
  const [actionTarget, setActionTarget] = useState<{ key: string; text: string; mine: boolean; index?: number } | null>(null)
  const [hiddenSamples, setHiddenSamples] = useState<string[]>([])
  const [quote, setQuote] = useState("")
  const [forwarding, setForwarding] = useState(false)
  const [multiMode, setMultiMode] = useState(false)
  const [multiSelected, setMultiSelected] = useState<string[]>([])
  const [callType, setCallType] = useState<"audio" | "video" | null>(null)
  const [callMuted, setCallMuted] = useState(false)
  const [cameraOff, setCameraOff] = useState(false)
  const [mediaPreview, setMediaPreview] = useState<string | null>(null)
  const [burnClock, setBurnClock] = useState(Date.now())

  useEffect(() => {
    const timer = window.setInterval(() => setBurnClock(Date.now()), 500)
    return () => window.clearInterval(timer)
  }, [])

  useEffect(() => () => { if (attachment?.previewUrl) URL.revokeObjectURL(attachment.previewUrl) }, [attachment?.previewUrl])

  useEffect(() => {
    const panel = messagesRef.current
    if (panel) panel.scrollTop = panel.scrollHeight
  }, [selected.id, sentMessages.length, burnMessages.length, attachment?.status])

  function chooseFile(kind: "image" | "video" | "file") {
    setFileType(kind === "image" ? "image/*" : kind === "video" ? "video/*" : "*")
    window.setTimeout(() => fileInput.current?.click(), 0)
  }

  function prepareFile(file: File) {
    const kind = file.type.startsWith("image/") ? "image" : file.type.startsWith("video/") ? "video" : "file"
    const previewUrl = kind === "image" ? URL.createObjectURL(file) : undefined
    setAttachment({ name: file.name, size: `${(file.size / 1024 / 1024).toFixed(1)} MB`, kind, status: file.size > 100 * 1024 * 1024 ? "failed" : "ready", previewUrl, error: file.size > 100 * 1024 * 1024 ? "文件超过 100 MB，请选择更小的文件" : undefined })
  }

  function sendAttachment() {
    if (!attachment) return
    if (attachment.error?.includes("100 MB")) return
    const completed = { name: attachment.name, size: attachment.size, kind: attachment.kind }
    setAttachment({ ...attachment, status: "sending", progress: 0, error: undefined })
    window.setTimeout(() => setAttachment((current) => current?.status === "sending" ? { ...current, progress: 55 } : current), 400)
    window.setTimeout(() => { onAttachmentSent(completed); setAttachment(null) }, 1100)
  }

  function openActions(key: string, text: string, mine: boolean, index?: number) {
    if (multiMode) {
      setMultiSelected((current) => current.includes(key) ? current.filter((item) => item !== key) : [...current, key])
      return
    }
    setActionTarget({ key, text, mine, index })
  }

  function deleteTarget(recall = false) {
    if (!actionTarget) return
    if (actionTarget.index !== undefined) onUpdateMessages(recall ? sentMessages.map((text, index) => index === actionTarget.index ? "消息已撤回" : text) : sentMessages.filter((_, index) => index !== actionTarget.index))
    else setHiddenSamples([...hiddenSamples, actionTarget.key])
    setActionTarget(null)
  }

  const sampleSearchItems = selected.id === 1 ? ["早上好！关于下午的产品评审，你这边准备得怎么样了？", "刚刚拍的，入口在这边", "产品评审清单.pdf", "好的，下午三点会议室见。"] : [selected.message]
  const matchCount = [...sampleSearchItems, ...sentMessages].filter((text) => text.includes(chatQuery)).length
  const messageControl = (key: string, text: string, mine: boolean, index?: number) => <button type="button" className={`message-action-trigger ${multiMode ? "multi" : ""}`} title={multiMode ? "选择消息" : "消息操作"} aria-label={multiMode ? "选择消息" : "消息操作"} onClick={() => openActions(key, text, mine, index)}>{multiMode ? (multiSelected.includes(key) ? "✓" : "○") : <Icon name="more" size={15} />}</button>
  const sampleTexts: Record<string, string> = { "sample-1": sampleSearchItems[0], "sample-2": "刚刚拍的，入口在这边", "sample-3": "[语音消息] 8秒", "sample-4": "[视频] 城市夜景", "sample-5": "产品评审清单.pdf", "sample-6": "好的，下午三点会议室见。", "sample-other": selected.message }
  const multiText = multiSelected.map((key) => key.startsWith("sent-") ? sentMessages[Number(key.slice(5))] : sampleTexts[key]).filter(Boolean).join("\n")

  function deleteMulti() {
    onUpdateMessages(sentMessages.filter((_, index) => !multiSelected.includes(`sent-${index}`)))
    setHiddenSamples([...hiddenSamples, ...multiSelected.filter((key) => key.startsWith("sample-"))])
    setMultiSelected([])
    setMultiMode(false)
  }

  return (
    <section className="chat-pane" onDragOver={(event) => event.preventDefault()} onDrop={(event) => { event.preventDefault(); const file = event.dataTransfer.files[0]; if (file) prepareFile(file) }}>
      <header className="chat-header">
        <div>
          <strong>{displayRemark || selected.name}</strong>
          <span>
            <i /> {isGroup ? "群聊" : selected.online ? "在线" : "会话"}{burnSetting.enabled && !isGroup && selected.id !== 5 && <em className="burn-header-label"> · 阅后即焚 {burnSetting.seconds} 秒</em>}
          </span>
        </div>
        <div className="header-actions">
          <button title="语音通话" onClick={() => setCallType("audio")}>
            <Icon name="phone" />
          </button>
          <button title="视频通话" onClick={() => setCallType("video")}>
            <Icon name="video" />
          </button>
          <button title="搜索当前聊天" onClick={() => setChatSearchOpen(!chatSearchOpen)}><Icon name="search" /></button>
          <button title="会话详情" onClick={() => setShowInfo(!showInfo)}>
            <Icon name="more" />
          </button>
        </div>
      </header>
      <ChatDetailPanel selected={selected} isGroup={isGroup} initialGroupMembers={initialGroupMembers} displayRemark={displayRemark} onRemarkChange={onRemarkChange} burnSetting={burnSetting} onBurnSettingChange={onBurnSettingChange} onOpenFiles={onOpenFiles} onClearHistory={() => { onUpdateMessages([]); onClearAttachments(); setHiddenSamples(Object.keys(sampleTexts)) }} onClose={() => setShowInfo(false)} onNotice={setNotice} visible={showInfo} />
      {chatSearchOpen && <div className="chat-search-panel"><Icon name="search" size={16} /><input autoFocus value={chatQuery} onChange={(event) => setChatQuery(event.target.value)} placeholder="搜索当前聊天" /><span>{chatQuery ? `${matchCount} 条结果` : "输入关键词"}</span><button onClick={() => { setChatSearchOpen(false); setChatQuery("") }} aria-label="关闭搜索"><Icon name="close" size={16} /></button></div>}
      {notice && <div className="chat-notice" role="status">{notice}<button onClick={() => setNotice("")}>知道了</button></div>}
      <div className="messages" ref={messagesRef}>
        <div className="date-divider">
          <span>今天 10:30</span>
        </div>
        {selected.id === 1 ? <>
        {!hiddenSamples.includes("sample-1") && <div className="message-row incoming">
          <Avatar label="林" color="sky" size="sm" />
          <div className="bubble">
            早上好！关于下午的产品评审，
            <br />
            你这边准备得怎么样了？
          </div>
          {messageControl("sample-1", "早上好！关于下午的产品评审，你这边准备得怎么样了？", false)}
        </div>}
        {!hiddenSamples.includes("sample-2") && <div className="message-row outgoing">
          {messageControl("sample-2", "刚刚拍的，入口在这边", true)}
          <div className="image-message" onClick={() => setMediaPreview(photos.street)} role="button" tabIndex={0} onKeyDown={(event) => { if (event.key === "Enter") setMediaPreview(photos.street) }}>
            <img src={photos.street} alt="街道随拍" />
            <span>刚刚拍的，入口在这边</span>
          </div>
          <Avatar label="安" color="blue" size="sm" />
        </div>}
        {!hiddenSamples.includes("sample-3") && <div className="message-row incoming">
          <Avatar label="林" color="sky" size="sm" />
          <button className="voice-message" onClick={() => setNotice("语音示例：8 秒 · 正在播放演示状态")}>
            <span className="voice-waves">
              <i />
              <i />
              <i />
              <i />
              <i />
            </span>
            <strong>8"</strong>
            <em />
          </button>
          {messageControl("sample-3", "[语音消息] 8秒", false)}
        </div>}
        {!hiddenSamples.includes("sample-4") && <div className="message-row incoming">
          <Avatar label="林" color="sky" size="sm" />
          <div className="video-message">
            <img src={photos.skyline} alt="城市夜景视频封面" />
            <button aria-label="播放视频" onClick={() => setMediaPreview(photos.skyline)}>
              <Icon name="play" size={25} />
            </button>
            <span>00:18</span>
          </div>
          {messageControl("sample-4", "[视频] 城市夜景", false)}
        </div>}
        {!hiddenSamples.includes("sample-5") && <div className="message-row outgoing">
          {messageControl("sample-5", "产品评审清单.pdf", true)}
          <div className="file-bubble">
            <div className="file-icon">PDF</div>
            <div>
              <strong>产品评审清单.pdf</strong>
              <span>2.4 MB</span>
            </div>
            <button onClick={() => setNotice("示例文件未连接服务器，正式版可另存为")}>↓</button>
          </div>
          <Avatar label="安" color="blue" size="sm" />
        </div>}
        {!hiddenSamples.includes("sample-6") && <div className="message-row incoming">
          <Avatar label="林" color="sky" size="sm" />
          <div className="bubble">好的，下午三点会议室见。</div>
          {messageControl("sample-6", "好的，下午三点会议室见。", false)}
        </div>}
        <div className="message-row outgoing"><div className="attachment-bubble failed"><Icon name="file" size={22} /><span><strong>设计稿预览.png</strong><small>发送失败 · 请重试</small></span><button onClick={() => setNotice("示例文件已失效，请重新选择本地文件")}>重试</button></div><Avatar label="安" color="blue" size="sm" /></div>
        </> : !hiddenSamples.includes("sample-other") && <div className="message-row incoming"><Avatar label={selected.avatar} color={selected.color} size="sm" /><div className="bubble">{selected.message}</div>{messageControl("sample-other", selected.message, false)}</div>}
        {sentMessages.map((text, i) => (
          <div className="message-row outgoing new-message" key={i}>
            {text !== "消息已撤回" && messageControl(`sent-${i}`, text, true, i)}
            <div className={`bubble ${text === "消息已撤回" ? "recalled" : ""}`}>{text}</div>
            <Avatar label="安" color="blue" size="sm" />
          </div>
        ))}
        {burnMessages.map((item) => {
          const remaining = item.readAt ? Math.max(0, Math.ceil((item.readAt + item.seconds * 1000 - Math.max(burnClock, item.readAt)) / 1000)) : null
          const destroyed = item.expired || remaining === 0
          return <div className="message-row outgoing new-message" key={item.id}><div className={`burn-message ${destroyed ? "destroyed" : ""}`}><strong>阅后即焚 · {item.seconds} 秒</strong><span>{destroyed ? "消息已销毁" : item.kind === "text" ? item.content : `[${item.kind === "image" ? "图片" : item.kind === "video" ? "视频" : "文件"}] ${item.content}`}</span><small>{destroyed ? "双方不可见（演示）" : remaining === null ? "等待对方阅读后开始倒计时" : `${remaining} 秒后销毁`}</small>{remaining === null && <button onClick={() => onBurnRead(item.id)}>模拟对方已读</button>}</div><Avatar label="安" color="blue" size="sm" /></div>
        })}
        {sentAttachments.map((file, index) => <div className="message-row outgoing new-message" key={`${file.name}-${index}`}><div className="attachment-bubble sent"><Icon name={file.kind} size={22} /><span><strong>{file.name}</strong><small>已发送 · {file.size}</small></span></div><Avatar label="安" color="blue" size="sm" /></div>)}
        {attachment && attachment.status !== "ready" && <div className="message-row outgoing new-message"><div className={`attachment-bubble ${attachment.status}`}><Icon name={attachment.kind} size={22} /><span><strong>{attachment.name}</strong><small>{attachment.status === "sending" ? `上传中 ${attachment.progress || 0}%` : attachment.error || "上传失败，请重试"}</small>{attachment.status === "sending" && <i className="upload-progress" style={{ width: `${attachment.progress || 0}%` }} />}</span>{attachment.status === "failed" && <button onClick={() => attachment.error?.includes("100 MB") ? chooseFile(attachment.kind) : sendAttachment()}>{attachment.error?.includes("100 MB") ? "重新选择" : "重试"}</button>}</div><Avatar label="安" color="blue" size="sm" /></div>}
      </div>
      {actionTarget && !forwarding && <div className="message-action-popover"><div className="popover-heading"><strong>消息操作</strong><button onClick={() => setActionTarget(null)} aria-label="关闭"><Icon name="close" size={16} /></button></div><p>{actionTarget.text}</p><div className="popover-actions"><button onClick={() => { void navigator.clipboard?.writeText(actionTarget.text); setNotice("内容已复制"); setActionTarget(null) }}>复制</button><button onClick={() => { setQuote(actionTarget.text); setActionTarget(null) }}>引用回复</button><button onClick={() => setForwarding(true)}>转发</button><button onClick={() => { onFavorite(actionTarget.text); setNotice("已添加到收藏"); setActionTarget(null) }}>收藏</button><button onClick={() => { setMultiMode(true); setMultiSelected([actionTarget.key]); setActionTarget(null) }}>多选</button>{actionTarget.mine && <button onClick={() => { deleteTarget(true); setNotice("消息已撤回") }}>撤回</button>}<button className="danger" onClick={() => deleteTarget()}>删除</button></div></div>}
      {multiMode && <div className="multi-toolbar"><span>已选 {multiSelected.length} 条消息</span><button disabled={!multiSelected.length} onClick={() => { setActionTarget({ key: "multi", text: multiText, mine: true }); setForwarding(true) }}>转发</button><button disabled={!multiSelected.length} onClick={deleteMulti}>删除</button><button onClick={() => { setMultiMode(false); setMultiSelected([]) }}>取消</button></div>}
      {forwarding && actionTarget && <div className="chat-forward-overlay"><div className="chat-forward-dialog"><div className="popover-heading"><strong>转发到会话</strong><button onClick={() => { setForwarding(false); setActionTarget(null) }} aria-label="关闭"><Icon name="close" size={16} /></button></div><p>{actionTarget.text}</p><div className="forward-options">{conversationOptions.map((item) => <button key={item.id} onClick={() => { onForward(actionTarget.text, item.id); setForwarding(false); setActionTarget(null); setMultiMode(false); setMultiSelected([]); setNotice(`已转发到 ${item.name}`) }}><Avatar label={item.avatar} color={item.color} size="sm" />{item.name}</button>)}</div></div></div>}
      {callType && <div className="chat-forward-overlay"><div className="call-dialog"><Avatar label={selected.avatar} color={selected.color} size="lg" /><strong>{selected.name}</strong><span>{callType === "audio" ? "语音通话" : "视频通话"} · 正在呼叫（演示）</span><div className="call-actions"><button onClick={() => setCallMuted(!callMuted)}>{callMuted ? "开启麦克风" : "静音"}</button>{callType === "video" && <button onClick={() => setCameraOff(!cameraOff)}>{cameraOff ? "开启摄像头" : "关闭摄像头"}</button>}<button className="hangup" onClick={() => setCallType(null)}>挂断</button></div></div></div>}
      {mediaPreview && <div className="chat-forward-overlay" onClick={() => setMediaPreview(null)}><div className="media-demo-dialog" onClick={(event) => event.stopPropagation()}><button onClick={() => setMediaPreview(null)} aria-label="关闭预览"><Icon name="close" size={18} /></button><img src={mediaPreview} alt="媒体预览" /><span>媒体预览 · 演示图片</span></div></div>}
      <form className="composer" onSubmit={(event) => { sendMessage(event, quote); setQuote("") }}>
        {quote && <div className="composer-quote"><span>回复：{quote}</span><button type="button" onClick={() => setQuote("")} aria-label="取消引用"><Icon name="close" size={15} /></button></div>}
        {attachment?.status === "ready" && <div className="attachment-preview">{attachment.previewUrl ? <img className="pending-image" src={attachment.previewUrl} alt="待发送图片" /> : <Icon name={attachment.kind} size={23} />}<span><strong>{attachment.name}</strong><small>{attachment.size} · 发送前请确认内容</small></span><button type="button" onClick={() => setAttachment(null)}>取消</button><button type="button" className="primary-action" onClick={sendAttachment}>发送</button><button type="button" className="simulate-failure" onClick={() => setAttachment({ ...attachment, status: "failed", error: "网络连接中断，请重试" })}>模拟失败</button></div>}
        <input ref={fileInput} className="visually-hidden" type="file" accept={fileType} onChange={(event) => { const file = event.target.files?.[0]; if (file) prepareFile(file); event.target.value = "" }} />
        <div className="composer-tools">
          <button type="button" title="表情" onClick={() => setMessage(`${message}😊`)}>
            <Icon name="smile" />
          </button>
          <button type="button" title="发送图片" onClick={() => chooseFile("image")}>
            <Icon name="image" />
          </button>
          <button type="button" title="发送视频" onClick={() => chooseFile("video")}>
            <Icon name="video" />
          </button>
          <button type="button" title="发送文件" onClick={() => chooseFile("file")}>
            <Icon name="file" />
          </button>
        </div>
        <div className="composer-input">
          <input
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            placeholder="输入消息，按 Enter 发送"
          />
          <button type="button" title="语音消息" onClick={() => setNotice("语音消息将在正式客户端接入")}>
            <Icon name="mic" />
          </button>
          <button className="send-button" aria-label="发送">
            <Icon name="send" size={18} />
          </button>
        </div>
      </form>
    </section>
  )
}

function AppShell({ onLogout }: { onLogout: () => void }) {
  const [activeNav, setActiveNav] = useState("chat")
  const [activeChat, setActiveChat] = useState(1)
  const [newConversations, setNewConversations] = useState<typeof conversations>([])
  const [conversationMeta, setConversationMeta] = useState<Record<number, { pinned?: boolean; mute?: boolean; unread?: number; removed?: boolean }>>({})
  const [conversationMenu, setConversationMenu] = useState<number | null>(null)
  const [showAddMenu, setShowAddMenu] = useState(false)
  const [pendingFriends, setPendingFriends] = useState<string[]>([])
  const [friendRemarks, setFriendRemarks] = useState<Record<string, string>>({})
  const [groupRemarks, setGroupRemarks] = useState<Record<number, string>>({})
  const [groupMembersById, setGroupMembersById] = useState<Record<number, string[]>>({})
  const [workspaceDialog, setWorkspaceDialog] = useState<"add-friend" | "new-chat" | "search" | "notifications" | "files" | null>(null)
  const [globalQuery, setGlobalQuery] = useState("")
  const [notifications, setNotifications] = useState(["林然 发来 2 条新消息", "产品设计组有 5 条未读消息", "苏晴发布了新动态"])
  const [customGroupIds, setCustomGroupIds] = useState<number[]>([])
  const [fileQuery, setFileQuery] = useState("")
  const [fileKind, setFileKind] = useState("全部")
  const [fileSort, setFileSort] = useState("最新")
  const [filePreview, setFilePreview] = useState<string | null>(null)
  const [filter, setFilter] = useState("全部")
  const [search, setSearch] = useState("")
  const [message, setMessage] = useState("")
  const [sentMessages, setSentMessages] = useState<Record<number, string[]>>({})
  const [sentAttachments, setSentAttachments] = useState<Record<number, SentAttachment[]>>({})
  const [burnSettings, setBurnSettings] = useState<Record<number, BurnSetting>>({})
  const [burnMessages, setBurnMessages] = useState<Record<number, BurnMessage[]>>({})
  const [savedMessages, setSavedMessages] = useState<string[]>([])
  const [momentPosts, setMomentPosts] = useState<MomentPost[]>(initialMomentPosts)
  const momentMediaUrls = useRef<string[]>([])
  useEffect(() => () => { momentMediaUrls.current.forEach((url) => URL.revokeObjectURL(url)) }, [])
  const [profile, setProfile] = useState(false)
  const profileData: DemoProfile = { nickname: "以安", pulseId: "yian_1024", signature: "保持好奇，认真生活。", location: "中国 · 上海", phone: "138 **** 6688" }
  const [settings, setSettings] = useState(false)
  const allConversations = [...newConversations, ...conversations]
    .filter((item) => !conversationMeta[item.id]?.removed)
    .map((item) => ({ ...item, unread: conversationMeta[item.id]?.unread ?? item.unread, pinned: !!conversationMeta[item.id]?.pinned, mute: !!conversationMeta[item.id]?.mute }))
    .sort((a, b) => Number(b.pinned) - Number(a.pinned))
  const unreadTotal = allConversations.reduce((sum, item) => sum + (item.mute ? 0 : Number(item.unread || 0)), 0)
  const selected =
    allConversations.find((item) => item.id === activeChat) || conversations[0]
  const filtered = allConversations.filter((item) =>
    (item.name.includes(search) || item.message.includes(search) || (friendRemarks[item.name] || "").includes(search) || (groupRemarks[item.id] || "").includes(search)) &&
    (filter === "全部" || filter === "未读" && !!item.unread || filter === "群聊" && ([2, 4, 7].includes(item.id) || customGroupIds.includes(item.id))),
  )
  const demoFiles = [
    ...Object.entries(sentAttachments).flatMap(([chatId, files]) => files.map((file) => ({ name: file.name, kind: file.kind === "image" ? "图片" : file.kind === "video" ? "视频" : "文档", size: file.size, from: allConversations.find((item) => item.id === Number(chatId))?.name || "会话", date: "刚刚" }))),
    { name: "产品评审清单.pdf", kind: "文档", size: "2.4 MB", from: "林然", date: "今天 10:30" },
    { name: "设计稿预览.png", kind: "图片", size: "1.9 MB", from: "林然", date: "今天 09:18" },
    { name: "产品演示.mp4", kind: "视频", size: "18.6 MB", from: "产品设计组", date: "昨天 16:45" },
    { name: "Q3 产品规划.pdf", kind: "文档", size: "4.8 MB", from: "文件传输助手", date: "周一 14:20" },
  ]
  const visibleFiles = demoFiles.filter((file) => (fileKind === "全部" || file.kind === fileKind) && `${file.name} ${file.from}`.includes(fileQuery)).sort((a, b) => fileSort === "文件名" ? a.name.localeCompare(b.name, "zh-CN") : fileSort === "大小" ? parseFloat(b.size) - parseFloat(a.size) : demoFiles.indexOf(a) - demoFiles.indexOf(b))

  function sendMessage(event: FormEvent, quote?: string) {
    event.preventDefault()
    if (!message.trim()) return
    const content = quote ? `引用「${quote}」\n${message.trim()}` : message.trim()
    const setting = burnSettings[activeChat]
    if (setting?.enabled) setBurnMessages((previous) => ({ ...previous, [activeChat]: [...(previous[activeChat] || []), { id: Date.now(), content, seconds: setting.seconds, kind: "text" }] }))
    else setSentMessages((previous) => ({ ...previous, [activeChat]: [...(previous[activeChat] || []), content] }))
    setMessage("")
  }

  function openChat(name: string, group = false, members?: string[]) {
    const found = allConversations.find((item) => item.name === name)
    if (found) setActiveChat(found.id)
    else {
      const created = { id: Date.now(), name, avatar: name.slice(0, 1), color: "sky", message: "开始聊天", time: "刚刚", unread: 0, online: false }
      setNewConversations([created, ...newConversations])
      setActiveChat(created.id)
      if (group) {
        setCustomGroupIds([...customGroupIds, created.id])
        if (members) setGroupMembersById((previous) => ({ ...previous, [created.id]: ["以安", ...members] }))
      }
    }
    setActiveNav("chat")
    setSearch("")
    setFilter("全部")
    setWorkspaceDialog(null)
  }

  function setChatMeta(id: number, patch: { pinned?: boolean; mute?: boolean; unread?: number; removed?: boolean }) {
    setConversationMeta((previous) => ({ ...previous, [id]: { ...previous[id], ...patch } }))
  }

  function selectChat(id: number) {
    setActiveChat(id)
    setChatMeta(id, { unread: 0 })
    setConversationMenu(null)
  }

  function runConversationAction(id: number, action: "pin" | "mute" | "read" | "remove") {
    const item = allConversations.find((conversation) => conversation.id === id)
    if (!item) return
    if (action === "pin") setChatMeta(id, { pinned: !item.pinned })
    if (action === "mute") setChatMeta(id, { mute: !item.mute })
    if (action === "read") setChatMeta(id, { unread: item.unread ? 0 : 1 })
    if (action === "remove") {
      setChatMeta(id, { removed: true })
      if (activeChat === id) setActiveChat(allConversations.find((conversation) => conversation.id !== id)?.id || 1)
    }
    setConversationMenu(null)
  }

  return (
    <main className="desktop">
      <section className="app-window">
        <aside className="nav-rail">
          <button className="profile-trigger" onClick={() => setProfile(true)} title="我的资料">{profileData.avatarUrl ? <img className="rail-avatar-image" src={profileData.avatarUrl} alt="我的头像" /> : <Avatar label={profileData.nickname.slice(-1)} color="blue" size="md" online />}</button>
          <nav aria-label="主导航">
            {([['chat', '消息', 'chat'], ['contacts', '联系人', 'contacts'], ['bookmark', '收藏', 'bookmark'], ['moments', '朋友圈', 'moments']] as const).map(([key, label, icon]) => <button key={key} title={label} aria-label={label} className={activeNav === key ? "active" : ""} onClick={() => setActiveNav(key)}><Icon name={icon} size={21} />{key === "chat" && unreadTotal > 0 && <span className="nav-badge">{unreadTotal}</span>}</button>)}
          </nav>
          <button className="rail-settings" onClick={() => setSettings(true)} title="设置" aria-label="设置"><Icon name="settings" size={21} /></button>
        </aside>
        <div className="app-body">

        {activeNav === "chat" && (
          <aside className="conversation-pane">
            <header className="list-header">
              <div>
                <span>消息</span>
                <small>{unreadTotal}</small>
              </div>
              <button title="添加" aria-label="添加" aria-expanded={showAddMenu} onClick={() => setShowAddMenu(!showAddMenu)}>
                <span className="list-add-icon" aria-hidden="true">＋</span>
              </button>
              {showAddMenu && <div className="message-add-menu" role="menu"><button onClick={() => { setShowAddMenu(false); setWorkspaceDialog("add-friend") }}><span className="add-menu-icon"><Icon name="contacts" size={19} /></span><strong>添加好友</strong><small>通过昵称或 ID</small></button><button onClick={() => { setShowAddMenu(false); setWorkspaceDialog("new-chat") }}><span className="add-menu-icon group"><Icon name="chat" size={19} /></span><strong>创建群聊</strong><small>邀请好友加入</small></button></div>}
            </header>
            <div className="search-box">
              <Icon name="search" size={17} />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="搜索"
              />
            </div>
            <div className="filter-row">
              {["全部", "未读", "群聊"].map((item) => <button key={item} className={filter === item ? "active" : ""} onClick={() => setFilter(item)}>{item}</button>)}
            </div>
            <div className="list-quick-actions"><button onClick={() => setWorkspaceDialog("search")}><Icon name="search" size={15} /> 全局搜索</button><button onClick={() => setWorkspaceDialog("files")}><Icon name="file" size={15} /> 文件</button><button onClick={() => setWorkspaceDialog("notifications")}><Icon name="bell" size={15} /> 通知{notifications.length > 0 && <b>{notifications.length}</b>}</button></div>
            <div className="conversation-list">
              {filtered.length === 0 && <div className="empty-state">没有找到符合条件的会话</div>}
              {filtered.map((item) => (
                <div className="conversation-wrap" key={item.id}>
                <button
                  key={item.id}
                  className={`conversation ${
                    activeChat === item.id ? "active" : ""
                  }`}
                  onClick={() => selectChat(item.id)}
                  onContextMenu={(event) => { event.preventDefault(); setConversationMenu(item.id) }}
                >
                  <Avatar
                    label={item.avatar}
                    color={item.color}
                    online={item.online}
                  />
                  <span className="conversation-copy">
                    <span className="conversation-top">
                      <strong>{item.pinned && <span className="conversation-pin-symbol">◆ </span>}{([2, 4, 7].includes(item.id) || customGroupIds.includes(item.id) ? groupRemarks[item.id] : friendRemarks[item.name]) || item.name}{item.mute && <span className="conversation-muted-symbol"> · 免打扰</span>}</strong>
                      <time>{item.time}</time>
                    </span>
                    <span className="conversation-bottom">
                      <em>{item.message}</em>
                      {(item.unread || 0) > 0 && <b>{item.unread}</b>}
                    </span>
                  </span>
                </button>
                <button className="conversation-more" title={`${item.name}的操作`} onClick={() => setConversationMenu(conversationMenu === item.id ? null : item.id)}><Icon name="more" size={16} /></button>
                {conversationMenu === item.id && <div className="prototype-context-menu" role="menu"><button onClick={() => runConversationAction(item.id, "pin")}>{item.pinned ? "取消置顶" : "置顶"}</button><button onClick={() => runConversationAction(item.id, "mute")}>{item.mute ? "关闭免打扰" : "消息免打扰"}</button><button onClick={() => runConversationAction(item.id, "read")}>{item.unread ? "标记已读" : "标记未读"}</button><button className="danger" onClick={() => runConversationAction(item.id, "remove")}>删除会话</button></div>}
                </div>
              ))}
            </div>
          </aside>
        )}
        {activeNav === "chat" && (
          <ChatView
            key={activeChat}
            selected={selected}
            message={message}
            setMessage={setMessage}
            sentMessages={sentMessages[activeChat] || []}
            sentAttachments={sentAttachments[activeChat] || []}
            onAttachmentSent={(file) => { const setting = burnSettings[activeChat]; if (setting?.enabled) setBurnMessages((previous) => ({ ...previous, [activeChat]: [...(previous[activeChat] || []), { id: Date.now(), content: file.name, seconds: setting.seconds, kind: file.kind }] })); else setSentAttachments((previous) => ({ ...previous, [activeChat]: [...(previous[activeChat] || []), file] })) }}
            burnSetting={burnSettings[activeChat] || { enabled: false, seconds: 15 }}
            burnMessages={burnMessages[activeChat] || []}
            onBurnSettingChange={(setting) => setBurnSettings((previous) => ({ ...previous, [activeChat]: setting }))}
            onBurnRead={(messageId) => { const chatId = activeChat; const item = burnMessages[chatId]?.find((entry) => entry.id === messageId); if (!item || item.readAt) return; setBurnMessages((previous) => ({ ...previous, [chatId]: (previous[chatId] || []).map((entry) => entry.id === messageId ? { ...entry, readAt: Date.now() } : entry) })); window.setTimeout(() => setBurnMessages((previous) => ({ ...previous, [chatId]: (previous[chatId] || []).map((entry) => entry.id === messageId ? { ...entry, content: "", expired: true } : entry) })), item.seconds * 1000) }}
            sendMessage={sendMessage}
            isGroup={[2, 4, 7].includes(selected.id) || customGroupIds.includes(selected.id)}
            onUpdateMessages={(messages) => setSentMessages({ ...sentMessages, [activeChat]: messages })}
            onForward={(text, targetId) => setSentMessages((previous) => ({ ...previous, [targetId]: [...(previous[targetId] || []), `转发：${text}`] }))}
            onFavorite={(text) => setSavedMessages((previous) => previous.includes(text) ? previous : [text, ...previous])}
            conversationOptions={allConversations}
            onOpenFiles={() => setWorkspaceDialog("files")}
            onClearAttachments={() => setSentAttachments((previous) => ({ ...previous, [activeChat]: [] }))}
            initialGroupMembers={groupMembersById[activeChat]}
            displayRemark={([2, 4, 7].includes(selected.id) || customGroupIds.includes(selected.id) ? groupRemarks[selected.id] : friendRemarks[selected.name]) || ""}
            onRemarkChange={(value) => { if ([2, 4, 7].includes(selected.id) || customGroupIds.includes(selected.id)) setGroupRemarks((previous) => ({ ...previous, [selected.id]: value })); else setFriendRemarks((previous) => ({ ...previous, [selected.name]: value })) }}
          />
        )}
        {activeNav === "contacts" && <ContactsView onChat={openChat} customGroups={newConversations.filter((item) => customGroupIds.includes(item.id)).map((item) => item.name)} pendingFriends={pendingFriends} onSendFriendRequest={(name) => setPendingFriends((current) => current.includes(name) ? current : [...current, name])} friendRemarks={friendRemarks} onFriendRemarkChange={(name, value) => setFriendRemarks((previous) => ({ ...previous, [name]: value }))} />}
        {activeNav === "bookmark" && <FavoritesView savedMessages={savedMessages} onRemoveSaved={(text) => setSavedMessages((items) => items.filter((item) => item !== text))} onForwardMessage={(text, targetId) => setSentMessages((previous) => ({ ...previous, [targetId]: [...(previous[targetId] || []), `转发收藏：${text}`] }))} conversationOptions={allConversations} />}
        {activeNav === "moments" && <MomentsView posts={momentPosts} setPosts={setMomentPosts} onMediaCreated={(url) => momentMediaUrls.current.push(url)} />}
        </div>
      </section>
      {workspaceDialog === "new-chat" && <CreateGroupDialog onClose={() => setWorkspaceDialog(null)} onCreate={(name, members) => openChat(name, true, members)} />}
      {workspaceDialog === "add-friend" && <AddFriendDialog onClose={() => setWorkspaceDialog(null)} onSend={(name) => setPendingFriends((current) => current.includes(name) ? current : [...current, name])} />}
      {workspaceDialog && workspaceDialog !== "new-chat" && workspaceDialog !== "add-friend" && <div className="overlay settings-overlay" onMouseDown={() => setWorkspaceDialog(null)}><section className={`workspace-dialog ${workspaceDialog === "files" ? "wide" : ""}`} role="dialog" aria-modal="true" aria-label={{ search: "全局搜索", notifications: "通知", files: "文件管理" }[workspaceDialog]} onMouseDown={(event) => event.stopPropagation()}>
        <header className="workspace-dialog-header"><div><strong>{{ search: "全局搜索", notifications: "通知", files: "文件管理" }[workspaceDialog]}</strong><small>{workspaceDialog === "files" ? "从聊天中查找收到和发送的文件" : "Pulse 桌面端 · 交互原型"}</small></div><button onClick={() => setWorkspaceDialog(null)} aria-label="关闭"><Icon name="close" size={19} /></button></header>
        {workspaceDialog === "search" && <div className="workspace-dialog-body"><div className="dialog-search"><Icon name="search" size={18} /><input autoFocus value={globalQuery} onChange={(event) => setGlobalQuery(event.target.value)} placeholder="搜索联系人、群聊、聊天记录" /></div><p className="dialog-section-label">{globalQuery ? "搜索结果" : "最近会话"}</p><div className="dialog-choice-list">{allConversations.filter((item) => !globalQuery || `${item.name} ${item.message} ${(sentMessages[item.id] || []).join(" ")}`.includes(globalQuery)).map((item) => <button key={item.id} onClick={() => { selectChat(item.id); setActiveNav("chat"); setWorkspaceDialog(null) }}><Avatar label={item.avatar} color={item.color} size="sm" /><span><strong>{item.name}</strong><small>{item.message}</small></span><Icon name="chevron" size={16} /></button>)}{globalQuery && !allConversations.some((item) => `${item.name} ${item.message} ${(sentMessages[item.id] || []).join(" ")}`.includes(globalQuery)) && <div className="empty-state">没有找到匹配内容</div>}</div></div>}
        {workspaceDialog === "notifications" && <div className="workspace-dialog-body"><div className="dialog-footer"><span>{notifications.length} 条未处理通知</span><button onClick={() => setNotifications([])}>全部已读</button></div><div className="dialog-choice-list">{notifications.map((item, index) => <button key={item} onClick={() => { if (item.includes("产品设计组")) selectChat(2); else if (item.includes("林然")) selectChat(1); else setActiveNav("moments"); setNotifications(notifications.filter((_, current) => current !== index)); setWorkspaceDialog(null) }}><span className="notification-dot" /><span>{item}<small>点击查看</small></span><Icon name="chevron" size={16} /></button>)}{notifications.length === 0 && <div className="empty-state">通知已全部处理</div>}</div></div>}
        {workspaceDialog === "files" && <div className="workspace-dialog-body"><div className="file-toolbar"><div className="dialog-search"><Icon name="search" size={17} /><input value={fileQuery} onChange={(event) => setFileQuery(event.target.value)} placeholder="搜索文件名或发送者" /></div><select value={fileSort} onChange={(event) => setFileSort(event.target.value)} aria-label="文件排序"><option>最新</option><option>文件名</option><option>大小</option></select></div><div className="dialog-tabs">{["全部", "文档", "图片", "视频"].map((kind) => <button key={kind} className={fileKind === kind ? "active" : ""} onClick={() => setFileKind(kind)}>{kind}</button>)}</div><div className="dialog-choice-list file-dialog-list">{visibleFiles.map((file) => <div className="file-dialog-row" key={file.name}><span className="file-dialog-icon"><Icon name={file.kind === "图片" ? "image" : file.kind === "视频" ? "video" : "file"} size={20} /></span><span><strong>{file.name}</strong><small>{file.size} · 来自 {file.from} · {file.date}</small></span><button onClick={() => setFilePreview(file.name)}>预览</button><button onClick={() => openChat(file.from)}>定位会话</button></div>)}{visibleFiles.length === 0 && <div className="empty-state">没有找到文件</div>}</div></div>}
      </section></div>}
      {filePreview && <div className="file-preview-overlay" onMouseDown={() => setFilePreview(null)}><div className="file-preview-dialog" onMouseDown={(event) => event.stopPropagation()}><button className="detail-close" onClick={() => setFilePreview(null)} aria-label="关闭"><Icon name="close" size={18} /></button><div className="file-preview-icon"><Icon name="file" size={32} /></div><h2>{filePreview}</h2><p>这是文件预览原型。正式版将加载真实文件及下载状态。</p><button className="primary-action" onClick={() => setFilePreview(null)}>完成</button></div></div>}
      {profile && (
        <ProfilePanel
          profile={profileData}
          onClose={() => setProfile(false)}
          onSettings={() => {
            setProfile(false)
            setSettings(true)
          }}
        />
      )}
      {settings && (
        <SettingsPanel onClose={() => setSettings(false)} onLogout={onLogout} />
      )}
    </main>
  )
}

export default function App() {
  const [loggedIn, setLoggedIn] = useState(false)
  return loggedIn ? (
    <AppShell onLogout={() => setLoggedIn(false)} />
  ) : (
    <Login onLogin={() => setLoggedIn(true)} />
  )
}
