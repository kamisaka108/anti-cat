#!/usr/bin/env python3
"""Export Gemini spritesheet WebPs into transparent VP9 WebM clips for OBS Media Source.

Adapted from aboutme-pets `spritesheet_to_video_pet.py` with fixes for:
  - Gemini spaced v2/v3 audio filenames (e.g. `放孔明灯v2` -> `放孔明灯 v2.m4a`)
  - Valid WebM audio muxing (`libopus` instead of invalid AAC stream copy in WebM)
  - Repo-relative defaults (`Antigravity-Cat-Widget/assets/character-packs/gemini/spritesheet` -> `exports_obs/`)
  - Optional `--only` subset selection and `--no-audio` silent loop export
"""

import argparse
from concurrent.futures import ProcessPoolExecutor, as_completed
import json
import math
import os
import re
import shutil
import subprocess
import sys
import tempfile


REPO_ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
DEFAULT_INPUT_DIR = os.path.join(
    REPO_ROOT, "Antigravity-Cat-Widget", "assets", "character-packs", "gemini", "spritesheet"
)
DEFAULT_OUTPUT_DIR = os.path.join(REPO_ROOT, "exports_obs")


def _ensure_utf8_stdio():
    for stream in (sys.stdout, sys.stderr):
        if stream is not None and hasattr(stream, "reconfigure"):
            stream.reconfigure(encoding="utf-8", errors="replace")


def run(cmd, **kwargs):
    kwargs.setdefault("encoding", "utf-8")
    kwargs.setdefault("errors", "replace")
    return subprocess.run(cmd, capture_output=True, text=True, **kwargs)


def resolve_ffmpeg(explicit=None):
    if explicit:
        if not os.path.isfile(explicit):
            raise SystemExit(f"ffmpeg not found at path: {explicit}")
        return explicit
    found = shutil.which("ffmpeg")
    if not found:
        raise SystemExit(
            "Tool not found on PATH: ffmpeg. Install ffmpeg or pass --ffmpeg <path-to-ffmpeg.exe>.\n"
            "Tip: If you don't want to install ffmpeg, add obs/overlay.html directly as an OBS Browser Source!"
        )
    return found


def find_audio(input_dir, audio_dir, action_id):
    """Locate optional audio/<id>.m4a, including space-before-version fallback (e.g. `放孔明灯 v2.m4a`)."""
    names = [action_id]
    spaced = re.sub(r"(v\d+)$", r" \1", action_id, flags=re.IGNORECASE)
    if spaced != action_id:
        names.append(spaced)

    search_dirs = [
        audio_dir,
        os.path.join(os.path.dirname(os.path.abspath(input_dir)), "audio"),
        os.path.join(input_dir, "..", "audio"),
        os.path.join(input_dir, "audio"),
    ]
    for directory in search_dirs:
        if not directory:
            continue
        for name in names:
            candidate = os.path.join(directory, f"{name}.m4a")
            if os.path.isfile(candidate) and os.path.getsize(candidate) > 0:
                return os.path.abspath(candidate)
    return None


def export_one(task):
    action_id = task["id"]
    cfg = task["cfg"]
    webp_path = os.path.join(cfg["input_dir"], f"{action_id}.webp")
    meta_path = os.path.join(cfg["input_dir"], f"{action_id}.json")

    with open(meta_path, encoding="utf-8") as fh:
        meta = json.load(fh)

    fw, fh_ = int(meta["FrameWidth"]), int(meta["FrameHeight"])
    columns = int(meta["Columns"])
    frame_count = int(meta["FrameCount"])
    fps = int(meta.get("SampleFps") or cfg["fps"])
    rows = int(meta.get("Rows") or math.ceil(frame_count / columns))
    if frame_count <= 0 or columns <= 0:
        raise RuntimeError(f"Invalid metadata: {meta_path}")

    out_path = os.path.join(cfg["output_dir"], f"{action_id}.webm")
    if cfg["resume"] and os.path.isfile(out_path) and os.path.getsize(out_path) > 0:
        return {"id": action_id, "log": f"[{action_id}] reused bytes={os.path.getsize(out_path)}"}

    audio_path = None if cfg["no_audio"] else find_audio(cfg["input_dir"], cfg["audio_dir"], action_id)
    vf = (
        f"crop={fw}:{fh_}:x='mod(n\\,{columns})*{fw}':y='floor(n/{columns})*{fh_}',"
        f"format=yuva420p"
    )
    cmd = [
        cfg["ffmpeg"], "-hide_banner", "-nostdin", "-y", "-v", "error",
        "-loop", "1", "-framerate", str(fps), "-i", webp_path,
        "-frames:v", str(frame_count),
        "-vf", vf,
        "-fps_mode", "passthrough",
        "-c:v", "libvpx-vp9", "-auto-alt-ref", "0",
        "-pix_fmt", "yuva420p",
        "-row-mt", "1",
        "-b:v", "0", "-crf", str(cfg["crf"]),
        "-alpha_mode", "1",
    ]
    if audio_path:
        cmd += ["-i", audio_path, "-map", "0:v:0", "-map", "1:a:0", "-c:a", "libopus", "-b:a", "128k", "-shortest"]
    cmd += ["-metadata:s:v:0", "alpha_mode=1", out_path]

    workdir = tempfile.mkdtemp(prefix="obs-webm-")
    try:
        proc = run(cmd, cwd=workdir)
        if proc.returncode != 0 and "-alpha_mode" in cmd:
            retry = [a for i, a in enumerate(cmd) if not (a == "-alpha_mode" or (i and cmd[i - 1] == "-alpha_mode"))]
            proc = run(retry, cwd=workdir)
        if proc.returncode != 0:
            raise RuntimeError(f"WebM encoding failed: {webp_path}\n{proc.stderr}")
        if not os.path.isfile(out_path) or os.path.getsize(out_path) == 0:
            raise RuntimeError(f"WebM encoding produced no output: {out_path}")
        bytes_ = os.path.getsize(out_path)
        note = f" +audio={os.path.basename(audio_path)}" if audio_path else ""
        return {
            "id": action_id,
            "log": f"[{action_id}] frames={frame_count} grid={columns}x{rows} frame={fw}x{fh_} fps={fps} crf={cfg['crf']} bytes={bytes_}{note}",
        }
    finally:
        shutil.rmtree(workdir, ignore_errors=True)


