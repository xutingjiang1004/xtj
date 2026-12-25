import SwiftUI

/// Draws the original web Dock SVG paths from index.html `.dock-tab`.
enum DockIconKind: String {
    case posts, chat, aiChat, photoWall, profile
}

struct DockTabIcon: View {
    let kind: DockIconKind

    var body: some View {
        Canvas { context, size in
            switch kind {
            case .photoWall:
                drawFlower(context: &context, size: size)
            case .posts:
                stroke(paths: [
                    "M17 3a2.85 2.85 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z",
                    "m15 5 4 4"
                ], viewBox: CGRect(x: 0, y: 0, width: 24, height: 24), lineWidth: 2, context: &context, size: size)
            case .chat:
                stroke(paths: [
                    "M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"
                ], viewBox: CGRect(x: 0, y: 0, width: 24, height: 24), lineWidth: 2, context: &context, size: size)
            case .aiChat:
                stroke(paths: [
                    "M12 3c-1.7.6-2.7 1.9-3 3.4C7.2 7 5.6 8.5 5.3 10.5 4.5 11 4 12 4 13.2a5 5 0 0 0 2.4 4.3c1 .5 2.3.8 3.8.8H14c1.5 0 2.8-.3 3.8-.8a5 5 0 0 0 2.4-4.3c0-1.2-.5-2.2-1.3-2.7C18.6 8.5 17 7 15.3 6.4 15 4.9 14 3.6 12.3 3Z",
                    "M9 14h.01",
                    "M12.5 14.5h.01",
                    "M15 13.5h.01",
                    "M7.5 18l-.8 3M16.5 18l.8 3"
                ], viewBox: CGRect(x: 0, y: 0, width: 24, height: 24), lineWidth: 2, context: &context, size: size)
            case .profile:
                var circle = Path(ellipseIn: CGRect(x: 8, y: 4, width: 8, height: 8))
                circle = circle.applying(fit(viewBox: CGRect(x: 0, y: 0, width: 24, height: 24), size: size))
                context.stroke(circle, with: .foreground, style: strokeStyle(lineWidth: 2, viewBox: CGRect(x: 0, y: 0, width: 24, height: 24), size: size))
                stroke(paths: [
                    "M6 21v-2a4 4 0 0 1 4-4h4a4 4 0 0 1 4 4v2"
                ], viewBox: CGRect(x: 0, y: 0, width: 24, height: 24), lineWidth: 2, context: &context, size: size)
            }
        }
        .accessibilityHidden(true)
    }

    private func stroke(paths: [String], viewBox: CGRect, lineWidth: CGFloat, context: inout GraphicsContext, size: CGSize) {
        let transform = fit(viewBox: viewBox, size: size)
        let style = strokeStyle(lineWidth: lineWidth, viewBox: viewBox, size: size)
        for data in paths {
            context.stroke(SVGPath.parse(data).applying(transform), with: .foreground, style: style)
        }
    }

    private func strokeStyle(lineWidth: CGFloat, viewBox: CGRect, size: CGSize) -> StrokeStyle {
        let scale = min(size.width / viewBox.width, size.height / viewBox.height)
        return StrokeStyle(lineWidth: lineWidth * scale, lineCap: .round, lineJoin: .round)
    }

    private func fit(viewBox: CGRect, size: CGSize) -> CGAffineTransform {
        let scale = min(size.width / viewBox.width, size.height / viewBox.height)
        let dx = (size.width - viewBox.width * scale) / 2 - viewBox.minX * scale
        let dy = (size.height - viewBox.height * scale) / 2 - viewBox.minY * scale
        return CGAffineTransform(a: scale, b: 0, c: 0, d: scale, tx: dx, ty: dy)
    }

    private func drawFlower(context: inout GraphicsContext, size: CGSize) {
        let viewBox = CGRect(x: -2, y: -2, width: 28, height: 28)
        let transform = fit(viewBox: viewBox, size: size)
        let scale = min(size.width / viewBox.width, size.height / viewBox.height)
        let petalStroke = StrokeStyle(lineWidth: 1.1 * scale, lineCap: .round, lineJoin: .round)
        let pink = Color(red: 236 / 255, green: 72 / 255, blue: 153 / 255)
        let amber = Color(red: 217 / 255, green: 119 / 255, blue: 6 / 255)
        for step in 0..<6 {
            var petal = Path(ellipseIn: CGRect(x: -3.2, y: -12, width: 6.4, height: 12))
            petal = petal.applying(CGAffineTransform(rotationAngle: CGFloat(step) * .pi / 3))
            petal = petal.applying(CGAffineTransform(translationX: 12, y: 12))
            context.stroke(petal.applying(transform), with: .color(pink), style: petalStroke)
        }
        let core = Path(ellipseIn: CGRect(x: 9.7, y: 9.7, width: 4.6, height: 4.6))
        context.stroke(core.applying(transform), with: .color(amber), style: petalStroke)
    }
}

