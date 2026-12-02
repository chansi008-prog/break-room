import math, sys
import np
from PIL import Image, ImageDraw, ImageFont
OUT = sys.argv[1]
S = 1024
FONT = '/System/Library/Fonts/AppleSDGothicNeo.ttc'
font = lambda sz, i=16: ImageFont.truetype(FONT, sz, index=i)
INK = (34, 26, 52)
BG = (32, 201, 151)
YEL, WHT, SCR, SCR2 = (255,212,59), (255,255,255), (90,230,200), (170,250,232)

def R(yaw, pitch, roll):
    y, p, r = map(math.radians, (yaw, pitch, roll))
    Ry = np.array([[math.cos(y),0,math.sin(y)],[0,1,0],[-math.sin(y),0,math.cos(y)]])
    Rx = np.array([[1,0,0],[0,math.cos(p),-math.sin(p)],[0,math.sin(p),math.cos(p)]])
    Rz = np.array([[math.cos(r),-math.sin(r),0],[math.sin(r),math.cos(r),0],[0,0,1]])
    return Ry @ Rx @ Rz

class Cam:
    def __init__(s, tilt, scale, cx, cy, dist=12):
        s.V = R(0, tilt, 0); s.k = scale; s.cx = cx; s.cy = cy; s.dist = dist
    def p(s, v):
        v = s.V @ v; z = s.dist - v[2]; f = s.dist / z
        return (s.cx + v[0]*f*s.k, s.cy - v[1]*f*s.k), v[2]

def box_faces(center, size, rot):
    hx, hy, hz = np.array(size)/2
    c = [np.array([sx*hx, sy*hy, sz*hz]) for sx in (-1,1) for sy in (-1,1) for sz in (-1,1)]
    idx = lambda sx,sy,sz: ((sx>0)*4 + (sy>0)*2 + (sz>0))
    faces = {
      '+z': [idx(-1,-1,1), idx(1,-1,1), idx(1,1,1), idx(-1,1,1)],
      '-z': [idx(-1,-1,-1), idx(-1,1,-1), idx(1,1,-1), idx(1,-1,-1)],
      '+x': [idx(1,-1,-1), idx(1,1,-1), idx(1,1,1), idx(1,-1,1)],
      '-x': [idx(-1,-1,-1), idx(-1,-1,1), idx(-1,1,1), idx(-1,1,-1)],
      '+y': [idx(-1,1,-1), idx(-1,1,1), idx(1,1,1), idx(1,1,-1)],
      '-y': [idx(-1,-1,-1), idx(1,-1,-1), idx(1,-1,1), idx(-1,-1,1)],
    }
    normals = {'+z':(0,0,1),'-z':(0,0,-1),'+x':(1,0,0),'-x':(-1,0,0),'+y':(0,1,0),'-y':(0,-1,0)}
    W = [rot @ v + center for v in c]
    return [(k, [W[i] for i in f], rot @ np.array(normals[k])) for k, f in faces.items()]

def shade(col, f): return tuple(max(0, min(255, int(c*f))) for c in col)

def draw_box(d, cam, center, size, rot, col, front=None, outline=8):
    polys = []
    for k, pts, n in box_faces(np.array(center, float), size, rot):
        vn = cam.V @ n
        if vn[2] <= 0.02: continue            # 뒷면은 안 그림
        light = 0.72 + 0.28*max(0, vn[2]) + 0.12*vn[1]
        fill = front if (front and k == '+z') else shade(col, light)
        P = [cam.p(v)[0] for v in pts]
        depth = np.mean([ (cam.V @ v)[2] for v in pts])
        polys.append((depth, P, fill, k))
    for _, P, fill, k in sorted(polys):
        d.polygon(P, fill=fill, outline=INK, width=outline)
    return polys

def phone(d, cam, center, rot):
    # 몸체
    draw_box(d, cam, center, (1.9, 3.4, 0.32), rot, (60, 52, 86), front=INK, outline=10)
    # 화면 (몸체 앞면 위에 살짝 띄움)
    c = np.array(center, float)
    def face_pt(x, y): return cam.p(rot @ np.array([x, y, 0.17]) + c)[0]
    scr = [face_pt(-0.78,-1.48), face_pt(0.78,-1.48), face_pt(0.78,1.48), face_pt(-0.78,1.48)]
    d.polygon(scr, fill=SCR)
    glare = [face_pt(-0.78,0.55), face_pt(-0.15,1.48), face_pt(0.25,1.48), face_pt(-0.78,0.1)]
    d.polygon(glare, fill=SCR2)
    # 라켓 표시(화면 가운데 네모)
    pad = [face_pt(-0.45,-0.3), face_pt(0.45,-0.3), face_pt(0.45,0.3), face_pt(-0.45,0.3)]
    d.line(pad + [pad[0]], fill=(20,140,115), width=8)

def ball(d, x, y, r):
    d.ellipse([x-r,y-r,x+r,y+r], fill=YEL, outline=INK, width=12)
    d.ellipse([x-r*0.45, y-r*0.6, x-r*0.05, y-r*0.25], fill=(255,240,180))

def speed(d, x, y, ang, color=INK, w=14, length=130, gap=40, n=3):
    a = math.radians(ang); dx, dy = math.cos(a), math.sin(a); px, py = -dy, dx
    for i in range(n):
        o = (i-(n-1)/2)*gap; L = length*(1 - abs(i-(n-1)/2)*0.3)
        sx, sy = x + px*o, y + py*o
        d.line([(sx, sy), (sx - dx*L, sy - dy*L)], fill=color, width=w)

