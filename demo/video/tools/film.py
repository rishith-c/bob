"""Bob demo film: the edit, as code. Renders demo/video/bob-demo.mp4 (1920x1080, 30 fps, H.264, AAC).

python3.12 film.py            render the whole film (shots are cached in WORK/seg, so a change re-renders only that shot)
python3.12 film.py --stills   also write a contact sheet of the cut (WORK/sheet.jpg)

Every shot the team still has to film is a SLOT. A slot renders as a plain card that says what to film, until a file
named after it is dropped into demo/video/takes/ (for example takes/faces1.mov). Then the real take is used, with its
own sound. A slot can also name a shared take and an in-point (take='app', take_in=12.4): the demo capture is one file.

Needs: Python 3.12 with Pillow and numpy (the python.org framework build has both) and an ffmpeg with libx264
(the imageio-ffmpeg binary; Homebrew's ffmpeg is broken on this Mac).
"""
import hashlib, json, os, subprocess, sys, wave
import numpy as np
from PIL import Image, ImageDraw, ImageFont

HERE = os.path.dirname(os.path.abspath(__file__))
VIDEO = os.path.dirname(HERE)                                     # demo/video
REPO = os.path.dirname(os.path.dirname(VIDEO))
M = os.environ.get('BOB_MEDIA', os.path.expanduser('~/Movies/bob-film/media'))   # downloaded media (not in git)
WORK = os.environ.get('BOB_WORK', os.path.expanduser('~/Movies/bob-film/work'))
TAKES = os.path.join(VIDEO, 'takes')
FF = os.environ.get('FFMPEG', '/Library/Frameworks/Python.framework/Versions/3.12/lib/python3.12/site-packages/'
                    'imageio_ffmpeg/binaries/ffmpeg-macos-aarch64-v7.1')
W, H, FPS, SR = 1920, 1080, 30, 48000
ROLLO = f'{M}/archive/LeaveItt1940.mpeg'
SF = '/System/Library/Fonts/SFNS.ttf'
CASLON = '/System/Library/Fonts/Supplemental/BigCaslon.ttf'   # 1940 intertitles
ORANGE = (255, 138, 31)   # Bob
MASCOT = os.path.join(REPO, 'web/assets/bob-mascot.png')
for d in (WORK, f'{WORK}/seg', f'{WORK}/img', TAKES):
    os.makedirs(d, exist_ok=True)


def ff(*args):
    r = subprocess.run([FF, '-hide_banner', '-loglevel', 'error', '-y', *args], capture_output=True, text=True)
    if r.returncode:
        raise SystemExit(f'ffmpeg failed: {" ".join(args)[:400]}\n{r.stderr[-2000:]}')


def font(size, weight=500):
    f = ImageFont.truetype(SF, size)
    f.set_variation_by_axes([100, min(max(size / 2, 17), 96), 400, weight])   # width, optical size, grade, weight
    return f


def smart(text):
    """Straight quotes to curly ones, for anything drawn on screen."""
    out, opened = [], False
    for i, c in enumerate(text):
        if c == '"':
            out.append('\u201d' if opened else '\u201c'); opened = not opened
        elif c == "'":
            out.append('\u2019' if i and text[i - 1].isalnum() else '\u2018')
        else:
            out.append(c)
    return ''.join(out)


def wrap(dr, text, f, maxw):
    text = smart(text)
    lines, cur = [], ''
    for w in text.split():
        t = (cur + ' ' + w).strip()
        if dr.textlength(t, font=f) > maxw and cur:
            lines.append(cur); cur = w
        else:
            cur = t
    return lines + ([cur] if cur else [])


# ---------------------------------------------------------------- the look
# Acts 1 and 2 and the ending are framed in 2.39:1 scope (1920x804 inside the 1080 frame). When Bob arrives the bars
# open to the full 16:9 frame: the past and the confusion are cinema, Bob is now.
SH = 804                     # scope picture height
TOP = (H - SH) // 2          # 138 px bars
LETTER = f"pad={W}:{H}:0:{TOP}:black"
BW, BH = 632, 265            # the 2.39 band cut from the 640x480 film frame

