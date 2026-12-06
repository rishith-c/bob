"""Turn a rec.py capture into takes the cut can use.

python3.12 assemble.py RECDIR [NAME]        (NAME defaults to 'app')

Writes, all starting at the first captured frame (t = 0):
  takes/NAME.mp4       the Bob window at 1920x1080, 30 fps, with Bob's real voice lines and the push-to-talk clips
                       placed where the app played them
  takes/NAME_cam.mp4   the overhead camera feed the app showed, on the same clock (if it was captured)
and prints when each Bob line and each mic clip starts, so edit.py can point slots at the take:
  shot('plan', 'slot', 13.0, slot='plan', take='app', take_in=41.2, ...)
"""
import glob, json, os, sys
import numpy as np
from film import FF, SR, TAKES, WORK, ff, load, write_wav

rec = sys.argv[1]
name = sys.argv[2] if len(sys.argv) > 2 else 'app'

# ---- picture: the screencast frames, held for as long as each one was on screen, resampled to a steady 30 fps
frames = sorted(glob.glob(f'{rec}/frames/*.jpg'), key=lambda p: int(os.path.basename(p)[:-4]))
ts = [int(os.path.basename(p)[:-4]) for p in frames]
t0, t1 = ts[0], ts[-1] + 33
lst = f'{WORK}/{name}-frames.txt'
with open(lst, 'w') as f:
    for p, a, b in zip(frames, ts, ts[1:] + [t1]):
        f.write(f"file '{p}'\nduration {(b - a) / 1000:.3f}\n")
    f.write(f"file '{frames[-1]}'\n")
total = (t1 - t0) / 1000

# ---- sound: every clip placed by the page's own playing/pause/ended times
ev = [json.loads(l) for l in open(f'{rec}/events.jsonl')]
out = np.zeros(int((total + 1) * SR), np.float32)
lines = []


def put(a, at):
    i = int(at * SR)
    if i < 0:
        a, i = a[-i:], 0
    a = a[:len(out) - i]
    out[i:i + len(a)] += a


for clip in sorted(glob.glob(f'{rec}/audio/*.mp3')):
    cid = os.path.basename(clip)[:-4]
    a = load(clip)
    mine = sorted((e for e in ev if e.get('id') == cid and e['k'] in ('playing', 'pause', 'ended')), key=lambda e: e['t'])
    start = None
    for e in mine:
        if e['k'] == 'playing':
            start = e
        elif start:
            ct, dur = start['ct'], (e['t'] - start['t']) / 1000
            put(a[int(ct * SR): int((ct + dur) * SR)], (start['t'] - t0) / 1000)
            lines.append(((start['t'] - t0) / 1000, dur, 'Bob', cid))
            start = None
    if start:   # still playing when the capture stopped
        put(a[int(start['ct'] * SR):], (start['t'] - t0) / 1000)
        lines.append(((start['t'] - t0) / 1000, len(a) / SR - start['ct'], 'Bob', cid))

for e in ev:
    if e['k'] == 'mic':
        p = glob.glob(f"{rec}/mic/{e['id']}.*")
        if p:
            put(load(p[0]), (e['t0'] - t0) / 1000)
            lines.append(((e['t0'] - t0) / 1000, (e['t1'] - e['t0']) / 1000, 'mic', e['id']))

pk = np.max(np.abs(out)) + 1e-9
if pk > 0.95:
    out *= 0.95 / pk
wav = f'{WORK}/{name}-sound.wav'
write_wav(wav, out[:int(total * SR)])

dst = os.path.join(TAKES, f'{name}.mp4')
ff('-f', 'concat', '-safe', '0', '-i', lst, '-i', wav,
   '-vf', 'scale=1920:1080:force_original_aspect_ratio=decrease:flags=lanczos,pad=1920:1080:(ow-iw)/2:(oh-ih)/2,fps=30',
   '-c:v', 'libx264', '-preset', 'medium', '-crf', '16', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '192k',
   '-t', f'{total:.3f}', dst)
print(f'wrote {dst}  {total:.1f} s  {len(frames)} frames')

# ---- the overhead camera: every 20 s chunk laid on the same clock (t = 0 is the first window frame), black between
cams = sorted((e for e in ev if e['k'] == 'cam'), key=lambda e: e['t0'])
if cams:
    cdst = os.path.join(TAKES, f'{name}_cam.mp4')
    args, chain, last = [], '', '[0]'
    args += ['-f', 'lavfi', '-i', f'color=c=black:s=1920x1080:r=30:d={total:.3f}']
    for k, c in enumerate(cams, 1):
        src = glob.glob(f"{rec}/cam/{c['t0']}.*")[0]
        off = (c['t0'] - t0) / 1000
        args += ['-i', src]
        chain += (f"[{k}]scale=1920:1080:force_original_aspect_ratio=decrease,pad=1920:1080:(ow-iw)/2:(oh-ih)/2,"
                  f"setpts=PTS-STARTPTS+{max(off, 0):.3f}/TB[c{k}];{last}[c{k}]overlay=eof_action=pass[o{k}];")
        last = f'[o{k}]'
    ff(*args, '-filter_complex', chain + f'{last}format=yuv420p,fps=30[v]', '-map', '[v]', '-an', '-c:v', 'libx264',
       '-preset', 'medium', '-crf', '17', '-t', f'{total:.3f}', cdst)
    print(f'wrote {cdst}  from {len(cams)} camera chunks')

print('\nwho speaks when (seconds into the take):')
for at, d, who, i in sorted(lines):
    print(f'  {at:7.2f}  {d:5.1f} s  {who}')