enum SVGPath {
    static func parse(_ data: String) -> Path {
        var path = Path()
        var scanner = Scanner(data)
        var command: Character = "M"
        var current = CGPoint.zero
        var start = CGPoint.zero
        var lastControl: CGPoint?
        var lastCommand: Character = "M"

        while scanner.skipSeparators() {
            if let next = scanner.peekCommand() {
                command = next
                scanner.advance()
            }
            let relative = command.isLowercase
            let upper = Character(command.uppercased())
            switch upper {
            case "M":
                guard let point = scanner.point(relative: relative, current: current) else { return path }
                path.move(to: point)
                current = point
                start = point
                lastControl = nil
                command = relative ? "l" : "L"
            case "L":
                guard let point = scanner.point(relative: relative, current: current) else { return path }
                path.addLine(to: point)
                current = point
                lastControl = nil
            case "H":
                guard let x = scanner.number() else { return path }
                let point = CGPoint(x: relative ? current.x + x : x, y: current.y)
                path.addLine(to: point)
                current = point
                lastControl = nil
            case "V":
                guard let y = scanner.number() else { return path }
                let point = CGPoint(x: current.x, y: relative ? current.y + y : y)
                path.addLine(to: point)
                current = point
                lastControl = nil
            case "C":
                guard let c1 = scanner.point(relative: relative, current: current),
                      let c2 = scanner.point(relative: relative, current: current),
                      let end = scanner.point(relative: relative, current: current) else { return path }
                path.addCurve(to: end, control1: c1, control2: c2)
                current = end
                lastControl = c2
            case "S":
                guard let c2 = scanner.point(relative: relative, current: current),
                      let end = scanner.point(relative: relative, current: current) else { return path }
                let reflected = reflectedControl(lastControl, current: current, lastCommand: lastCommand)
                path.addCurve(to: end, control1: reflected, control2: c2)
                current = end
                lastControl = c2
            case "Q":
                guard let control = scanner.point(relative: relative, current: current),
                      let end = scanner.point(relative: relative, current: current) else { return path }
                path.addQuadCurve(to: end, control: control)
                current = end
                lastControl = control
            case "T":
                guard let end = scanner.point(relative: relative, current: current) else { return path }
                let control = reflectedControl(lastControl, current: current, lastCommand: lastCommand)
                path.addQuadCurve(to: end, control: control)
                current = end
                lastControl = control
            case "A":
                guard let rx = scanner.number(), let ry = scanner.number(), let angle = scanner.number(),
                      let large = scanner.flag(), let sweep = scanner.flag(),
                      let end = scanner.point(relative: relative, current: current) else { return path }
                addArc(to: &path, from: current, to: end, rx: rx, ry: ry, angle: angle, large: large, sweep: sweep)
                current = end
                lastControl = nil
            case "Z":
                path.closeSubpath()
                current = start
                lastControl = nil
            default:
                return path
            }
            lastCommand = command
        }
        return path
    }

    private static func reflectedControl(_ last: CGPoint?, current: CGPoint, lastCommand: Character) -> CGPoint {
        let upper = Character(lastCommand.uppercased())
        guard let last, upper == "C" || upper == "S" || upper == "Q" || upper == "T" else { return current }
        return CGPoint(x: 2 * current.x - last.x, y: 2 * current.y - last.y)
    }

