import math, sys
sys.path.insert(0, sys.argv[1])
import np
exec(open(sys.argv[1] + '/make_c3d.py').read().split('# C1:')[0].replace('import np\n', ''))  # 공용 함수만 가져옴


def finish(im):
    m = Image.new('L', (S,S), 0); ImageDraw.Draw(m).rounded_rectangle([0,0,S-1,S-1], radius=220, fill=255)
    out = Image.new('RGBA', (S,S), (0,0,0,0)); out.paste(im, (0,0), m); return out

PALETTES = {
  'red':    dict(bg=(255, 92, 92),  a=(255,255,255), b=(255,212,59), body=(60,52,86), scr=(140,200,255), scr2=(205,232,255), pad=(60,110,200)),
  'yellow': dict(bg=(255, 212, 59), a=(255,255,255), b=(240,72,72),  body=(60,52,86), scr=(140,200,255), scr2=(205,232,255), pad=(60,110,200)),
}

def phone_c(d, cam, center, rot, P):
    draw_box(d, cam, center, (1.9, 3.4, 0.32), rot, P['body'], front=INK, outline=10)
    c = np.array(center, float)
    fp = lambda x, y: cam.p(rot @ np.array([x, y, 0.17]) + c)[0]
    d.polygon([fp(-0.78,-1.48), fp(0.78,-1.48), fp(0.78,1.48), fp(-0.78,1.48)], fill=P['scr'])
    d.polygon([fp(-0.78,0.55), fp(-0.15,1.48), fp(0.25,1.48), fp(-0.78,0.1)], fill=P['scr2'])
    pad = [fp(-0.5,-0.32), fp(0.5,-0.32), fp(0.5,0.32), fp(-0.5,0.32)]
    d.line(pad + [pad[0]], fill=P['pad'], width=9)

def ball_c(d, x, y, r, P):
    col = P['b'] if P['b'] == (255,212,59) else (255,212,59)
    d.ellipse([x-r,y-r,x+r,y+r], fill=(255,255,255) if P['bg']==(255,212,59) else (255,212,59), outline=INK, width=12)
    d.ellipse([x-r*0.5, y-r*0.62, x-r*0.08, y-r*0.25], fill=(255,248,220))

def C2(P):
    im = Image.new('RGBA', (S,S), P['bg']); d = ImageDraw.Draw(im)
    cam = Cam(-55, 128, 512, 560, dist=16)
    n = 14; Rr = 3.0; BRK = 12
    PH_C, PH_R = (0.25, 1.1, 0.45), R(-24, 10, -10)
    items = []
    for i in range(n):
        a = i*2*math.pi/n + 0.12
        pos = np.array([Rr*math.cos(a), -0.2, Rr*math.sin(a)])
        items.append(((cam.V @ pos)[2], 'brick', i, pos, R(-math.degrees(a) + 90, 0, 0)))
    items.append(((cam.V @ np.array(PH_C))[2], 'phone', 0, None, None))
    for depth, kind, i, pos, rot in sorted(items, key=lambda t: t[0]):
        if kind == 'phone':
            phone_c(d, cam, PH_C, PH_R, P); continue
        col = (P['a'], P['b'])[i % 2]
        if i == BRK:
            for (ox,oy,oz,s,ry) in [(-.5,.35,0,.5,20),(.35,.8,.1,.42,-30),(0,.15,.45,.36,50),(.55,0,-.3,.3,10),(-.2,1.05,-.2,.28,35)]:
                draw_box(d, cam, pos + np.array([ox,oy,oz]), (s, s*0.6, s*0.6), R(ry, ry, 0), P['b'], outline=6)
            brk = pos; continue
        draw_box(d, cam, pos, (1.25, 0.75, 0.5), rot, col, outline=9)
    # 공: 깨진 벽돌 → 폰 화면 가운데 를 잇는 선 위, 화면 가까이
    sc, _ = cam.p(np.array(PH_C) + PH_R @ np.array([0, 0, 0.17]))
    sp, _ = cam.p(brk + np.array([0, 0.4, 0]))
    t = 0.30
    bx, by = sc[0] + (sp[0]-sc[0])*t, sc[1] + (sp[1]-sc[1])*t
    ang = math.degrees(math.atan2(by-sp[1], bx-sp[0]))   # 진행 방향 (벽돌→폰)
    speed(d, bx, by, ang, length=170, gap=42)
    ball_c(d, bx, by, 60, P)
    global LAST; LAST = (sc, (bx, by), sp)
    return im

if __name__ == '__main__':
    OUT = sys.argv[1]
    res = {}
    for k, P in PALETTES.items():
        im = C2(P); im.save(f'{OUT}/C2_{k}_full.png'); res[k] = im
    W, H = 920, 760
    sheet = Image.new('RGB', (W, H), (246, 244, 238)); sd = ImageDraw.Draw(sheet)
    for i, (k, lab) in enumerate([('red', 'A 빨강'), ('yellow', 'B 노랑')]):
        im = res[k]; x = 40 + i*440
        big = finish(im).resize((380,380), Image.LANCZOS); sheet.paste(big, (x, 40), big)
        sd.text((x, 440), lab, font=font(36, 6), fill=(40,40,40))
        sd.rounded_rectangle([x, 500, x+380, 720], radius=24, fill=(30, 34, 48))
        small = finish(im).resize((120,120), Image.LANCZOS); sheet.paste(small, (x+40, 530), small)
        sd.text((x+100, 685), '깨룸', font=font(22,4), fill=(255,255,255), anchor='mm')
        tiny = finish(im).resize((60,60), Image.LANCZOS); sheet.paste(tiny, (x+230, 560), tiny)
        sd.text((x+260, 640), '실제 크기', font=font(18,2), fill=(180,180,190), anchor='mm')
    sheet.save(f'{OUT}/sheet_c2.png')
