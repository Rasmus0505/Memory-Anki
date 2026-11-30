"""刷题流「粘土果冻」音效包。

全部来自音效库真实录音（samples/lib + tmp/audio-source-shatter，CC0），本地完成：
剪出单次击打 → 变速变调 → 低通去刺 → 叠层 → 小房间混响 → 起始响度统一 → 96 kbps 单声道 MP3。

运行：python tools/sound_design/build_quiz_clay.py
输出：apps/web/src/widgets/freestyle-scope-quiz/flow-feedback/sounds/*.mp3
"""

from __future__ import annotations

import subprocess
import sys
from pathlib import Path

import numpy as np
from scipy.io import wavfile
from scipy.signal import resample_poly

ROOT = Path(__file__).resolve().parent
sys.path.insert(0, str(ROOT))
import dsp  # noqa: E402

SR = dsp.SR
PROJECT = ROOT.parent.parent
LIB = ROOT / "samples" / "lib"
SHATTER_SRC = PROJECT / "tmp" / "audio-source-shatter"
OUT = PROJECT / "apps" / "web" / "src" / "widgets" / "freestyle-scope-quiz" / "flow-feedback" / "sounds"
IR = dsp.make_ir(0.7, 3.4, 0.006, 4200, seed=23)

_cache: dict[str, np.ndarray] = {}


def lib(name: str) -> np.ndarray:
    if name not in _cache:
        sr, d = wavfile.read(LIB / f"{name}.wav")
        x = d.astype(np.float64)
        if x.ndim == 2:
            x = x.mean(axis=1)
        if np.max(np.abs(x)) > 1.5:
            x /= 32768.0
        if sr != SR:
            x = resample_poly(x, SR, sr)
        _cache[name] = x
    return _cache[name]


def decode(path: Path) -> np.ndarray:
    raw = subprocess.run(
        ["ffmpeg", "-v", "error", "-i", str(path), "-ac", "1", "-ar", str(SR), "-f", "f32le", "-"],
        capture_output=True, check=True,
    ).stdout
    return np.frombuffer(raw, np.float32).astype(np.float64)


def shatter_src(prefix: str) -> np.ndarray:
    key = f"shatter:{prefix}"
    if key not in _cache:
        path = next(SHATTER_SRC.glob(f"{prefix}*.mp3"))
        _cache[key] = decode(path)
    return _cache[key]


def cut(x: np.ndarray, start: float, end: float) -> np.ndarray:
    return dsp.fade_edges(x[int(start * SR): int(end * SR)].copy(), 0.002, 0.04)


def vari(x: np.ndarray, ratio: float) -> np.ndarray:
    """Varispeed: ratio > 1 raises pitch and shortens."""
    from fractions import Fraction

    fr = Fraction(ratio).limit_denominator(64)
    return resample_poly(x, fr.denominator, fr.numerator)


def place(parts: list[tuple[float, np.ndarray, float]], dur: float) -> np.ndarray:
    out = np.zeros(int(dur * SR))
    for at, x, gain in parts:
        i = int(at * SR)
        n = min(len(x), len(out) - i)
        if n > 0:
            out[i:i + n] += x[:n] * gain
    return out


def finish(x: np.ndarray, onset_db: float, wet: float = 0.12, lp: float = 9000) -> np.ndarray:
    y = dsp.lp(dsp.hp(x, 70), lp)
    y = dsp.reverb(y, wet, IR)
    y = dsp.fade_edges(y, 0.001, 0.06)
    return dsp.normalize(y, onset_db)


