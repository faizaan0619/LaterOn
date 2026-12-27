import WidgetKit
import SwiftUI

/// LaterOn Home Screen & Lock Screen Widget (iOS WidgetKit).
/// Respects iOS sandboxing: tapping launches `lateron://capture?voice=true`
/// directly into the voice capture screen rather than attempting direct
/// microphone recording inside a widget extension.
struct LaterOnEntry: TimelineEntry {
    let date: Date
}

struct LaterOnProvider: TimelineProvider {
    func placeholder(in context: Context) -> LaterOnEntry {
        LaterOnEntry(date: Date())
    }

    func getSnapshot(in context: Context, completion: @escaping (LaterOnEntry) -> Void) {
        completion(LaterOnEntry(date: Date()))
    }

    func getTimeline(in context: Context, completion: @escaping (Timeline<LaterOnEntry>) -> Void) {
        let entry = LaterOnEntry(date: Date())
        let timeline = Timeline(entries: [entry], policy: .never)
        completion(timeline)
    }
}

struct LaterOnWidgetView: View {
    @Environment(\.widgetFamily) var family
    var entry: LaterOnProvider.Entry

    private let captureURL = URL(string: "lateron://capture?voice=true")!

    var body: some View {
        Group {
            switch family {
            case .accessoryCircular:
                ZStack {
                    AccessoryWidgetBackground()
                    Image(systemName: "mic.fill")
                        .font(.system(size: 20, weight: .semibold))
                }
            case .accessoryRectangular:
                HStack(spacing: 8) {
                    Image(systemName: "mic.fill")
                    VStack(alignment: .leading, spacing: 1) {
                        Text("LaterOn").font(.caption).bold()
                        Text("Capture reminder").font(.caption2).opacity(0.8)
                    }
                }
            default:
                VStack(alignment: .leading, spacing: 10) {
                    HStack {
                        Image(systemName: "mic.fill")
                            .foregroundColor(.white)
                            .padding(10)
                            .background(Circle().fill(Color.white.opacity(0.22)))
                        Spacer()
                    }
                    Spacer()
                    Text("LaterOn")
                        .font(.headline)
                        .foregroundColor(.white)
                    Text("Tap to speak a reminder")
                        .font(.caption)
                        .foregroundColor(.white.opacity(0.85))
                }
                .padding()
                .containerBackground(
                    LinearGradient(
                        colors: [Color(red: 0.36, green: 0.48, blue: 1.0), Color(red: 0.24, green: 0.35, blue: 0.88)],
                        startPoint: .topLeading,
                        endPoint: .bottomTrailing
                    ),
                    for: .widget
                )
            }
        }
        .widgetURL(captureURL)
    }
}

@main
struct LaterOnWidget: Widget {
    let kind: String = "LaterOnQuickCaptureWidget"

    var body: some WidgetConfiguration {
        StaticConfiguration(kind: kind, provider: LaterOnProvider()) { entry in
            LaterOnWidgetView(entry: entry)
        }
        .configurationDisplayName("LaterOn Quick Capture")
        .description("Capture a voice or text reminder in one tap.")
        .supportedFamilies([.systemSmall, .systemMedium, .accessoryCircular, .accessoryRectangular])
    }
}
