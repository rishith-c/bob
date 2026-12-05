"""Procedural tiling texture maps (numpy + PIL): micro-surface normal maps and roughness, brushed metal."""
import numpy as np
from PIL import Image
rng = np.random.default_rng(7)

def _blur_wrap(a, r):
    if r <= 0: return a
    k = np.ones(2 * r + 1) / (2 * r + 1)
    for ax in (0, 1):
        a = sum(np.roll(a, i, ax) * k[i + r] for i in range(-r, r + 1))
    return a

def fbm(n, octaves=((1, 1.0), (2, .5), (4, .25), (8, .12))):
    h = np.zeros((n, n))
    for blur, amp in octaves:
        h += _blur_wrap(rng.standard_normal((n, n)), blur) * amp
    h -= h.mean(); return h / (np.abs(h).max() + 1e-9)

def normal_from_height(h, strength):
    dx = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) * strength
    dy = (np.roll(h, -1, 0) - np.roll(h, 1, 0)) * strength
    n = np.stack([-dx, dy, np.ones_like(h)], -1); n /= np.linalg.norm(n, axis=-1, keepdims=True)
    return Image.fromarray(((n * 0.5 + 0.5) * 255).astype(np.uint8), 'RGB')

def orm(rough, metal, ao=None):
    r = np.clip(rough, 0, 1); m = np.broadcast_to(metal, r.shape)
    a = np.ones_like(r) if ao is None else ao
    return Image.fromarray((np.stack([a, r, m], -1) * 255).astype(np.uint8), 'RGB')

def plastic(n=512, base_rough=0.5, var=0.06, bump=1.2):
    """moulded plastic: fine spark-erosion grain"""
    h = fbm(n, ((0, 1.0), (1, .6), (3, .25)))
    return normal_from_height(h, bump), orm(base_rough + var * h, 0.0)

def brushed(n=1024, base_rough=0.3, var=0.06, bump=2.0, axis=1):
    """brushed metal: streaks along one axis"""
    a = rng.standard_normal((n, n))
    k = 60
    a = sum(np.roll(a, i, axis) for i in range(-k, k + 1, 3)) / (2 * k / 3)
    a += 0.3 * _blur_wrap(rng.standard_normal((n, n)), 1)
    a -= a.mean(); a /= np.abs(a).max()
    return normal_from_height(a, bump), orm(base_rough + var * a, 1.0)

def rubber(n=256, base_rough=0.8):
    h = fbm(n, ((0, 1.0), (1, .5)))
    return normal_from_height(h, 1.6), orm(base_rough + 0.05 * h, 0.0)