def cues() -> dict[str, np.ndarray]:
    pop = lib("pop5")
    pop9 = lib("pop9")
    bubble = lib("bubble")
    slime = lib("slime")
    thump = lib("thump")
    drop = lib("k_drop")
    wood_lo = lib("wood_lo")
    marimba = lib("marimba")
    kalimba = lib("kalimba")
    bell = lib("bell_approve")
    music_box = lib("music_box")
    click_soft = lib("click_soft")
    swoosh = lib("swoosh")

    tile = shatter_src("fs_583310")
    pottery = shatter_src("fs_399080")
    stone = shatter_src("fs_109360")
    rock = shatter_src("fs_524312")
    crumble = shatter_src("fs_521956")

    crumble_tail = dsp.lp(cut(crumble, 1.72, 2.5), 6000)
    sub = dsp.lp(vari(thump, 0.8), 260)

    c: dict[str, np.ndarray] = {}
    # 按下选项：软木 + 极轻气泡，像按进一块软泥
    c["press"] = finish(place([(0, vari(click_soft, 0.62), 0.8), (0.004, vari(bubble, 0.7), 0.18)], 0.16),
                        -22, wet=0.05, lp=5200)
    # 进度格充能：圆润的泥团落位（运行时按五声音阶变速）
    c["plop"] = finish(place([(0, vari(pop, 0.78), 1.0), (0.002, sub, 0.35), (0.01, vari(bubble, 0.9), 0.12)], 0.32),
                       -16, wet=0.1, lp=6500)
    # 答错也占一格：闷闷的软泥，不惩罚
    c["thud"] = finish(place([(0, vari(slime, 0.8), 0.7), (0, vari(thump, 1.1), 0.55)], 0.4),
                       -19, wet=0.08, lp=2600)
    # 满格：三颗泥团连跳 + 马林巴 + 铃
    burst_parts = [
        (0.00, vari(pop9, 0.9), 0.7),
        (0.07, vari(pop9, 1.12), 0.7),
        (0.14, vari(pop9, 1.35), 0.75),
        (0.16, marimba, 0.65),
        (0.2, vari(bell, 0.94), 0.35),
        (0.0, sub, 0.4),
    ]
    c["burst"] = finish(place(burst_parts, 1.4), -14, wet=0.2, lp=9000)
    c["burst_perfect"] = finish(place(burst_parts + [(0.24, music_box, 0.4), (0.3, vari(kalimba, 1.5), 0.35)], 1.8),
                                -13.5, wet=0.24, lp=10000)
    # 新错题：一团泥“啪”地落进石槽
    c["stone_birth"] = finish(place([(0, vari(drop, 0.7), 0.8), (0.01, vari(slime, 0.7), 0.5), (0, sub, 0.3)], 0.5),
                              -19, wet=0.08, lp=3200)
    # 变硬：低沉木击 + 石面轻敲
    c["stone_harden"] = finish(place([(0, vari(wood_lo, 0.6), 0.9), (0.012, dsp.lp(cut(tile, 0, 0.12), 2400), 0.4)], 0.5),
                               -18, wet=0.1, lp=4200)
    # 裂一下（每次蓄力敲击）
    c["stone_tok"] = finish(place([(0, dsp.lp(cut(tile, 0, 0.16), 3600), 0.9), (0, vari(wood_lo, 0.75), 0.4)], 0.3),
                            -17, wet=0.06, lp=5200)
    # 粉碎：R1 陶土、R2 石块、R3+ 岩石；都拖一点碎屑尾巴
    c["shatter_r1"] = finish(place([(0, cut(pottery, 0.46, 1.15), 1.0), (0, sub, 0.3), (0.22, crumble_tail, 0.45)], 1.2),
                             -13, wet=0.14, lp=8000)
    c["shatter_r2"] = finish(place([(0, cut(stone, 0.0, 1.0), 1.0), (0, sub, 0.45), (0.25, crumble_tail, 0.55)], 1.3),
                             -12.5, wet=0.15, lp=7500)
    c["shatter_r3"] = finish(place([(0, cut(rock, 0.0, 0.95), 1.0), (0, vari(thump, 0.7), 0.6), (0.3, crumble_tail, 0.6)], 1.4),
                             -12, wet=0.17, lp=7000)
    # 错题全清：铃 + 八音盒
    c["all_clear"] = finish(place([(0, bell, 0.6), (0.08, music_box, 0.55), (0.12, vari(kalimba, 1.33), 0.3)], 2.0),
                            -15, wet=0.26, lp=10000)
    # 换题
    c["swipe"] = finish(place([(0, vari(swoosh, 1.1), 0.6)], 0.28), -26, wet=0.04, lp=6000)
    return c


def export(name: str, x: np.ndarray) -> Path:
    OUT.mkdir(parents=True, exist_ok=True)
    pcm = dsp.to_pcm16(x)[0]
    wav = OUT / f"{name}.tmp.wav"
    wavfile.write(wav, dsp.OUT_SR, pcm)
    mp3 = OUT / f"{name}.mp3"
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", str(wav), "-ac", "1", "-b:a", "96k", str(mp3)], check=True)
    wav.unlink()
    return mp3


def main() -> int:
    total = 0
    for name, x in cues().items():
        path = export(name, x)
        size = path.stat().st_size
        total += size
        print(f"{name:14s} {len(x) / SR:5.2f}s {size / 1024:6.1f} KB")
    print(f"total {total / 1024:.1f} KB -> {OUT}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
