import SwiftUI

struct NativeTabBar: View {
    let selected: String
    let dark: Bool
    let collapsed: Bool
    let onSelect: (String) -> Void

    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Namespace private var selectionCapsule

    private let tabs: [(id: String, title: String, icon: DockIconKind)] = [
        ("posts", "帖子", .posts),
        ("chat", "聊天", .chat),
        ("ai-chat", "小猫AI", .aiChat),
        ("ai", "照片墙", .photoWall),
        ("profile", "我的", .profile)
    ]

    var body: some View {
        HStack(spacing: 0) {
            ForEach(tabs, id: \.id) { tab in
                Button {
                    onSelect(tab.id)
                } label: {
                    VStack(spacing: 2) {
                        DockTabIcon(kind: tab.icon)
                            .frame(width: collapsed ? 22 : 26, height: collapsed ? 22 : 26)
                        if !collapsed {
                            Text(tab.title)
                                .font(.system(size: 10, weight: .medium))
                                .lineLimit(1)
                        }
                    }
                    .foregroundStyle(color(for: tab.id))
                    .offset(y: selected == tab.id ? -2 : 0)
                    .frame(maxWidth: .infinity)
                    .frame(height: collapsed ? 44 : 54)
                    .background {
                        if selected == tab.id {
                            selectionCapsule
                                .padding(.horizontal, 5)
                                .padding(.vertical, 3)
                                .matchedGeometryEffect(id: "tab-capsule", in: selectionCapsule)
                        }
                    }
                    .contentShape(Rectangle())
                }
                .buttonStyle(TabPressStyle())
                .accessibilityLabel(tab.title)
                .accessibilityIdentifier("native-tab-\(tab.id)")
                .accessibilityAddTraits(selected == tab.id ? .isSelected : [])
            }
        }
        .padding(.horizontal, 6)
        .padding(.vertical, 4)
        .modifier(NativeGlassBar(dark: dark))
        .animation(capsuleAnimation, value: selected)
        .animation(.spring(response: 0.32, dampingFraction: 0.9), value: collapsed)
        .accessibilityElement(children: .contain)
    }

    private var capsuleAnimation: Animation {
        reduceMotion ? .easeOut(duration: 0.15) : .spring(response: 0.38, dampingFraction: 0.84)
    }

    private var mint: Color {
        Color(red: 22 / 255, green: 160 / 255, blue: 133 / 255)
    }

    private func color(for id: String) -> Color {
        if selected == id {
            return dark ? Color(red: 52 / 255, green: 211 / 255, blue: 153 / 255) : mint
        }
        return dark ? Color(red: 158 / 255, green: 158 / 255, blue: 176 / 255) : Color(red: 102 / 255, green: 127 / 255, blue: 135 / 255)
    }

    @ViewBuilder
    private var selectionCapsule: some View {
        if #available(iOS 26.0, *) {
            Capsule(style: .continuous)
                .glassEffect(
                    .clear.interactive().tint(dark ? mint.opacity(0.16) : mint.opacity(0.10)),
                    in: .capsule
                )
        } else {
            Capsule(style: .continuous)
                .fill(mint.opacity(dark ? 0.24 : 0.14))
        }
    }
}

private struct TabPressStyle: ButtonStyle {
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .scaleEffect(configuration.isPressed ? 0.97 : 1)
            .offset(y: configuration.isPressed ? 2 : 0)
            .animation(.easeOut(duration: 0.16), value: configuration.isPressed)
    }
}

private struct NativeGlassBar: ViewModifier {
    let dark: Bool

    func body(content: Content) -> some View {
        if #available(iOS 26.0, *) {
            content
                .glassEffect(
                    .regular.interactive().tint(dark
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
