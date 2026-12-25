import SwiftUI

struct NativeTabBar: View {
    let selected: String
    let dark: Bool
    let collapsed: Bool
    let onSelect: (String) -> Void

    @State private var dragX: CGFloat?
    @State private var tabWidth: CGFloat = 64
    @State private var barWidth: CGFloat = 320
    @State private var dragStretch: CGFloat = 1
    @State private var switchStretch: CGFloat = 1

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
            let index = CGFloat(tabs.firstIndex(where: { $0.id == selected }) ?? 0)
            let capsuleX = dragX ?? (index * slot + 4)

            glassStack(slot: slot, capsuleWidth: capsuleWidth, capsuleX: capsuleX)
                .onAppear {
                    barWidth = width
                    tabWidth = slot
                }
                .onChange(of: geo.size.width) { newWidth in
                    barWidth = max(newWidth, 1)
                    tabWidth = max(newWidth, 1) / CGFloat(tabs.count)
                }
                .onChange(of: selected) { _ in
                    guard dragX == nil else { return }
                    switchStretch = 1.46
                    withAnimation(.spring(response: 0.62, dampingFraction: 0.72)) {
                        switchStretch = 1
                    }
                }
        }
        .frame(height: collapsed ? 52 : 62)
        .modifier(NativeGlassBar(dark: dark))
        .accessibilityElement(children: .contain)
    }

    @ViewBuilder
    private func glassStack(slot: CGFloat, capsuleWidth: CGFloat, capsuleX: CGFloat) -> some View {
        let stack = ZStack(alignment: .leading) {
            selectionCapsule(width: capsuleWidth, height: collapsed ? 40 : 50)
                .scaleEffect(
                    x: dragX == nil ? switchStretch : dragStretch,
                    y: dragX == nil ? 1 + (switchStretch - 1) * 0.16 : 1.18,
                    anchor: .center
                )
                .offset(x: capsuleX)
                .animation(dragX == nil ? .spring(response: 0.82, dampingFraction: 0.84) : nil, value: capsuleX)
                .animation(.spring(response: 0.28, dampingFraction: 0.78), value: dragStretch)
                .animation(.spring(response: 0.62, dampingFraction: 0.72), value: switchStretch)
                .allowsHitTesting(false)

            HStack(spacing: 0) {
                ForEach(Array(tabs.enumerated()), id: \.element.id) { _, tab in
                    Button {
                        withAnimation(.spring(response: 0.82, dampingFraction: 0.84)) {
                            onSelect(tab.id)
                        }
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
        }
        .padding(.vertical, 4)
        .contentShape(Capsule())
        .highPriorityGesture(dragGesture(capsuleWidth: capsuleWidth))

        return stack
    }

    @ViewBuilder
    private func selectionCapsule(width: CGFloat, height: CGFloat) -> some View {
        let shape = Capsule(style: .continuous)
        let dragging = dragX != nil
        if #available(iOS 26.0, *) {
            shape
                .fill(.clear)
                .frame(width: width, height: height)
                .glassEffect(
                    .clear.interactive().tint(dark
                        ? Color.white.opacity(dragging ? 0.14 : 0.04)
                        : Color.white.opacity(dragging ? 0.16 : 0.06)),
                    in: .capsule
                )
                .overlay {
                    shape.strokeBorder(
                        LinearGradient(
                            colors: [
                                Color.white.opacity(dark ? 0.78 : 0.96),
                                Color.white.opacity(dark ? 0.16 : 0.28)
                            ],
                            startPoint: .topLeading,
                            endPoint: .bottomTrailing
                        ),
                        lineWidth: dragging ? 1.4 : 0.9
                    )
                }
                .shadow(color: Color.black.opacity(dark ? 0.28 : 0.12), radius: dragging ? 14 : 8, y: 4)
        } else {
            shape
                .fill(.ultraThinMaterial)
                .frame(width: width, height: height)
                .overlay {
                    shape.fill(Color.white.opacity(dark ? 0.10 : 0.34))
                }
                .overlay {
                    shape.strokeBorder(Color.white.opacity(dark ? 0.28 : 0.92), lineWidth: 0.8)
                }
                .shadow(color: Color.black.opacity(0.10), radius: 8, y: 3)
        }
    }

    private func dragGesture(capsuleWidth: CGFloat) -> some Gesture {
        DragGesture(minimumDistance: 2)
            .onChanged { value in
                let maxX = max(barWidth - capsuleWidth - 4, 4)
                dragX = min(max(value.location.x - capsuleWidth / 2, 4), maxX)
                let travel = min(abs(value.translation.width) / 48, 1)
                dragStretch = 1 + travel * 0.52
            }
            .onEnded { value in
                let index = Int((value.location.x / max(tabWidth, 1)).rounded(.down))
                let clamped = min(max(index, 0), tabs.count - 1)
                dragStretch = 1
                onSelect(tabs[clamped].id)
                withAnimation(.spring(response: 0.42, dampingFraction: 0.76)) {
                    dragX = nil
                }
            }
    }

    private func color(for id: String) -> Color {
        if id == "ai" { return Color(red: 236 / 255, green: 72 / 255, blue: 153 / 255) }
        if selected == id {
            return dark ? Color(red: 52 / 255, green: 211 / 255, blue: 153 / 255) : Color(red: 5 / 255, green: 150 / 255, blue: 105 / 255)
        }
        return dark ? Color(red: 158 / 255, green: 158 / 255, blue: 176 / 255) : Color(red: 102 / 255, green: 127 / 255, blue: 135 / 255)
    }
}

private struct TabPressStyle: ButtonStyle {
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .scaleEffect(configuration.isPressed ? 0.96 : 1)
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
                        ? Color(red: 0.08, green: 0.16, blue: 0.16).opacity(0.28)
                        : Color(red: 0.91, green: 0.96, blue: 0.94).opacity(0.28)),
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