    private static func addArc(to path: inout Path, from: CGPoint, to end: CGPoint, rx: CGFloat, ry: CGFloat, angle: CGFloat, large: Bool, sweep: Bool) {
        var rx = abs(rx)
        var ry = abs(ry)
        if rx == 0 || ry == 0 || from == end {
            path.addLine(to: end)
            return
        }
        let phi = angle * .pi / 180
        let cosPhi = cos(phi)
        let sinPhi = sin(phi)
        let dx = (from.x - end.x) / 2
        let dy = (from.y - end.y) / 2
        let x1 = cosPhi * dx + sinPhi * dy
        let y1 = -sinPhi * dx + cosPhi * dy
        var rxSq = rx * rx
        var rySq = ry * ry
        let lambda = (x1 * x1) / rxSq + (y1 * y1) / rySq
        if lambda > 1 {
            let scale = sqrt(lambda)
            rx *= scale
            ry *= scale
            rxSq = rx * rx
            rySq = ry * ry
        }
        let sign: CGFloat = large == sweep ? -1 : 1
        let numerator = max(0, rxSq * rySq - rxSq * y1 * y1 - rySq * x1 * x1)
        let denominator = rxSq * y1 * y1 + rySq * x1 * x1
        let coefficient = denominator == 0 ? 0 : sign * sqrt(numerator / denominator)
        let cx1 = coefficient * (rx * y1 / ry)
        let cy1 = coefficient * -(ry * x1 / rx)
        let center = CGPoint(
            x: cosPhi * cx1 - sinPhi * cy1 + (from.x + end.x) / 2,
            y: sinPhi * cx1 + cosPhi * cy1 + (from.y + end.y) / 2
        )
        let startVector = CGPoint(x: (x1 - cx1) / rx, y: (y1 - cy1) / ry)
        let endVector = CGPoint(x: (-x1 - cx1) / rx, y: (-y1 - cy1) / ry)
        let startAngle = atan2(startVector.y, startVector.x)
        var delta = atan2(startVector.x * endVector.y - startVector.y * endVector.x, startVector.x * endVector.x + startVector.y * endVector.y)
        if !sweep && delta > 0 { delta -= 2 * .pi }
        if sweep && delta < 0 { delta += 2 * .pi }
        let segments = max(1, Int(ceil(abs(delta) / (.pi / 2))))
        let step = delta / CGFloat(segments)
        for index in 0..<segments {
            let a1 = startAngle + CGFloat(index) * step
            let a2 = a1 + step
            let alpha = sin(step) * (sqrt(4 + 3 * pow(tan(step / 2), 2)) - 1) / 3
            let p1 = pointOnArc(center: center, rx: rx, ry: ry, phi: phi, angle: a1)
            let p2 = pointOnArc(center: center, rx: rx, ry: ry, phi: phi, angle: a2)
            let d1 = derivative(rx: rx, ry: ry, phi: phi, angle: a1)
            let d2 = derivative(rx: rx, ry: ry, phi: phi, angle: a2)
            path.addCurve(
                to: p2,
                control1: CGPoint(x: p1.x + alpha * d1.x, y: p1.y + alpha * d1.y),
                control2: CGPoint(x: p2.x - alpha * d2.x, y: p2.y - alpha * d2.y)
            )
        }
    }

    private static func pointOnArc(center: CGPoint, rx: CGFloat, ry: CGFloat, phi: CGFloat, angle: CGFloat) -> CGPoint {
        let cosPhi = cos(phi)
        let sinPhi = sin(phi)
        let x = rx * cos(angle)
        let y = ry * sin(angle)
        return CGPoint(x: center.x + cosPhi * x - sinPhi * y, y: center.y + sinPhi * x + cosPhi * y)
    }

    private static func derivative(rx: CGFloat, ry: CGFloat, phi: CGFloat, angle: CGFloat) -> CGPoint {
        let cosPhi = cos(phi)
        let sinPhi = sin(phi)
        let x = -rx * sin(angle)
        let y = ry * cos(angle)
        return CGPoint(x: cosPhi * x - sinPhi * y, y: sinPhi * x + cosPhi * y)
    }
}

private struct Scanner {
    private let characters: [Character]
    private var index = 0

    init(_ data: String) {
        characters = Array(data)
    }

    mutating func skipSeparators() -> Bool {
        while index < characters.count, characters[index] == "," || characters[index].isWhitespace {
            index += 1
        }
        return index < characters.count
    }

    func peekCommand() -> Character? {
        guard index < characters.count else { return nil }
        let character = characters[index]
        return character.isLetter ? character : nil
    }

    mutating func advance() {
        index += 1
    }

    mutating func number() -> CGFloat? {
        _ = skipSeparators()
        guard index < characters.count else { return nil }
        let start = index
        if characters[index] == "+" || characters[index] == "-" { index += 1 }
        var sawDigit = false
        while index < characters.count, characters[index].isNumber {
            sawDigit = true
            index += 1
        }
        if index < characters.count, characters[index] == "." {
            index += 1
            while index < characters.count, characters[index].isNumber {
                sawDigit = true
                index += 1
            }
        }
        guard sawDigit else {
            index = start
            return nil
        }
        return CGFloat(Double(String(characters[start..<index])) ?? 0)
    }

    mutating func flag() -> Bool? {
        _ = skipSeparators()
        guard index < characters.count else { return nil }
        let character = characters[index]
        guard character == "0" || character == "1" else { return nil }
        index += 1
        return character == "1"
    }

    mutating func point(relative: Bool, current: CGPoint) -> CGPoint? {
        guard let x = number(), let y = number() else { return nil }
        if relative { return CGPoint(x: current.x + x, y: current.y + y) }
        return CGPoint(x: x, y: y)
    }
}