def parse_args(argv=None):
    parser = argparse.ArgumentParser(description="Export Gemini animated WebP spritesheets into transparent VP9 WebM for OBS")
    parser.add_argument("--input-dir", default=DEFAULT_INPUT_DIR, help="Spritesheet directory (defaults to gemini pack spritesheet/)")
    parser.add_argument("--output-dir", default=DEFAULT_OUTPUT_DIR, help="Output directory for .webm clips (defaults to gitignored exports_obs/)")
    parser.add_argument("--audio-dir", help="Optional audio/ directory (auto-detected beside spritesheet/ by default)")
    parser.add_argument("--only", help="Comma-separated action IDs to export (e.g. 待机呼吸休闲,优雅猫耳娘舞)")
    parser.add_argument("--no-audio", action="store_true", help="Export silent transparent WebM videos without audio tracks")
    parser.add_argument("--resume", action="store_true", help="Skip already exported .webm files")
    parser.add_argument("--fps", type=int, default=12, help="Fallback FPS if SampleFps missing (default 12)")
    parser.add_argument("--crf", type=int, default=20, help="VP9 CRF quality (default 20)")
    parser.add_argument("--jobs", type=int, default=4, help="Parallel worker processes (default 4)")
    parser.add_argument("--ffmpeg", help="Explicit path to ffmpeg executable")
    return parser.parse_args(argv)


def main(argv=None):
    _ensure_utf8_stdio()
    args = parse_args(argv)
    input_dir = os.path.abspath(args.input_dir)
    output_dir = os.path.abspath(args.output_dir)
    if not os.path.isdir(input_dir):
        raise SystemExit(f"Input directory not found: {input_dir}")

    ffmpeg = resolve_ffmpeg(args.ffmpeg)
    os.makedirs(output_dir, exist_ok=True)

    cfg = {
        "input_dir": input_dir,
        "output_dir": output_dir,
        "audio_dir": os.path.abspath(args.audio_dir) if args.audio_dir else None,
        "no_audio": bool(args.no_audio),
        "resume": bool(args.resume),
        "fps": args.fps,
        "crf": args.crf,
        "ffmpeg": ffmpeg,
    }

    ids = sorted(
        name[: -len(".webp")]
        for name in os.listdir(input_dir)
        if name.lower().endswith(".webp") and os.path.isfile(os.path.join(input_dir, f"{name[:-len('.webp')]}.json"))
    )
    if args.only:
        requested = {x.strip() for x in args.only.split(",") if x.strip()}
        ids = [i for i in ids if i in requested]
    if not ids:
        raise SystemExit(f"No matching .webp + .json action files found in: {input_dir}")

    tasks = [{"cfg": cfg, "id": action_id} for action_id in ids]
    failures = []
    done = 0
    with ProcessPoolExecutor(max_workers=max(1, args.jobs)) as pool:
        futures = {pool.submit(export_one, t): t for t in tasks}
        for future in as_completed(futures):
            task = futures[future]
            done += 1
            try:
                res = future.result()
                print(f"[{done}/{len(tasks)}] {res['log']}", flush=True)
            except Exception as exc:
                failures.append((task["id"], exc))
                print(f"[{done}/{len(tasks)}] [{task['id']}] FAILED: {exc}", flush=True)

    if failures:
        print(f"Failed {len(failures)} action(s).", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