# The 1940 film as a silver print: neutral black-and-white, deep blacks, highlights that bloom (halation), fine grain
# laid on at full resolution so the 3x upscale reads as film rather than soft video. No sepia, no flicker, no heavy
# vignette.
SILVER = ("format=yuv420p,eq=contrast=1.18:brightness=-0.025:saturation=0,"
          "curves=master='0/0 0.06/0.02 0.5/0.5 0.94/0.98 1/1',"
          "split[sa][sb];[sb]lutyuv=y='if(gt(val,190),val,16)',gblur=sigma=18[sh];"
          "[sa][sh]blend=all_mode=screen:all_opacity=0.28,"
          "colorbalance=rs=-0.01:bs=0.025:rh=0.015:bh=-0.01,noise=c0s=11:c0f=t+u,vignette=PI/7")
# today, on a phone, before Bob: true colour pulled a little toward night, the same fine grain
TODAY = ("format=yuv420p,eq=contrast=1.08:saturation=0.82:brightness=-0.02,"
         "colorbalance=rs=-0.02:bs=0.03:rh=0.03:bh=-0.02,noise=c0s=6:c0f=t+u,vignette=PI/6")
CLEAN = "format=yuv420p"
MODERN = "format=yuv420p,eq=contrast=1.06:saturation=0.92,noise=c0s=5:c0f=t+u"   # today's real footage in the montage


def framed(s, w, h):
    """Fill w x h from a take: zoom (>1 = tighter), then place the crop at x, y (0..1, 0.5 = centre)."""
    z = s.get('zoom', 1.0)
    return (f"scale={round(w * z)}:{round(h * z)}:force_original_aspect_ratio=increase:flags=lanczos,"
            f"crop={w}:{h}:(iw-{w})*{s.get('x', 0.5)}:(ih-{h})*{s.get('y', 0.5)}")


def push_filter(dur, amount, w=W, h=H):
    """A slow push-in: scale up over the shot, keep the centre."""
    if not amount:
        return f'scale={w}:{h}:flags=lanczos'
    return (f"scale=w='{w}*(1+{amount}*t/{dur})':h='{h}*(1+{amount}*t/{dur})':eval=frame:flags=lanczos,"
            f"crop={w}:{h}")


def band(y):
    """The scope band of a 640x480 frame at height y (0 top .. 1 bottom), with a pixel of gate weave."""
    y0 = 1 + (480 - BH - 2) * y
    return (f"crop={BW}:{BH}:4+0.9*sin(2*PI*t*1.3)+0.5*sin(2*PI*t*3.7):"
            f"{y0:.1f}+0.7*sin(2*PI*t*1.1+1)+0.3*sin(2*PI*t*4.3)")


FFPROBE_FF = FF


def enc(*args, crf=14):
    ff(*args, '-an', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', str(crf), '-pix_fmt', 'yuv420p',
       '-r', str(FPS))


# ---------------------------------------------------------------- shot renderers
def seg_path(shot):
    key = json.dumps(shot, sort_keys=True) + '|v8'
    take = take_file(shot.get('take') or shot.get('slot'))
    if take:
        key += f'|{take}|{os.path.getmtime(take)}'
    sp = take_file(shot['split']) if shot.get('split') else None
    if sp:
        key += f'|{sp}|{os.path.getmtime(sp)}'
    return f"{WORK}/seg/{shot.get('id', 'x')}-{hashlib.md5(key.encode()).hexdigest()[:10]}.mp4"


def take_file(slot):
    if not slot:
        return None
    for f in sorted(os.listdir(TAKES)):
        if os.path.splitext(f)[0] == slot:
            return os.path.join(TAKES, f)
    return None


def render_archive(s, out):
    d = s['dur']
    vf = (f"yadif=0:-1:0,scale=640:480:flags=lanczos,setsar=1,fps={FPS},{band(s.get('y', 0.4))},"
          f"{push_filter(d, s.get('push', 0.03), BW, BH)},scale={W}:{SH}:flags=lanczos,unsharp=5:5:0.6,"
          f"{SILVER},{LETTER}")
    enc('-ss', str(s['src_in']), '-t', str(d + 0.2), '-i', s.get('src', ROLLO), '-vf', vf, '-t', str(d), out)


