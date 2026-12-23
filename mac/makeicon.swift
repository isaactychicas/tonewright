import Foundation
import CoreGraphics
import ImageIO
import UniformTypeIdentifiers

// Usage: makeicon <iconset-dir>. Original mark: a guitar pick holding a tone-wave on a dark tile.
func render(_ px: Int) -> CGImage {
    let s = CGFloat(px)
    let ctx = CGContext(data: nil, width: px, height: px, bitsPerComponent: 8, bytesPerRow: 0,
                        space: CGColorSpace(name: CGColorSpace.sRGB)!, bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)!
    let tile = CGRect(x: s * 0.06, y: s * 0.06, width: s * 0.88, height: s * 0.88)
    ctx.addPath(CGPath(roundedRect: tile, cornerWidth: s * 0.2, cornerHeight: s * 0.2, transform: nil)); ctx.clip()
    let g = CGGradient(colorsSpace: CGColorSpace(name: CGColorSpace.sRGB), colors: [
        CGColor(red: 0.13, green: 0.10, blue: 0.09, alpha: 1), CGColor(red: 0.30, green: 0.14, blue: 0.08, alpha: 1)] as CFArray, locations: [0, 1])!
    ctx.drawLinearGradient(g, start: CGPoint(x: 0, y: s), end: CGPoint(x: s, y: 0), options: [])
    // pick
    let c = CGPoint(x: s * 0.5, y: s * 0.52)
    let pick = CGMutablePath()
    pick.move(to: CGPoint(x: c.x, y: c.y - s * 0.32))
    pick.addCurve(to: CGPoint(x: c.x - s * 0.27, y: c.y + s * 0.12), control1: CGPoint(x: c.x - s * 0.12, y: c.y - s * 0.22), control2: CGPoint(x: c.x - s * 0.27, y: c.y - s * 0.02))
    pick.addCurve(to: CGPoint(x: c.x, y: c.y + s * 0.30), control1: CGPoint(x: c.x - s * 0.27, y: c.y + s * 0.24), control2: CGPoint(x: c.x - s * 0.14, y: c.y + s * 0.30))
    pick.addCurve(to: CGPoint(x: c.x + s * 0.27, y: c.y + s * 0.12), control1: CGPoint(x: c.x + s * 0.14, y: c.y + s * 0.30), control2: CGPoint(x: c.x + s * 0.27, y: c.y + s * 0.24))
    pick.addCurve(to: CGPoint(x: c.x, y: c.y - s * 0.32), control1: CGPoint(x: c.x + s * 0.27, y: c.y - s * 0.02), control2: CGPoint(x: c.x + s * 0.12, y: c.y - s * 0.22))
    pick.closeSubpath()
    ctx.addPath(pick); ctx.setFillColor(CGColor(red: 0.96, green: 0.70, blue: 0.28, alpha: 1)); ctx.fillPath()
    // wave
    let w = CGMutablePath()
    let x0 = c.x - s * 0.19, x1 = c.x + s * 0.19, y = c.y + s * 0.04
    w.move(to: CGPoint(x: x0, y: y))
    for i in 1...48 {
        let t = CGFloat(i) / 48
        let env = sin(t * .pi)
        w.addLine(to: CGPoint(x: x0 + (x1 - x0) * t, y: y + sin(t * .pi * 6) * s * 0.075 * env))
    }
    ctx.addPath(w); ctx.setStrokeColor(CGColor(red: 0.13, green: 0.10, blue: 0.09, alpha: 1))
    ctx.setLineWidth(max(1, s * 0.028)); ctx.setLineCap(.round); ctx.strokePath()
    return ctx.makeImage()!
}
let dir = CommandLine.arguments[1]
try FileManager.default.createDirectory(atPath: dir, withIntermediateDirectories: true)
for (name, px) in [("icon_16x16", 16), ("icon_16x16@2x", 32), ("icon_32x32", 32), ("icon_32x32@2x", 64), ("icon_128x128", 128),
                   ("icon_128x128@2x", 256), ("icon_256x256", 256), ("icon_256x256@2x", 512), ("icon_512x512", 512), ("icon_512x512@2x", 1024)] {
    let d = CGImageDestinationCreateWithURL(URL(fileURLWithPath: "\(dir)/\(name).png") as CFURL, UTType.png.identifier as CFString, 1, nil)!
    CGImageDestinationAddImage(d, render(px), nil); CGImageDestinationFinalize(d)
}
