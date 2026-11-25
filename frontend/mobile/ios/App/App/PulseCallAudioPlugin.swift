import AVFoundation
import Capacitor

@objc(PulseCallAudioPlugin)
final class PulseCallAudioPlugin: CAPPlugin, CAPBridgedPlugin {
    let identifier = "PulseCallAudioPlugin"
    let jsName = "PulseCallAudio"
    let pluginMethods: [CAPPluginMethod] = ["setRoute", "getState", "endCall", "playRingback", "stopRingback"].map {
        CAPPluginMethod(name: $0, returnType: CAPPluginReturnPromise)
    }
    private let session = AVAudioSession.sharedInstance()
    private var saved: (AVAudioSession.Category, AVAudioSession.Mode, AVAudioSession.CategoryOptions)?
    private var speaker = false
    private var player: AVAudioPlayer?
    private var routeObserver: NSObjectProtocol?

    override func load() {
        routeObserver = NotificationCenter.default.addObserver(forName: AVAudioSession.routeChangeNotification,
            object: session, queue: .main) { [weak self] notification in
            guard let self, self.saved != nil,
                  let reason = notification.userInfo?[AVAudioSessionRouteChangeReasonKey] as? UInt,
                  reason == AVAudioSession.RouteChangeReason.categoryChange.rawValue
                    || reason == AVAudioSession.RouteChangeReason.routeConfigurationChange.rawValue else { return }
            try? self.route()
        }
    }
    deinit { if let routeObserver { NotificationCenter.default.removeObserver(routeObserver) } }

    private func route() throws {
        let mode: AVAudioSession.Mode = speaker ? .videoChat : .voiceChat
        let options: AVAudioSession.CategoryOptions = speaker ? [.defaultToSpeaker, .allowBluetoothHFP] : [.allowBluetoothHFP]
        if session.category != .playAndRecord || session.mode != mode || session.categoryOptions.contains(.defaultToSpeaker) != speaker {
            try session.setCategory(.playAndRecord, mode: mode, options: options)
        }
        try session.setActive(true)
        let output = session.currentRoute.outputs.first?.portType
        if speaker && output != .builtInSpeaker {
            try session.overrideOutputAudioPort(.speaker)
        } else if !speaker && output == .builtInSpeaker {
            try session.overrideOutputAudioPort(.none)
        }
    }
    private func state() -> [String: Any] {
        ["active": saved != nil, "requestedSpeaker": speaker, "speakerOn": session.currentRoute.outputs.contains { $0.portType == .builtInSpeaker }]
    }
    @objc func setRoute(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            if self.saved == nil { self.saved = (self.session.category, self.session.mode, self.session.categoryOptions) }
            self.speaker = call.getBool("speaker") ?? false
            do { try self.route(); call.resolve(self.state()) } catch { call.reject(error.localizedDescription) }
        }
    }
    @objc func getState(_ call: CAPPluginCall) {
        DispatchQueue.main.async { call.resolve(self.state()) }
    }
    @objc func playRingback(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            guard self.saved != nil, let uri = call.getString("uri"), let url = URL(string: uri), url.isFileURL,
                  let cache = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask).first,
                  url.resolvingSymlinksInPath().deletingLastPathComponent().standardizedFileURL.path ==
                    cache.appendingPathComponent("call-ringback").resolvingSymlinksInPath().standardizedFileURL.path
            else { call.reject("Invalid call audio file or route"); return }
            do {
                try self.route()
                let player = try AVAudioPlayer(contentsOf: url)
                self.player?.stop()
                self.player = player
                player.numberOfLoops = -1
                if player.play() { call.resolve() } else { call.reject("Unable to play ringback") }
            } catch { call.reject(error.localizedDescription) }
        }
    }
    @objc func stopRingback(_ call: CAPPluginCall) {
        DispatchQueue.main.async { self.player?.stop(); self.player = nil; call.resolve() }
    }
    @objc func endCall(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            self.player?.stop()
            self.player = nil
            if let saved = self.saved {
                self.saved = nil
                do {
                    if self.session.category == .playAndRecord { try self.session.overrideOutputAudioPort(.none) }
                    try self.session.setActive(false, options: .notifyOthersOnDeactivation)
                    try self.session.setCategory(saved.0, mode: saved.1, options: saved.2)
                } catch { call.reject(error.localizedDescription); return }
            }
            call.resolve(self.state())
        }
    }
}