def lamp(im, cx=0.42, cy=0.45):
    """A page on a desk at night: lit by one warm lamp, falling off to the edges, sharp only in a band (macro)."""
    import numpy as np
    w, h = im.size
    a = np.asarray(im).astype(np.float32) / 255
    yy, xx = np.mgrid[0:h, 0:w]
    r = np.sqrt(((xx / w - cx) * 1.6) ** 2 + ((yy / h - cy) * 1.1) ** 2)
    light = np.clip(1.08 - 1.15 * r ** 1.6, 0.12, 1.0)[..., None]
    a = a * light * np.array([1.0, 0.93, 0.80]) * 0.92
    lit = Image.fromarray((np.clip(a, 0, 1) * 255).astype(np.uint8))
    from PIL import ImageFilter
    soft = lit.filter(ImageFilter.GaussianBlur(9))
    m = np.clip((np.abs(yy / h - cy) - 0.16) / 0.22, 0, 1)
    return Image.composite(soft, lit, Image.fromarray((m * 255).astype(np.uint8)))


def render_image(s, out):
    """A datasheet page in the dark: crop = (x0, y0, x1, y1) fractions of the page; lamp-lit, slow push and drift."""
    d = s['dur']
    im = Image.open(s['img']).convert('RGB')
    x0, y0, x1, y1 = s.get('crop', (0, 0, 1, 1))
    im = im.crop((int(x0 * im.width), int(y0 * im.height), int(x1 * im.width), int(y1 * im.height)))
    sc = max(W / im.width, SH / im.height) * 1.15
    im = im.resize((int(im.width * sc), int(im.height * sc)), Image.LANCZOS)
    im = lamp(im, *s.get('light', (0.42, 0.45)))
    tmp = f"{WORK}/img/{os.path.basename(out)}.png"
    im.save(tmp)
    a, dx = s.get('push', 0.06), s.get('drift', 0.0)
    vf = (f"scale=w='iw*(1+{a}*t/{d})':h='ih*(1+{a}*t/{d})':eval=frame,"
          f"crop={W}:{SH}:'(iw-{W})/2+{dx}*{W}*t/{d}':'(ih-{SH})/2',"
          f"format=yuv420p,noise=c0s=7:c0f=t+u,gblur=sigma=14:enable='lt(t,0.034)',{LETTER}")
    enc('-loop', '1', '-framerate', str(FPS), '-t', str(d), '-i', tmp, '-vf', vf, '-t', str(d), out)


def card_png(path, s, h):
    """A slot until its take exists: what to film and how, large and left-aligned, on near-black, h tall."""
    im = Image.new('RGB', (W, h), (16, 16, 16))
    dr = ImageDraw.Draw(im)
    x = 160
    rows = []
    for text, sz, wt, col in ((s['what'], 60, 600, (240, 240, 240)), (s.get('how', ''), 32, 400, (150, 150, 150))):
        f = font(sz, wt)
        rows += [(t, f, sz, col) for t in wrap(dr, text, f, W - 2 * x)] + [('', f, sz * 0.5, col)]
    y = h / 2 - sum(sz * 1.25 for *_, sz, _ in rows) / 2 - 30
    for t, f, sz, col in rows:
        dr.text((x, y), t, font=f, fill=col)
        y += sz * 1.25
    f = font(26, 400)
    dr.text((x, h - 150), f"To film: takes/{s['slot']}.mov", font=f, fill=(110, 110, 110))
    lab = f"{s['dur']:g} s"
    dr.text((W - x - dr.textlength(lab, font=f), h - 150), lab, font=f, fill=(110, 110, 110))
    dr.rectangle((x, h - 100, W - x, h - 97), fill=(44, 44, 44))
    im.save(path)


def intertitle_png(path, s):
    """A slot inside the 1940 montage: a period intertitle in scope, until the face is filmed."""
    im = Image.new('RGB', (W, SH), (8, 8, 8))
    dr = ImageDraw.Draw(im)
    f1, f2 = ImageFont.truetype(CASLON, 92), ImageFont.truetype(CASLON, 40)
    rows = [(t, f1, 112) for t in wrap(dr, s['what'], f1, 1300)] + [('', f2, 26)] + \
           [(t, f2, 54) for t in wrap(dr, s.get('how', ''), f2, 1300)]
    y = SH / 2 - sum(h for *_, h in rows) / 2
    for t, f, h in rows:
        dr.text(((W - dr.textlength(t, font=f)) / 2, y), t, font=f, fill=(225, 225, 225))
        y += h
    im.save(path)


