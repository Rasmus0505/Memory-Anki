"""刷题流果冻音效：在用户选过的 H 家族（短拨弦 + 弯音）上，给刷题流 13 个 cue 做三套方向。

    python tools/sound_design/build_quiz_jelly.py            # 出三套 + 试听页
    python tools/sound_design/build_quiz_jelly.py --install h1   # 把 h1 装进应用

响度沿用果冻实验室的目标（-22 ~ -34 LUFS 起音），比上一版粘土包低 8–14 dB。
碎石 = 果冻“啵叽”一下 → 低通后的真实碎裂录音（Freesound CC0）→ 上行奖励拨弦。
"""

from __future__ import annotations

import base64
import json
import shutil
import subprocess
import sys
from pathlib import Path

import numpy as np
from scipy.io import wavfile

ROOT = Path(__file__).resolve().parent
sys.path.insert(0, str(ROOT))
import dsp  # noqa: E402
import h_variants_lab as hv  # noqa: E402
import jelly_lab as jl  # noqa: E402

SR = dsp.SR
PROJECT = ROOT.parent.parent
SHATTER_SRC = PROJECT / "tmp" / "audio-source-shatter"
LAB_OUT = PROJECT / "tmp" / "quiz-jelly-lab"
APP_SOUNDS = PROJECT / "apps" / "web" / "src" / "widgets" / "freestyle-scope-quiz" / "flow-feedback" / "sounds"

bend, cut, sub, squish, spark, m, src = jl.bend, jl.cut, jl.sub, jl.squish, jl.spark, jl.m, jl.src

_rec: dict[str, np.ndarray] = {}


def rec(prefix: str, start: float, end: float, lp: float) -> np.ndarray:
    key = f"{prefix}:{start}:{end}:{lp}"
    if key not in _rec:
        path = next(SHATTER_SRC.glob(f"{prefix}*.mp3"))
        raw = subprocess.run(["ffmpeg", "-v", "error", "-i", str(path), "-ac", "1", "-ar", str(SR), "-f", "f32le", "-"],
                             capture_output=True, check=True).stdout
        x = np.frombuffer(raw, np.float32).astype(np.float64)[int(start * SR): int(end * SR)]
        x = dsp.fade_edges(x, 0.002, 0.08)
        x = dsp.lp(dsp.hp(x, 120), lp)
        _rec[key] = x / (np.max(np.abs(x)) + 1e-9)
    return _rec[key]


CRUMBLE = ("fs_521956", 1.72, 2.5)
BREAK = {1: ("fs_399080", 0.46, 1.15), 2: ("fs_109360", 0.0, 1.0), 3: ("fs_524312", 0.0, 0.95)}


def mono(x: np.ndarray) -> np.ndarray:
    return x.mean(axis=0) if x.ndim == 2 else x


DIRECTIONS = {
    "h1": ("H1 · 软糖弹跳", "更软更黏，像糖胶被弹起；连续答题最不累", "pop9", "k_pluck", 1.0),
    "h2": ("H2 · 泡泡蹦床", "低一点、弹一点，落下有回弹；最像软物理", "boing", "k_pluck", 0.92),
    "h3": ("H3 · 糖果街机", "奖励感最强，亮但圆；满格和碎石最有记忆点", "pop5", "k_confirm", 1.06),
}


