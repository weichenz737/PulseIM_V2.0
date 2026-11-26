import UIKit
import Capacitor
import UserNotifications

@main
class AppDelegate: UIResponder, UIApplicationDelegate {
    func application(_ application: UIApplication, didRegisterForRemoteNotificationsWithDeviceToken deviceToken: Data) {
        let token = deviceToken.map { String(format: "%02x", $0) }.joined()
        NotificationCenter.default.post(name: .init("pulseAPNsRegistered"), object: nil, userInfo: ["value": token])
    }
    func application(_ application: UIApplication, didFailToRegisterForRemoteNotificationsWithError error: Error) {
        NotificationCenter.default.post(name: .init("pulseAPNsFailed"), object: nil)
    }
}

@objc(PulseBridgeViewController)
class PulseBridgeViewController: CAPBridgeViewController {
    override func capacitorDidLoad() {
        bridge?.registerPluginInstance(PulseNotificationsPlugin())
        bridge?.registerPluginInstance(PulseCallAudioPlugin())
    }

    override func viewDidAppear(_ animated: Bool) {
        super.viewDidAppear(animated)
        // Native keyboard resizing shrinks the root WKWebView. The rounded
        // keyboard exposes its window, which otherwise falls back to black.
        view.window?.backgroundColor = webView?.backgroundColor ?? .systemBackground
    }
}

@objc(PulseNotificationsPlugin)
class PulseNotificationsPlugin: CAPPlugin, CAPBridgedPlugin {
    let identifier = "PulseNotificationsPlugin"
    let jsName = "PulseNotifications"
    let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "register", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "postCall", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "setBadge", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "notificationStatus", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "openSettings", returnType: CAPPluginReturnPromise)
    ]
    private var observers: [NSObjectProtocol] = []
    override func load() {
        observers.append(NotificationCenter.default.addObserver(forName: .init("pulseAPNsRegistered"), object: nil, queue: .main) { [weak self] note in
            #if DEBUG
            let sandbox = true
            #else
            let sandbox = false
            #endif
            self?.notifyListeners("registration", data: ["value": note.userInfo?["value"] as? String ?? "", "sandbox": sandbox], retainUntilConsumed: true)
        })
        observers.append(NotificationCenter.default.addObserver(forName: .init("pulseAPNsFailed"), object: nil, queue: .main) { [weak self] _ in
            self?.notifyListeners("registrationError", data: ["message": "APNs registration failed; check signing and Push Notifications capability"])
        })
    }
    deinit { observers.forEach { NotificationCenter.default.removeObserver($0) } }
    @objc func register(_ call: CAPPluginCall) {
        UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .badge, .sound]) { granted, error in
            guard granted else { call.reject("通知权限未开启"); return }
            DispatchQueue.main.async { UIApplication.shared.registerForRemoteNotifications(); call.resolve() }
        }
    }
    @objc func postCall(_ call: CAPPluginCall) {
        guard let id = call.getInt("id") else { call.reject("Missing call notification ID"); return }
        let content = UNMutableNotificationContent()
        content.title = call.getString("title") ?? "Pulse"
        content.body = call.getString("body") ?? ""
        content.sound = .default
        if call.getBool("incoming") == true, let key = call.getString("ringtoneKey"),
           key.count == 64, key.allSatisfy({ "0123456789abcdef".contains($0) }),
           let library = FileManager.default.urls(for: .libraryDirectory, in: .userDomainMask).first {
            let name = "pulse-\(key).wav"
            if FileManager.default.fileExists(atPath: library.appendingPathComponent("Sounds").appendingPathComponent(name).path) {
                content.sound = UNNotificationSound(named: UNNotificationSoundName(rawValue: name))
            }
        }
        content.categoryIdentifier = call.getString("actionTypeId") ?? ""
        content.userInfo = ["cap_extra": call.getObject("extra") ?? [:]]
        let request = UNNotificationRequest(identifier: String(id), content: content, trigger: nil)
        UNUserNotificationCenter.current().add(request) { error in
            if let error { call.reject(error.localizedDescription) } else { call.resolve() }
        }
    }
    @objc func notificationStatus(_ call: CAPPluginCall) {
        UNUserNotificationCenter.current().getNotificationSettings { settings in
            call.resolve(["enabled": settings.authorizationStatus == .authorized || settings.authorizationStatus == .provisional])
        }
    }
    @objc func openSettings(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            guard let url = URL(string: UIApplication.openSettingsURLString) else { call.reject("无法打开设置"); return }
            UIApplication.shared.open(url, options: [:]) { _ in call.resolve() }
        }
    }
    @objc func setBadge(_ call: CAPPluginCall) {
        let count = max(0, call.getInt("count") ?? 0)
        DispatchQueue.main.async {
            if #available(iOS 16.0, *) {
                UNUserNotificationCenter.current().setBadgeCount(count) { error in
                    if let error = error { call.reject(error.localizedDescription) } else { call.resolve() }
                }
            } else { UIApplication.shared.applicationIconBadgeNumber = count; call.resolve() }
        }
    }
}

class SceneDelegate: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?

    func scene(
        _ scene: UIScene,
        willConnectTo session: UISceneSession,
        options connectionOptions: UIScene.ConnectionOptions
    ) {
        // Supply a backdrop before the bridge's first appearance as well.
        window?.backgroundColor = .systemBackground
        self.scene(scene, openURLContexts: connectionOptions.urlContexts)
        for activity in connectionOptions.userActivities {
            self.scene(scene, continue: activity)
        }
    }

    func scene(_ scene: UIScene, openURLContexts contexts: Set<UIOpenURLContext>) {
        for context in contexts {
            var options: [UIApplication.OpenURLOptionsKey: Any] = [
                .openInPlace: context.options.openInPlace
            ]
            options[.sourceApplication] = context.options.sourceApplication
            options[.annotation] = context.options.annotation
            _ = ApplicationDelegateProxy.shared.application(
                UIApplication.shared, open: context.url, options: options
            )
        }
    }

    func scene(_ scene: UIScene, continue userActivity: NSUserActivity) {
        _ = ApplicationDelegateProxy.shared.application(
            UIApplication.shared, continue: userActivity, restorationHandler: { _ in }
        )
    }
}