def open_bars(src, out):
    """Bob's first shot: the scope bars slide off the frame over 1.2 s, easing out."""
    p = "(1-pow(1-min(t/1.2,1),3))"
    bar = f"color=c=black:s={W}x{TOP}:r={FPS}"
    enc('-i', src, '-f', 'lavfi', '-i', bar, '-f', 'lavfi', '-i', bar, '-filter_complex',
        f"[0][1]overlay=x=0:y='-{TOP}*{p}':eval=frame:shortest=1[a];"
        f"[a][2]overlay=x=0:y='{H - TOP}+{TOP}*{p}':eval=frame:shortest=1,format=yuv420p", out)


def render_slot(s, out):
    take = take_file(s.get('take') or s['slot'])
    d = s['dur']
    full = s.get('frame') == 'full'
    if take:
        if s.get('look') == 'film':      # a face inside the 1940 montage: brought down to the film's detail, silvered
            vf = (f"fps={FPS},{framed(s, BW, BH)},"
                  f"{push_filter(d, s.get('push', 0.03), BW, BH)},scale={W}:{SH}:flags=lanczos,{SILVER},{LETTER}")
        elif full:                       # Bob, now: the whole frame, true colour
            vf = (f"fps={FPS},{framed(s, W, H)},"
                  f"{push_filter(d, s.get('push', 0))},{s.get('grade', CLEAN)}")
        else:                            # today, before Bob: scope, pulled toward night
            vf = (f"fps={FPS},{framed(s, W, SH)},"
                  f"{push_filter(d, s.get('push', 0.02), W, SH)},{s.get('grade', TODAY)},{LETTER}")
        if s.get('split') and take_file(s['split']):
            # split screen: the real desk (overhead camera, left half) beside Bob's screen (right half), same clock
            cam = take_file(s['split'])
            fc = (f"[0]fps={FPS},scale={W}:{H}:flags=lanczos,crop={W // 2}:{H}:{W // 4}:0[app];"
                  f"[1]fps={FPS},scale={W}:{H}:force_original_aspect_ratio=increase:flags=lanczos,crop={W}:{H},"
                  f"crop={W // 2}:{H}:{W // 4}:0[desk];[desk][app]hstack=2,drawbox=x={W // 2 - 1}:y=0:w=2:h={H}:"
                  f"color=black:t=fill,format=yuv420p[v]")
            ti = str(s.get('take_in', 0))
            si = str(s.get('split_in', s.get('take_in', 0)))
            if s.get('split_fit'):   # a phone clip of the real build: play all of it, sped up or slowed to fill d
                ln = float(subprocess.run([FFPROBE_FF, '-i', cam], capture_output=True, text=True).stderr
                           .split('Duration: ')[1].split(',')[0].split(':')[-1]) + 60 * float(
                    subprocess.run([FFPROBE_FF, '-i', cam], capture_output=True, text=True).stderr
                    .split('Duration: ')[1].split(',')[0].split(':')[-2]) - float(si)
                fc = fc.replace('[1]fps=', f'[1]setpts=PTS*{d / ln:.4f},fps=')
                enc('-ss', ti, '-t', str(d + 0.2), '-i', take, '-ss', si, '-i', cam,
                    '-filter_complex', fc, '-map', '[v]', '-t', str(d), out)
                return
            enc('-ss', ti, '-t', str(d + 0.2), '-i', take, '-ss', si, '-t', str(d + 0.2), '-i', cam,
                '-filter_complex', fc, '-map', '[v]', '-t', str(d), out)
            return
        enc('-ss', str(s.get('take_in', 0)), '-t', str(d + 0.2), '-i', take, '-vf', vf, '-t', str(d), out)
        return
    png = f"{WORK}/img/{s['slot']}.png"
    if s.get('look') == 'film':
        intertitle_png(png, s)
        enc('-loop', '1', '-framerate', str(FPS), '-t', str(d), '-i', png, '-vf', f"{SILVER},{LETTER}",
            '-t', str(d), out)
        return
    h = H if full else SH
    card_png(png, s, h)
    # the orange line fills over the slot's length, so the rough cut shows how long each shot runs
    L = W - 320
    bar = f"color=c=0x{ORANGE[0]:02x}{ORANGE[1]:02x}{ORANGE[2]:02x}:s={L}x4:r={FPS}:d={d}"
    post = '' if full else f",{LETTER}"
    enc('-loop', '1', '-framerate', str(FPS), '-t', str(d), '-i', png, '-f', 'lavfi', '-i', bar,
        '-filter_complex', f"[0][1]overlay=x='160-{L}+{L}*t/{d}':y={h - 100}:shortest=1,"
                           f"drawbox=x=0:y={h - 100}:w=160:h=4:color=0x101010:t=fill,format=yuv420p{post}",
        '-t', str(d), out, crf=18)


