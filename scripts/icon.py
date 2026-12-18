import cairo, math
S = 1024
surf = cairo.ImageSurface(cairo.FORMAT_ARGB32, S, S)
c = cairo.Context(surf)
def rrect(x, y, w, h, r):
    c.new_sub_path()
    c.arc(x + w - r, y + r, r, -math.pi/2, 0); c.arc(x + w - r, y + h - r, r, 0, math.pi/2)
    c.arc(x + r, y + h - r, r, math.pi/2, math.pi); c.arc(x + r, y + r, r, math.pi, 1.5*math.pi); c.close_path()
# background: same rounded square and green gradient as LAN Drop
rrect(80, 80, 864, 864, 200)
g = cairo.LinearGradient(0, 80, 0, 944); g.add_color_stop_rgb(0, 0x37/255, 0x7c/255, 0x57/255); g.add_color_stop_rgb(1, 0x25/255, 0x55/255, 0x3c/255)
c.set_source(g); c.fill()
# image frame
c.set_line_width(56); c.set_source_rgb(1, 1, 1); c.set_line_join(cairo.LINE_JOIN_ROUND)
rrect(232, 262, 560, 500, 70); c.stroke()
# small mountain + sun, faint, top-left of the frame
c.set_source_rgba(1, 1, 1, 0.38)
c.arc(372, 392, 44, 0, 2*math.pi); c.fill()
# pixelated bar across the middle: blocks of varying opacity
bx, by, bs = 300, 512, 84
alphas = [1.0, 0.62, 0.88, 0.5, 0.95]
for i, a in enumerate(alphas):
    c.set_source_rgba(1, 1, 1, a)
    rrect(bx + i * (bs + 0), by, bs - 6, bs - 6, 10); c.fill()
# a second, shorter row
for i, a in enumerate([0.55, 0.9, 0.45]):
    c.set_source_rgba(1, 1, 1, a)
    rrect(bx + i * bs, by + bs, bs - 6, bs - 6, 10); c.fill()
surf.write_to_png('build/icon.png')
