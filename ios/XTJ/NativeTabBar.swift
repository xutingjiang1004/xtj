import SwiftUI
import UIKit

struct NativeTabBar: View {
    let selected: String
    let dark: Bool
    let collapsed: Bool
    let onSelect: (String) -> Void

    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @State private var dragX: CGFloat?
    @State private var tabWidth: CGFloat = 64
    @State private var barWidth: CGFloat = 320
    @State private var stretch: CGFloat = 1
    @State private var stretchPulse = 0

    private let tabs: [(id: String, title: String, icon: DockIconKind, showsLabel: Bool)] = [
        ("posts", "帖子", .posts, true),
        ("chat", "聊天", .chat, true),
        ("ai-chat", "小猫AI", .aiChat, true),
        ("ai", "照片墙", .photoWall, false),
        ("profile", "我的", .profile, true)
    ]

    var body: some View {
        GeometryReader { geo in
            let width = max(geo.size.width, 1)
            let slot = width / CGFloat(tabs.count)
            let capsuleWidth = max(slot - 8, 36)
            let capsuleX = dragX ?? restX(for: selected, width: width)
            let lensWidth = capsuleWidth * stretch
            let lensHeight = (collapsed ? 40 : 50) * (dragX == nil ? 1 + (stretch - 1) * 0.18 : 1.16)
            let lensOrigin = capsuleX - (lensWidth - capsuleWidth) / 2

            glassStack(
                capsuleWidth: capsuleWidth,
                lensWidth: lensWidth,
                lensHeight: lensHeight,
                lensOrigin: lensOrigin
            )
            .onAppear {
                barWidth = width
                tabWidth = slot
            }
            .onChange(of: geo.size.width) { newWidth in
                let next = max(newWidth, 1)
                barWidth = next
                tabWidth = next / CGFloat(tabs.count)
            }
            .onChange(of: selected) { _ in
                guard dragX == nil else { return }
                pulseStretch()
            }
        }
        .frame(height: collapsed ? 52 : 62)
        .accessibilityElement(children: .contain)
    }

    @ViewBuilder
    private func glassStack(capsuleWidth: CGFloat, lensWidth: CGFloat, lensHeight: CGFloat, lensOrigin: CGFloat) -> some View {
        let labels = HStack(spacing: 0) {
            ForEach(Array(tabs.enumerated()), id: \.element.id) { _, tab in
                Button {
                    onSelect(tab.id)
                } label: {
                    VStack(spacing: 2) {
                        DockTabIcon(kind: tab.icon)
                            .frame(width: collapsed ? 22 : 26, height: collapsed ? 22 : 26)
                        if tab.showsLabel && !collapsed {
                            Text(tab.title)
                                .font(.system(size: 10, weight: selected == tab.id ? .bold : .medium))
                                .lineLimit(1)
                        }
                    }
                    .foregroundStyle(color(for: tab.id))
                    .offset(y: selected == tab.id ? -3 : 0)
                    .frame(maxWidth: .infinity)
                    .frame(height: collapsed ? 44 : 54)
                    .contentShape(Rectangle())
                }
                .buttonStyle(TabPressStyle())
                .accessibilityLabel(tab.title)
                .accessibilityAddTraits(selected == tab.id ? .isSelected : [])
            }
        }

        ZStack(alignment: .leading) {
            barGlass
            LiquidGlassLens(
                originX: lensOrigin,
                width: lensWidth,
                height: lensHeight,
                dark: dark,
                animated: dragX == nil && !reduceMotion
            )
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .allowsHitTesting(false)
            labels
        }
        .padding(.vertical, 4)
        .contentShape(Capsule())
        .highPriorityGesture(dragGesture(capsuleWidth: capsuleWidth))
    }

