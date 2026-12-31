import SwiftUI
import UIKit
import WebKit

struct ComposerGlassRect: Equatable {
    var left: CGFloat = 0
    var top: CGFloat = 0
    var width: CGFloat = 0
    var height: CGFloat = 0

    var frame: CGRect { CGRect(x: left, y: top, width: width, height: height) }
    var isValid: Bool { width > 8 && height > 8 }

    init() {}

    init(body: [String: Any]?) {
        left = CGFloat((body?["left"] as? NSNumber)?.doubleValue ?? 0)
        top = CGFloat((body?["top"] as? NSNumber)?.doubleValue ?? 0)
        width = CGFloat((body?["width"] as? NSNumber)?.doubleValue ?? 0)
        height = CGFloat((body?["height"] as? NSNumber)?.doubleValue ?? 0)
    }
}

struct ComposerGlassState: Equatable {
    var visible = false
    var plus = ComposerGlassRect()
    var field = ComposerGlassRect()

    init() {}

    init(body: [String: Any]?) {
        visible = (body?["visible"] as? Bool) ?? false
        plus = ComposerGlassRect(body: body?["plus"] as? [String: Any])
        field = ComposerGlassRect(body: body?["field"] as? [String: Any])
    }
}

struct NativeComposerGlass: UIViewRepresentable {
    @ObservedObject var model: SiteWebViewModel

    func makeUIView(context: Context) -> ComposerGlassHostView {
        ComposerGlassHostView()
    }

    func updateUIView(_ view: ComposerGlassHostView, context: Context) {
        view.apply(model.composerGlass, webView: model.webView)
    }
}

final class ComposerGlassHostView: UIView {
    private let backdrop = UIImageView()
    private let plusGlass = UIVisualEffectView(effect: nil)
    private let fieldGlass = UIVisualEffectView(effect: nil)
    private var lastSnapshotAt: CFTimeInterval = 0

    override init(frame: CGRect) {
        super.init(frame: frame)
        isUserInteractionEnabled = false
        backgroundColor = .clear
        isOpaque = false
        backdrop.contentMode = .scaleToFill
        backdrop.clipsToBounds = true
        addSubview(backdrop)
        configure(plusGlass, circular: true)
        configure(fieldGlass, circular: false)
        addSubview(plusGlass)
        addSubview(fieldGlass)
    }

    required init?(coder: NSCoder) { nil }

    private func configure(_ glass: UIVisualEffectView, circular: Bool) {
        let effect = UIGlassEffect(style: .regular)
        effect.isInteractive = true
        glass.effect = effect
        glass.clipsToBounds = true
        glass.cornerConfiguration = circular ? .capsule() : .capsule()
        glass.isHidden = true
    }

    func apply(_ state: ComposerGlassState, webView: WKWebView?) {
        let show = state.visible && (state.plus.isValid || state.field.isValid)
        isHidden = !show
        plusGlass.isHidden = !(show && state.plus.isValid)
        fieldGlass.isHidden = !(show && state.field.isValid)
        plusGlass.frame = state.plus.frame
        fieldGlass.frame = state.field.frame
        plusGlass.cornerConfiguration = .capsule()
        fieldGlass.cornerConfiguration = .capsule()
        backdrop.isHidden = true
        _ = webView
    }
}
