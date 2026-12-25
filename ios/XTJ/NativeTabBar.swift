import SwiftUI

struct NativeTabBar: View {
    let selected: String
    let dark: Bool
    let onSelect: (String) -> Void

    private let tabs: [(id: String, title: String)] = [
        ("posts", "帖子"),
        ("chat", "聊天"),
        ("ai-chat", "小猫AI"),
        ("ai", "照片墙"),
        ("profile", "我的")
    ]

    var body: some View {
        HStack(spacing: 0) {
            ForEach(tabs, id: \.id) { tab in
                Button {
                    onSelect(tab.id)
                } label: {
                    VStack(spacing: 2) {
                        tabIcon(tab.id, selected: selected == tab.id)
                            .frame(width: 26, height: 26)
                        Text(tab.title)
                            .font(.system(size: 10, weight: .semibold))
                            .lineLimit(1)
                    }
                    .foregroundStyle(selected == tab.id ? selectedColor : idleColor)
                    .frame(maxWidth: .infinity)
                    .frame(height: 54)
                    .background {
                        if selected == tab.id {
                            Capsule(style: .continuous)
                                .fill(selectedFill)
                                .padding(.horizontal, 4)
                                .padding(.vertical, 3)
                        }
                    }
                    .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .accessibilityLabel(tab.title)
                .accessibilityAddTraits(selected == tab.id ? .isSelected : [])
            }
        }
        .padding(.horizontal, 6)
        .padding(.vertical, 4)
        .modifier(NativeGlassBar(dark: dark))
        .accessibilityElement(children: .contain)
    }

    private var selectedColor: Color {
        dark ? Color(red: 0.62, green: 0.86, blue: 0.78) : Color(red: 0.106, green: 0.478, blue: 0.408)
    }

    private var idleColor: Color {
        dark ? Color(red: 0.72, green: 0.80, blue: 0.78) : Color(red: 0.24, green: 0.36, blue: 0.345)
    }

    private var selectedFill: Color {
        dark ? Color.white.opacity(0.12) : Color.white.opacity(0.55)
    }

    @ViewBuilder
    private func tabIcon(_ id: String, selected: Bool) -> some View {
        switch id {
        case "posts":
            Image(systemName: selected ? "square.and.pencil" : "square.and.pencil")
                .font(.system(size: 20, weight: selected ? .semibold : .regular))
                .symbolRenderingMode(.monochrome)
        case "chat":
            Image(systemName: selected ? "bubble.left.fill" : "bubble.left")
                .font(.system(size: 20, weight: selected ? .semibold : .regular))
        case "ai-chat":
            CatTabIcon(filled: selected)
        case "ai":
            FlowerTabIcon()
        default:
            Image(systemName: selected ? "person.fill" : "person")
                .font(.system(size: 20, weight: selected ? .semibold : .regular))
        }
    }
}

private struct NativeGlassBar: ViewModifier {
    let dark: Bool

    func body(content: Content) -> some View {
        if #available(iOS 26.0, *) {
            content
                .glassEffect(
                    .regular.tint(dark
                        ? Color(red: 0.08, green: 0.16, blue: 0.16).opacity(0.35)
                        : Color(red: 0.91, green: 0.96, blue: 0.94).opacity(0.42)),
                    in: .capsule
                )
        } else {
            content
                .background(.ultraThinMaterial, in: Capsule(style: .continuous))
                .overlay {
                    Capsule(style: .continuous)
                        .strokeBorder(Color.white.opacity(dark ? 0.16 : 0.72), lineWidth: 0.5)
                }
                .shadow(color: Color(red: 0.18, green: 0.43, blue: 0.42).opacity(0.16), radius: 18, y: 8)
        }
    }
}

private struct CatTabIcon: View {
    let filled: Bool

    var body: some View {
        Canvas { context, size in
            let stroke = filled ? 2.2 : 1.7
            var head = Path()
            head.move(to: CGPoint(x: size.width * 0.50, y: size.height * 0.16))
            head.addCurve(
                to: CGPoint(x: size.width * 0.22, y: size.height * 0.46),
                control1: CGPoint(x: size.width * 0.36, y: size.height * 0.18),
                control2: CGPoint(x: size.width * 0.24, y: size.height * 0.30)
            )
            head.addCurve(
                to: CGPoint(x: size.width * 0.30, y: size.height * 0.74),
                control1: CGPoint(x: size.width * 0.16, y: size.height * 0.58),
                control2: CGPoint(x: size.width * 0.20, y: size.height * 0.70)
            )
            head.addCurve(
                to: CGPoint(x: size.width * 0.70, y: size.height * 0.74),
                control1: CGPoint(x: size.width * 0.40, y: size.height * 0.80),
                control2: CGPoint(x: size.width * 0.60, y: size.height * 0.80)
            )
            head.addCurve(
                to: CGPoint(x: size.width * 0.78, y: size.height * 0.46),
                control1: CGPoint(x: size.width * 0.80, y: size.height * 0.70),
                control2: CGPoint(x: size.width * 0.84, y: size.height * 0.58)
            )
            head.addCurve(
                to: CGPoint(x: size.width * 0.50, y: size.height * 0.16),
                control1: CGPoint(x: size.width * 0.76, y: size.height * 0.30),
                control2: CGPoint(x: size.width * 0.64, y: size.height * 0.18)
            )
            context.stroke(head, with: .foreground, style: StrokeStyle(lineWidth: stroke, lineCap: .round, lineJoin: .round))
            let eye = filled ? 1.7 : 1.4
            context.fill(Path(ellipseIn: CGRect(x: size.width * 0.36, y: size.height * 0.48, width: eye * 2, height: eye * 2)), with: .foreground)
            context.fill(Path(ellipseIn: CGRect(x: size.width * 0.58, y: size.height * 0.48, width: eye * 2, height: eye * 2)), with: .foreground)
        }
        .accessibilityHidden(true)
    }
}

private struct FlowerTabIcon: View {
    var body: some View {
        Canvas { context, size in
            let center = CGPoint(x: size.width / 2, y: size.height / 2)
            for index in 0..<6 {
                let angle = CGFloat(index) * .pi / 3
                var petal = Path(ellipseIn: CGRect(x: -3.1, y: -11.2, width: 6.2, height: 11.2))
                petal = petal.applying(CGAffineTransform(translationX: center.x, y: center.y - 1))
                petal = petal.applying(
                    CGAffineTransform(translationX: center.x, y: center.y)
                        .rotated(by: angle)
                        .translatedBy(x: -center.x, y: -center.y)
                )
                context.stroke(petal, with: .color(Color(red: 0.925, green: 0.282, blue: 0.600)), lineWidth: 1.2)
            }
            let core = Path(ellipseIn: CGRect(x: center.x - 2.6, y: center.y - 2.6, width: 5.2, height: 5.2))
            context.stroke(core, with: .color(Color(red: 0.851, green: 0.467, blue: 0.024)), lineWidth: 1.2)
        }
        .accessibilityHidden(true)
    }
}