    @ViewBuilder
    private var barGlass: some View {
        let shape = Capsule(style: .continuous)
        if #available(iOS 26.0, *) {
            shape
                .fill(Color.white.opacity(dark ? 0.02 : 0.04))
                .glassEffect(
                    .clear.interactive().tint(dark
                        ? Color.white.opacity(0.08)
                        : Color.white.opacity(0.10)),
                    in: .capsule
                )
                .overlay {
                    shape.strokeBorder(Color.white.opacity(dark ? 0.28 : 0.74), lineWidth: 0.7)
                }
        } else {
            shape
                .fill(.ultraThinMaterial)
                .overlay {
                    shape.strokeBorder(Color.white.opacity(dark ? 0.16 : 0.72), lineWidth: 0.5)
                }
                .shadow(color: Color(red: 0.18, green: 0.43, blue: 0.42).opacity(0.16), radius: 18, y: 8)
        }
    }

    private func dragGesture(capsuleWidth: CGFloat) -> some Gesture {
        DragGesture(minimumDistance: 2)
            .onChanged { value in
                let maxX = max(barWidth - capsuleWidth - 4, 4)
                let next = min(max(value.location.x - capsuleWidth / 2, 4), maxX)
                var transaction = Transaction()
                transaction.disablesAnimations = true
                withTransaction(transaction) {
                    dragX = next
                    let travel = min(abs(value.translation.width) / 36, 1)
                    stretch = 1 + travel * 0.88
                }
            }
            .onEnded { value in
                let index = Int((value.location.x / max(tabWidth, 1)).rounded(.down))
                let clamped = min(max(index, 0), tabs.count - 1)
                let target = tabs[clamped].id
                dragX = nil
                stretch = 1
                onSelect(target)
            }
    }

    private func pulseStretch() {
        guard !reduceMotion else {
            stretch = 1
            return
        }
        stretchPulse += 1
        let pulse = stretchPulse
        withAnimation(.spring(response: 0.28, dampingFraction: 0.68)) {
            stretch = 1.64
        }
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.20) {
            guard pulse == stretchPulse, dragX == nil else { return }
            withAnimation(.spring(response: 0.36, dampingFraction: 0.80)) {
                stretch = 1
            }
        }
    }

    private func restX(for id: String, width: CGFloat) -> CGFloat {
        let slot = max(width, 1) / CGFloat(tabs.count)
        let index = CGFloat(tabs.firstIndex(where: { $0.id == id }) ?? 0)
        return index * slot + 4
    }

    private func color(for id: String) -> Color {
        if id == "ai" { return Color(red: 236 / 255, green: 72 / 255, blue: 153 / 255) }
        if selected == id {
            return dark ? Color(red: 52 / 255, green: 211 / 255, blue: 153 / 255) : Color(red: 5 / 255, green: 150 / 255, blue: 105 / 255)
        }
        return dark ? Color(red: 158 / 255, green: 158 / 255, blue: 176 / 255) : Color(red: 102 / 255, green: 127 / 255, blue: 135 / 255)
    }
}

private struct LiquidGlassLens: UIViewRepresentable {
    var originX: CGFloat
    var width: CGFloat
    var height: CGFloat
    var dark: Bool
    var animated: Bool

    func makeUIView(context: Context) -> LiquidGlassLensView {
        LiquidGlassLensView()
    }

    func updateUIView(_ view: LiquidGlassLensView, context: Context) {
        view.move(originX: originX, width: width, height: height, dark: dark, animated: animated)
    }
}

private final class LiquidGlassLensView: UIView {
    private let glass = UIVisualEffectView(effect: nil)
    private let shine = CAGradientLayer()
    private let leftRim = CAGradientLayer()
    private let rightRim = CAGradientLayer()
    private var originX: CGFloat = 4
    private var lensWidth: CGFloat = 56
    private var lensHeight: CGFloat = 50
    private var dark = false
    private var animated = false
    private var placed = false
    private var appliedDark: Bool?
    private var animatingFrame = false

    override init(frame: CGRect) {
        super.init(frame: frame)
        isUserInteractionEnabled = false
        backgroundColor = .clear
        isOpaque = false
        glass.clipsToBounds = true
        glass.isUserInteractionEnabled = false
        shine.startPoint = CGPoint(x: 0.5, y: 0)
        shine.endPoint = CGPoint(x: 0.5, y: 1)
        leftRim.startPoint = CGPoint(x: 0, y: 0.5)
        leftRim.endPoint = CGPoint(x: 1, y: 0.5)
        rightRim.startPoint = CGPoint(x: 1, y: 0.5)
        rightRim.endPoint = CGPoint(x: 0, y: 0.5)
        addSubview(glass)
        glass.layer.addSublayer(leftRim)
        glass.layer.addSublayer(rightRim)
        glass.layer.addSublayer(shine)
    }

    required init?(coder: NSCoder) {
        fatalError("init(coder:) has not been implemented")
    }