def build_cues(d: str) -> dict[str, tuple[float, object]]:
    _, _, body, pluck, pitch = DIRECTIONS[d]
    f = lambda name: getattr(hv, f"{d}_{name}")  # noqa: E731

    def plop():
        return m((bend(pluck, 1.32 * pitch, 1.0 * pitch, 0.16, tau=0.022, lp=6800), 0.0, 0.85, 0.0),
                 (cut(src(body if body != "boing" else "pop9"), 0.09, 0.02), 0.0, 0.35, 0.0),
                 (squish(0.02, 0.08, 1300), 0.0, 1.0, 0.0),
                 (sub(96, 0.05, 0.22), 0.0, 1.0, 0.0))

    def thud():
        return m((bend("marimba", 0.82, 0.70, 0.26, tau=0.05, lp=1300), 0.0, 0.8, 0.0),
                 (squish(0.045, 0.22, 1000), 0.0, 1.0, 0.0),
                 (sub(74, 0.08, 0.22), 0.0, 1.0, 0.0))

    def swipe():
        return m((bend(pluck, 1.5, 1.2, 0.08, tau=0.015, lp=6000), 0.0, 0.5, 0.0),
                 (cut(src("swoosh"), 0.16, 0.05), 0.0, 0.25, 0.0))

    def birth():
        return m((bend("boing", 0.95, 0.70, 0.34, tau=0.05, wobble=0.02, lp=2600), 0.0, 0.6, 0.0),
                 (squish(0.06, 0.26, 1100), 0.0, 1.0, 0.0),
                 (sub(70, 0.10, 0.3), 0.0, 1.0, 0.0))

    def harden():
        return m((bend("wood_lo", 0.72, 0.6, 0.22, tau=0.04, lp=2600), 0.0, 0.9, 0.0),
                 (bend("boing", 0.8, 0.62, 0.22, tau=0.03, lp=1800), 0.0, 0.35, 0.0),
                 (sub(64, 0.10, 0.32), 0.0, 1.0, 0.0))

    def tok():
        return m((squish(0.03, 0.2, 1400), 0.0, 1.0, 0.0),
                 (bend("wood_mid", 1.1, 0.95, 0.12, tau=0.02, lp=3200), 0.0, 0.6, 0.0),
                 (rec("fs_583310", 0.0, 0.12, 2600), 0.004, 0.25, 0.0))

    def shatter(tier: int):
        def build():
            br = BREAK[tier]
            lp = {1: 5200, 2: 4600, 3: 4200}[tier]
            reward = mono(f("correct")())
            return m((bend("boing", 1.25, 0.9, 0.22, tau=0.03, wobble=0.03, lp=3600), 0.0, 0.45, 0.0),
                     (squish(0.07, 0.3, 1300), 0.0, 1.0, 0.0),
                     (rec(*br, lp), 0.02, 0.55 + 0.08 * tier, 0.0),
                     (rec(*CRUMBLE, 4200), 0.2, 0.3, 0.0),
                     (sub(80 - tier * 6, 0.10 + tier * 0.03, 0.3 + tier * 0.05), 0.0, 1.0, 0.0),
                     (reward, 0.16, 0.55, 0.0))
        return build

    return {
        "press": (-31, lambda: mono(f("click")())),
        "swipe": (-35, swipe),
        "plop": (-28, plop),
        "thud": (-30, thud),
        "burst": (-25, lambda: mono(f("success")())),
        "burst_perfect": (-23, lambda: mono(f("milestone")())),
        "stone_birth": (-29, birth),
        "stone_harden": (-28, harden),
        "stone_tok": (-30, tok),
        "shatter_r1": (-25, shatter(1)),
        "shatter_r2": (-24, shatter(2)),
        "shatter_r3": (-23, shatter(3)),
        "all_clear": (-24, lambda: mono(f("unit")())),
    }


def render(d: str, target: float, build) -> np.ndarray:
    feel = next(fe for fe in hv.FEELS if fe.id == d)
    cue = jl.Cue(f"{d}.x", "", target, build)
    x = jl.render(feel, cue)
    return mono(x)


def export_mp3(x: np.ndarray, dest: Path) -> int:
    dest.parent.mkdir(parents=True, exist_ok=True)
    wav = dest.with_suffix(".tmp.wav")
    wavfile.write(wav, dsp.OUT_SR, dsp.to_pcm16(x)[0])
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-i", str(wav), "-ac", "1", "-b:a", "96k", str(dest)], check=True)
    wav.unlink()
    return dest.stat().st_size


LABELS = {
    "press": "按下选项", "swipe": "换题", "plop": "进度格 +1（答对）", "thud": "进度格 +1（答错）",
    "burst": "满格", "burst_perfect": "满格 · 全对", "stone_birth": "新错题生石", "stone_harden": "石头变硬",
    "stone_tok": "敲一下裂纹", "shatter_r1": "R1 粉碎", "shatter_r2": "R2 粉碎", "shatter_r3": "R3 粉碎",
    "all_clear": "错题清空",
}


def build_lab() -> Path:
    data: dict[str, dict[str, str]] = {}
    for d in DIRECTIONS:
        data[d] = {}
        for name, (target, build) in build_cues(d).items():
            path = LAB_OUT / d / f"{name}.mp3"
            export_mp3(render(d, target, build), path)
            data[d][name] = base64.b64encode(path.read_bytes()).decode()
            print(f"{d} {name:14s} {path.stat().st_size / 1024:5.1f} KB")
    html = LAB_TEMPLATE.replace("__DATA__", json.dumps(data)).replace(
        "__DIRS__", json.dumps({k: [v[0], v[1]] for k, v in DIRECTIONS.items()}, ensure_ascii=False)
    ).replace("__LABELS__", json.dumps(LABELS, ensure_ascii=False))
    page = LAB_OUT / "index.html"
    page.write_text(html, encoding="utf-8")
    return page