def render_color(s, out):
    """Flat colour: black, or a white flash that burns out to black (the flash takes the whole frame)."""
    d = s['dur']
    src = f"color=c={'white' if s.get('flash') else 'black'}:s={W}x{H}:r={FPS}:d={d}"
    vf = f"format=yuv420p,fade=t=out:st=0.07:d={d - 0.07}" if s.get('flash') else 'format=yuv420p'
    enc('-f', 'lavfi', '-i', src, '-vf', vf, '-t', str(d), out)


def render_end(s, out):
    """End card in scope: the mascot and the line; the credit sits in the lower bar, never over the picture."""
    im = Image.new('RGB', (W, H), (0, 0, 0))
    pic = Image.new('RGB', (W, SH), (10, 10, 10))
    m = Image.open(MASCOT).convert('RGBA')
    mh = 330
    m = m.resize((int(m.width * mh / m.height), mh), Image.LANCZOS)
    dr = ImageDraw.Draw(pic)
    f = font(104, 600)
    text = s.get('text', 'Build it with Bob.')
    tw = dr.textlength(text, font=f)
    gap = 64
    x = (W - (m.width + gap + tw)) / 2
    pic.paste(m, (int(x), int(SH / 2 - mh / 2 - 8)), m)
    ty = SH / 2 - (100 if s.get('sub') else 66)
    dr.text((x + m.width + gap, ty), text, font=f, fill=(238, 238, 238))
    if s.get('sub'):
        fs = font(34, 400)
        for k, t in enumerate(l for part in s['sub'].split('\n') for l in wrap(dr, part, fs, tw + 400)):
            dr.text((x + m.width + gap, ty + 140 + k * 46), t, font=fs, fill=(160, 160, 160))
    im.paste(pic, (0, TOP))
    if s.get('credit'):
        dr2 = ImageDraw.Draw(im)
        fc = font(22, 400)
        lines = s['credit'].split('\n')
        y0 = TOP + SH + (TOP - 34 * len(lines)) / 2
        for k, t in enumerate(lines):
            cw = dr2.textlength(t, font=fc)
            dr2.text(((W - cw) / 2, y0 + k * 34), t, font=fc, fill=(120, 120, 120))
    png = f"{WORK}/img/end.png"
    im.save(png)
    d = s['dur']
    vf = (f"format=yuv420p,noise=c0s=8:c0f=t+u,fade=t=in:st=0:d=0.5,fade=t=out:st={d - 0.9}:d=0.9")
    enc('-loop', '1', '-framerate', str(FPS), '-t', str(d), '-i', png, '-vf', vf, '-t', str(d), out)


def render_type(s, out):
    """A title card for the launch film: one confident line, full frame, white on black, a short fade in."""
    im = Image.new('RGB', (W, H), (0, 0, 0))
    dr = ImageDraw.Draw(im)
    f = font(s.get('size', 118), 600)
    lines = wrap(dr, s['text'], f, W - 360)
    lh = s.get('size', 118) * 1.12
    y = H / 2 - lh * len(lines) / 2 - 10
    for t in lines:
        dr.text(((W - dr.textlength(t, font=f)) / 2, y), t, font=f, fill=(245, 245, 245))
        y += lh
    if s.get('sub'):
        fs = font(40, 400)
        dr.text(((W - dr.textlength(smart(s['sub']), font=fs)) / 2, y + 24), smart(s['sub']), font=fs, fill=(150, 150, 150))
    png = f"{WORK}/img/type-{hashlib.md5(json.dumps(s, sort_keys=True).encode()).hexdigest()[:8]}.png"
    im.save(png)
    d = s['dur']
    enc('-loop', '1', '-framerate', str(FPS), '-t', str(d), '-i', png,
        '-vf', f"format=yuv420p,fade=t=in:st=0:d=0.2,fade=t=out:st={d - 0.12}:d=0.12", '-t', str(d), out)