    func move(originX: CGFloat, width: CGFloat, height: CGFloat, dark: Bool, animated: Bool) {
        self.originX = originX
        self.lensWidth = max(width, 1)
        self.lensHeight = max(height, 1)
        self.dark = dark
        self.animated = animated
        applyEffectIfNeeded()
        applyFrame(animated: animated && placed && bounds.width > 1)
    }

    override func layoutSubviews() {
        super.layoutSubviews()
        if bounds.width > 1 { placed = true }
        if !animatingFrame {
            applyFrame(animated: false)
        }
    }

    private func applyEffectIfNeeded() {
        guard appliedDark != dark || glass.effect == nil else { return }
        appliedDark = dark
        if #available(iOS 26.0, *) {
            let effect = UIGlassEffect(style: .clear)
            effect.isInteractive = true
            effect.tintColor = UIColor.white.withAlphaComponent(dark ? 0.04 : 0.05)
            glass.effect = effect
            glass.cornerConfiguration = .capsule()
        } else {
            glass.effect = UIBlurEffect(style: dark ? .systemUltraThinMaterialDark : .systemUltraThinMaterialLight)
            glass.layer.cornerCurve = .continuous
        }
        glass.layer.borderWidth = 1.1
        glass.layer.borderColor = UIColor.white.withAlphaComponent(dark ? 0.55 : 0.88).cgColor
        glass.layer.shadowColor = UIColor.black.cgColor
        glass.layer.shadowOpacity = dark ? 0.32 : 0.16
        glass.layer.shadowRadius = 12
        glass.layer.shadowOffset = CGSize(width: 0, height: 5)
        glass.layer.masksToBounds = false
        shine.colors = [
            UIColor.white.withAlphaComponent(dark ? 0.55 : 0.78).cgColor,
            UIColor.white.withAlphaComponent(dark ? 0.16 : 0.28).cgColor,
            UIColor.white.withAlphaComponent(0).cgColor
        ]
        leftRim.colors = [
            UIColor.white.withAlphaComponent(dark ? 0.42 : 0.62).cgColor,
            UIColor(red: 0.77, green: 1.0, blue: 0.96, alpha: dark ? 0.16 : 0.22).cgColor,
            UIColor.white.withAlphaComponent(0).cgColor
        ]
        rightRim.colors = [
            UIColor.white.withAlphaComponent(dark ? 0.36 : 0.52).cgColor,
            UIColor(red: 0.64, green: 0.86, blue: 1.0, alpha: dark ? 0.14 : 0.20).cgColor,
            UIColor.white.withAlphaComponent(0).cgColor
        ]
    }

    private func applyFrame(animated: Bool) {
        let height = lensHeight
        let width = lensWidth
        let y = max((bounds.height - height) / 2, 0)
        let frame = CGRect(x: originX, y: y, width: width, height: height)
        let shineFrame = CGRect(x: width * 0.18, y: 3, width: max(width * 0.64, 1), height: max(height * 0.22, 1))
        let rimWidth = max(width * 0.16, 8)
        let leftFrame = CGRect(x: 0, y: 0, width: rimWidth, height: height)
        let rightFrame = CGRect(x: width - rimWidth, y: 0, width: rimWidth, height: height)
        let updates = {
            self.glass.frame = frame
            self.glass.layer.cornerRadius = height / 2
            self.shine.frame = shineFrame
            self.shine.cornerRadius = shineFrame.height / 2
            self.leftRim.frame = leftFrame
            self.rightRim.frame = rightFrame
            if #available(iOS 26.0, *) {
                self.glass.cornerConfiguration = .capsule()
            }
        }
        if animated {
            animatingFrame = true
            UIView.animate(
                withDuration: 0.48,
                delay: 0,
                usingSpringWithDamping: 0.72,
                initialSpringVelocity: 0.55,
                options: [.beginFromCurrentState, .allowUserInteraction, .curveEaseInOut],
                animations: updates
            ) { _ in
                self.animatingFrame = false
            }
        } else {
            animatingFrame = false
            updates()
        }
    }
}

private struct TabPressStyle: ButtonStyle {
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .scaleEffect(configuration.isPressed ? 0.96 : 1)
            .animation(.easeOut(duration: 0.16), value: configuration.isPressed)
    }
}