def install(d: str) -> None:
    for name in LABELS:
        shutil.copyfile(LAB_OUT / d / f"{name}.mp3", APP_SOUNDS / f"{name}.mp3")
    print(f"installed {d} -> {APP_SOUNDS}")


LAB_TEMPLATE = r"""<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>刷题流果冻音效试听</title>
<style>
:root{--bg:#16120e;--card:#2c261f;--ink:#f2ebe1;--mut:#b0a493;--ok:#92cf8c;--amber:#f2b95c}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:14px/1.6 "Noto Sans SC","Microsoft YaHei",system-ui,sans-serif;padding:24px}
h1{font:600 22px "Noto Serif SC",serif;margin:0 0 4px}p.lead{color:var(--mut);margin:0 0 20px}
.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(280px,1fr));gap:16px;max-width:1100px}
.dir{background:var(--card);border-radius:22px;padding:16px 16px 12px;box-shadow:inset 2px 3px 0 rgb(255 244 228/.13),inset -3px -6px 12px rgb(0 0 0/.34),0 18px 36px -16px #000}
.dir h2{font-size:16px;margin:0}.dir small{color:var(--mut);display:block;margin-bottom:10px}
.row{display:flex;flex-wrap:wrap;gap:6px}
button{border:0;border-radius:14px;padding:7px 11px;background:#3a3229;color:var(--ink);font:inherit;font-size:13px;cursor:pointer;
box-shadow:inset 1.5px 2px 0 rgb(255 244 228/.13),inset -2px -4px 8px rgb(0 0 0/.34);transition:transform .22s cubic-bezier(.34,1.56,.64,1)}
button:hover{transform:translateY(-1px) scale(1.04)}button:active{transform:scale(1.06,.88)}
button.seq{background:var(--amber);color:#1d150e;font-weight:600;margin-top:10px;width:100%}
</style></head><body>
<h1>刷题流果冻音效 · 三选一</h1>
<p class="lead">每套最下面的「连着听一段」模拟：答 5 题（含 1 题答错）→ 满格 → 敲碎一块 R2 → 错题清空。</p>
<div class="grid" id="g"></div>
<script>
const DATA=__DATA__,DIRS=__DIRS__,LABELS=__LABELS__;const ctx=new (window.AudioContext||window.webkitAudioContext)();const buf={};
async function get(d,n){const k=d+n;if(buf[k])return buf[k];const b=Uint8Array.from(atob(DATA[d][n]),c=>c.charCodeAt(0)).buffer;return buf[k]=await ctx.decodeAudioData(b)}
async function play(d,n,at=0,rate=1){const b=await get(d,n);const s=ctx.createBufferSource();s.buffer=b;s.playbackRate.value=rate;s.connect(ctx.destination);s.start(ctx.currentTime+at)}
const LAD=[0,2,4,7,9,12];const r=i=>2**(LAD[i]/12);
async function seq(d){await ctx.resume();let t=0;for(let i=0;i<5;i++){await play(d,'press',t);await play(d,i===2?'thud':'plop',t+.12,i===2?1:r(i));if(i===2)await play(d,'stone_birth',t+.2);t+=.55}
await play(d,'burst',t);t+=1.3;await play(d,'stone_tok',t);await play(d,'stone_tok',t+.15,1.12);await play(d,'shatter_r2',t+.3);t+=1.6;await play(d,'all_clear',t)}
const g=document.getElementById('g');for(const[d,[name,desc]]of Object.entries(DIRS)){const el=document.createElement('section');el.className='dir';
el.innerHTML=`<h2>${name}</h2><small>${desc}</small><div class=row></div><button class=seq>连着听一段</button>`;const row=el.querySelector('.row');
for(const n of Object.keys(LABELS)){const b=document.createElement('button');b.textContent=LABELS[n];b.onclick=async()=>{await ctx.resume();play(d,n,0,n==='plop'?r(3):1)};row.appendChild(b)}
el.querySelector('.seq').onclick=()=>seq(d);g.appendChild(el)}
</script></body></html>"""


def main() -> int:
    if "--install" in sys.argv:
        install(sys.argv[sys.argv.index("--install") + 1])
        return 0
    page = build_lab()
    print(f"lab -> {page}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
