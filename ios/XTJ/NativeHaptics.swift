import UIKit

enum NativeHaptics {
    private static let selection = UISelectionFeedbackGenerator()
    private static let medium = UIImpactFeedbackGenerator(style: .medium)
    private static let heavy = UIImpactFeedbackGenerator(style: .heavy)
    private static let notice = UINotificationFeedbackGenerator()

    static func play(kind: String, milestone: Bool) {
        switch kind {
        case "success":
            notice.prepare()
            notice.notificationOccurred(.success)
        case "impact":
            let generator = milestone ? heavy : medium
            generator.prepare()
            generator.impactOccurred()
        default:
            if milestone {
                medium.prepare()
                medium.impactOccurred()
            } else {
                selection.prepare()
                selection.selectionChanged()
            }
        }
    }
}
