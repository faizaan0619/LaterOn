import AppIntents
import Foundation

/// iOS App Intent & Siri Shortcut for quick voice reminder capture.
/// Example: "Hey Siri, capture a reminder in LaterOn"
@available(iOS 16.0, *)
struct CaptureReminderIntent: AppIntent {
    static var title: LocalizedStringResource = "Capture a LaterOn Reminder"
    static var description = IntentDescription("Opens LaterOn directly into voice reminder capture.")
    static var openAppWhenRun: Bool = true

    @Parameter(title: "Reminder text (optional)")
    var note: String?

    @MainActor
    func perform() async throws -> some IntentResult & OpensIntent {
        // Passes optional text or opens straight to the microphone capture screen
        let query = note.flatMap { $0.addingPercentEncoding(withAllowedCharacters: .urlQueryAllowed) }
        let urlString = query != nil
            ? "lateron://capture?text=\(query!)"
            : "lateron://capture?voice=true"
        if let url = URL(string: urlString) {
            return .result(opensIntent: OpenURLIntent(url))
        }
        return .result()
    }
}

@available(iOS 16.0, *)
struct LaterOnShortcuts: AppShortcutsProvider {
    static var appShortcuts: [AppShortcut] {
        AppShortcut(
            intent: CaptureReminderIntent(),
            phrases: [
                "Capture a reminder in \(.applicationName)",
                "Remind me with \(.applicationName)",
                "Open voice capture in \(.applicationName)"
            ],
            shortTitle: "Capture Reminder",
            systemImageName: "mic.fill"
        )
    }
}
