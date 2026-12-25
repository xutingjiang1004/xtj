import UIKit

enum NativeHaptics {
    static func play(kind: String, milestone: Bool) {
        switch kind {
        case "success":
            UINotificationFeedbackGenerator().notificationOccurred(.success)
        case "impact":
            UIImpactFeedbackGenerator(style: milestone ? .heavy : .medium).impactOccurred()
        default:
            UISelectionFeedbackGenerator().selectionChanged()
        }
    }
}