def render_slot_maybe_open(s, out):
    if not s.get('open'):
        return render_slot(s, out)
    tmp = out + '.closed.mp4'
    render_slot(s, tmp)
    open_bars(tmp, out)
    os.replace(tmp, f"{WORK}/img/last-closed.mp4")


RENDER = {'archive': render_archive, 'image': render_image, 'slot': render_slot_maybe_open, 'color': render_color, 'type': render_type,
          'end': render_end}


# ---------------------------------------------------------------- sound
def load(path, src_in=0.0, dur=None):
    """Decode any audio file to mono float32 at SR (cached as WAV)."""
    key = hashlib.md5(f'{path}|{os.path.getmtime(path)}'.encode()).hexdigest()[:10]
    wav = f'{WORK}/img/a-{key}.wav'
    if not os.path.exists(wav):
        ff('-i', path, '-vn', '-ac', '1', '-ar', str(SR), '-c:a', 'pcm_s16le', wav)
    w = wave.open(wav)
    a = np.frombuffer(w.readframes(w.getnframes()), np.int16).astype(np.float32) / 32768
    i0 = int(src_in * SR)
    return a[i0: i0 + int(dur * SR)] if dur else a[i0:]


def env(a, fi, fo):
    a = a.copy()
    n = len(a)
    fi, fo = min(int(fi * SR), n), min(int(fo * SR), n)
    if fi:
        a[:fi] *= np.linspace(0, 1, fi) ** 2
    if fo:
        a[n - fo:] *= np.linspace(1, 0, fo) ** 2
    return a


def mix(events, total, music=None):
    """events: dicts with file, src_in, dur, at, db, fi, fo, bus ('fx' or 'voice'). music: list of the same,
    ducked under the voice bus."""
    out = {'fx': np.zeros(int(total * SR) + SR, np.float32), 'voice': np.zeros(int(total * SR) + SR, np.float32),
           'music': np.zeros(int(total * SR) + SR, np.float32)}
    for e in events + [dict(m, bus='music') for m in (music or [])]:
        a = load(e['file'], e.get('src_in', 0), e.get('dur'))
        a = env(a, e.get('fi', 0.01), e.get('fo', 0.02)) * 10 ** (e.get('db', 0) / 20)
        i = int(e['at'] * SR)
        b = out[e.get('bus', 'fx')]
        n = min(len(a), len(b) - i)
        if n > 0:
            b[i:i + n] += a[:n]
    # duck the music under any voice: 10 dB, 120 ms attack, 600 ms release
    v = np.abs(out['voice'])
    k = int(0.05 * SR)
    lvl = np.convolve(v, np.ones(k) / k, 'same')
    gate = (lvl > 0.01).astype(np.float32)
    att, rel = 1 - np.exp(-1 / (0.12 * SR)), 1 - np.exp(-1 / (0.6 * SR))
    g = np.zeros_like(gate)
    s = 0.0
    for i in range(0, len(gate), 64):          # coarse envelope follower, fast enough in numpy-free loop
        tgt = gate[i]
        s += (tgt - s) * (att if tgt > s else rel) * 64
        s = min(max(s, 0.0), 1.0)
        g[i:i + 64] = s
    duck = 10 ** (-10 * g / 20)
    m = out['fx'] + out['voice'] + out['music'] * duck
    return m[:int(total * SR)]


def lufs(a):
    """Integrated loudness, EBU R128, measured by ffmpeg's ebur128 filter."""
    p = f'{WORK}/lufs.wav'
    write_wav(p, a)
    r = subprocess.run([FF, '-hide_banner', '-nostats', '-i', p, '-af', 'ebur128', '-f', 'null', '-'],
                       capture_output=True, text=True).stderr
    return float(r.rsplit('I:', 1)[1].split('LUFS')[0])


def loudness_normalise(a, target=-16.0):
    """Integrated loudness (EBU R128) to the target, soft peak limit at -1 dBFS; twice, since limiting lowers it."""
    a = a / (np.max(np.abs(a)) + 1e-9) * 0.5
    for _ in range(2):
        a = a * 10 ** ((target - lufs(a)) / 20)
        a = np.where(np.abs(a) > 0.7, np.sign(a) * (0.7 + 0.19 * np.tanh((np.abs(a) - 0.7) / 0.19)), a)
    return a


def write_wav(path, a):
    a = np.clip(a, -1, 1)
    st = np.repeat((a * 32767).astype(np.int16)[:, None], 2, axis=1)
    w = wave.open(path, 'wb')
    w.setnchannels(2); w.setsampwidth(2); w.setframerate(SR)
    w.writeframes(st.tobytes())
    w.close()