def ring_flat(d):
    cx, cy, Rr = 512, 530, 330
    n = 14
    def rp(x, y, w, h, ang):
        a = math.radians(ang); c, s = math.cos(a), math.sin(a)
        return [(x + px*c - py*s, y + px*s + py*c) for px,py in [(-w/2,-h/2),(w/2,-h/2),(w/2,h/2),(-w/2,h/2)]]
    for i in range(n):
        if i == 2: continue
        a = i*360/n; x = cx + Rr*math.cos(math.radians(a)); y = cy + Rr*math.sin(math.radians(a))
        d.polygon(rp(x, y, 150, 74, a+90), fill=(WHT, YEL)[i%2], outline=INK, width=10)
    a = 2*360/n; x = cx + Rr*math.cos(math.radians(a)); y = cy + Rr*math.sin(math.radians(a))
    for dx,dy,s,r in [(-30,-20,50,30),(30,10,40,-20),(0,40,34,60),(50,-40,28,10)]:
        d.polygon(rp(x+dx, y+dy, s, s*0.6, r), fill=YEL, outline=INK, width=7)

# C1: 둘레는 그대로, 폰만 3D로 기울임
def C1():
    im = Image.new('RGBA', (S,S), BG); d = ImageDraw.Draw(im)
    ring_flat(d)
    cam = Cam(0, 96, 500, 520)
    phone(d, cam, (0, 0, 0), R(-32, 22, -14))
    bx, by = 512 + 205, 530 + 130
    speed(d, bx, by, -150); ball(d, bx, by, 52)
    return im

# C2: 벽돌 둘레까지 3D (바닥에 놓인 고리를 비스듬히 내려다봄)
def C2():
    im = Image.new('RGBA', (S,S), BG); d = ImageDraw.Draw(im)
    cam = Cam(-55, 128, 512, 545, dist=16)
    n = 14; Rr = 3.0
    BRK = 11
    items = []
    for i in range(n):
        a = i*2*math.pi/n + 0.12
        pos = np.array([Rr*math.cos(a), -0.2, Rr*math.sin(a)])
        rot = R(-math.degrees(a) + 90, 0, 0)
        depth = (cam.V @ pos)[2]
        items.append((depth, 'brick', i, pos, rot))
    items.append(((cam.V @ np.array([0,1.2,0]))[2], 'phone', 0, None, None))
    for depth, kind, i, pos, rot in sorted(items, key=lambda t: t[0]):
        if kind == 'phone':
            phone(d, cam, (0, 1.4, 0), R(-28, 8, -12))
            continue
        if i == BRK:   # 깨지는 벽돌: 조각
            for (ox,oy,oz,s,ry) in [(-.45,.35,0,.42,20),(.35,.75,.1,.34,-30),(0,.15,.4,.3,50),(.5,0,-.3,.26,10),(-.1,1.0,-.2,.22,35)]:
                draw_box(d, cam, pos + np.array([ox,oy,oz]), (s, s*0.6, s*0.6), R(ry, ry, 0), YEL, outline=6)
            continue
        draw_box(d, cam, pos, (1.25, 0.75, 0.5), rot, (WHT, YEL)[i%2], outline=9)
    # 공: 깨지는 벽돌 근처에서 폰 쪽으로
    a = BRK*2*math.pi/n + 0.12
    bp, _ = cam.p(np.array([Rr*0.55*math.cos(a), 1.0, Rr*0.55*math.sin(a)]))
    sp, _ = cam.p(np.array([Rr*math.cos(a), 0.3, Rr*math.sin(a)]))
    speed(d, bp[0], bp[1], math.degrees(math.atan2(bp[1]-sp[1], bp[0]-sp[0])), length=150)
    ball(d, bp[0], bp[1], 56)
    return im

def finish(im):
    m = Image.new('L', (S,S), 0); ImageDraw.Draw(m).rounded_rectangle([0,0,S-1,S-1], radius=220, fill=255)
    out = Image.new('RGBA', (S,S), (0,0,0,0)); out.paste(im, (0,0), m); return out

old = Image.open(f'{OUT}/C_full.png')
icons = {'C (이전)': old, 'C1 폰만 3D': C1(), 'C2 전체 3D': C2()}
icons['C1 폰만 3D'].save(f'{OUT}/C1_full.png'); icons['C2 전체 3D'].save(f'{OUT}/C2_full.png')
W, H = 1360, 760
sheet = Image.new('RGB', (W, H), (246, 244, 238)); sd = ImageDraw.Draw(sheet)
for i, (k, im) in enumerate(icons.items()):
    x = 40 + i*440
    big = finish(im).resize((380,380), Image.LANCZOS); sheet.paste(big, (x, 40), big)
    sd.text((x, 440), k, font=font(36, 6), fill=(40,40,40))
    sd.rounded_rectangle([x, 500, x+380, 720], radius=24, fill=(30, 34, 48))
    small = finish(im).resize((120,120), Image.LANCZOS); sheet.paste(small, (x+40, 530), small)
    sd.text((x+100, 685), '깨방', font=font(22,4), fill=(255,255,255), anchor='mm')
    tiny = finish(im).resize((60,60), Image.LANCZOS); sheet.paste(tiny, (x+230, 560), tiny)
    sd.text((x+260, 640), '실제 크기', font=font(18,2), fill=(180,180,190), anchor='mm')
sheet.save(f'{OUT}/sheet_c3d.png')