# ---------------------------------------------------------------- build
def build(shots, events, music, out):
    t = 0.0
    segs = []
    for s in shots:
        s['at'] = round(t, 3)
        p = seg_path(s)
        if not os.path.exists(p):
            print('render', s.get('id'), s['kind'], s['dur'], flush=True)
            RENDER[s['kind']](s, p + '.part.mp4')
            os.rename(p + '.part.mp4', p)
        segs.append(p)
        t += s['dur']
    total = t
    lst = f'{WORK}/concat.txt'
    open(lst, 'w').write(''.join(f"file '{p}'\n" for p in segs))
    pic = f'{WORK}/picture.mp4'
    ff('-f', 'concat', '-safe', '0', '-i', lst, '-c', 'copy', pic)
    # sound events can be tied to a shot: at = shot start + offset
    by_id = {s['id']: s for s in shots if 'id' in s}
    events = [e for e in events if e.get('shot', '') in by_id or 'shot' not in e]
    music = [e for e in music if e.get('shot', '') in by_id or 'shot' not in e]
    for e in events + music:
        if 'shot' in e:
            e['at'] = by_id[e['shot']]['at'] + e.get('off', 0)
    # a real take brings its own sound (our voices, Bob from the room, the servo) unless the shot says mute
    for s in shots:
        take = s['kind'] == 'slot' and take_file(s.get('take') or s['slot'])
        if take and not s.get('mute'):
            events.append(dict(file=take, src_in=s.get('take_in', 0), dur=s['dur'], at=s['at'],
                               db=s.get('take_db', 0), bus='voice', fi=0.02, fo=0.04))
    a = loudness_normalise(mix(events, total, music))
    wav = f'{WORK}/mix.wav'
    write_wav(wav, a)
    ff('-i', pic, '-i', wav, '-map', '0:v', '-map', '1:a', '-c:v', 'libx264', '-preset', 'slow', '-crf', '20',
       '-pix_fmt', 'yuv420p', '-movflags', '+faststart', '-c:a', 'aac', '-b:a', '192k', '-shortest', out + '.part.mp4')
    os.replace(out + '.part.mp4', out)
    json.dump({'total': total, 'shots': [{k: v for k, v in s.items()} for s in shots]},
              open(f'{WORK}/timeline.json', 'w'), indent=1)
    print(f'wrote {out}  {total:.2f} s  {len(shots)} shots', flush=True)
    return total


def sheet(shots, out, cols=8):
    pic = f'{WORK}/picture.mp4'
    tiles = []
    for s in shots:
        tm = s['at'] + s['dur'] / 2
        p = f"{WORK}/img/still-{s['at']:.2f}.jpg"
        ff('-ss', f'{tm:.3f}', '-i', pic, '-frames:v', '1', '-vf', 'scale=320:180', p)
        tiles.append((p, s))
    rows = (len(tiles) + cols - 1) // cols
    S = Image.new('RGB', (cols * 320, rows * 206), (40, 40, 40))
    dr = ImageDraw.Draw(S)
    f = font(14, 400)
    for i, (p, s) in enumerate(tiles):
        x, y = (i % cols) * 320, (i // cols) * 206
        S.paste(Image.open(p), (x, y))
        dr.text((x + 4, y + 184), f"{s['at']:6.2f}  {s.get('id', '')}  {s['dur']}s", font=f, fill=(220, 220, 220))
    S.save(out)
    print('sheet', out)


if __name__ == '__main__':
    sys.path.insert(0, HERE)
    from edit import SHOTS, EVENTS, MUSIC
    out = os.path.join(VIDEO, 'bob-demo.mp4')
    if '--final' in sys.argv:   # the submittable cut: no cards. A slot with no take uses its fallback or is dropped
        keep = []
        for sh in SHOTS:
            if sh['kind'] == 'slot' and not take_file(sh.get('take') or sh['slot']):
                if sh.get('fallback'):
                    keep.append(dict(sh['fallback'], id=sh['id']))
                continue
            keep.append(sh)
        SHOTS = keep
    build(SHOTS, EVENTS, MUSIC, out)
    if '--stills' in sys.argv:
        sheet(SHOTS, f'{WORK}/sheet.jpg')
