#!/usr/bin/env python3
"""Clean-room MIT CLI to export tiled WebP spritesheets into transparent VP9 WebM clips for OBS.

Reads paired `<action>.webp` and `<action>.json` metadata (`FrameWidth`, `FrameHeight`,
`Columns`, `Rows`, `FrameCount`, `SampleFps`), slices frames with FFmpeg's `crop` filter,
and encodes alpha-preserving VP9 WebM clips (`yuva420p`, `alpha_mode=1`) with optional
Opus audio muxed from `audio/<action>.m4a` (including spaced version fallback like `v2`).
"""

import argparse
from concurrent.futures import ProcessPoolExecutor, as_completed
import json
import math
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tempfile
from typing import Iterable, NamedTuple, Optional, Union

REPO_ROOT = str(Path(__file__).resolve().parent.parent)
DEFAULT_INPUT_DIR = str(
    Path(REPO_ROOT)
    / "Antigravity-Cat-Widget"
    / "assets"
    / "character-packs"
    / "gemini"
    / "spritesheet"
)
DEFAULT_OUTPUT_DIR = str(Path(REPO_ROOT) / "exports_obs")

_VERSION_SUFFIX_RE = re.compile(r"(v\d+)$", re.IGNORECASE)


class ExportConfig(NamedTuple):
    input_dir: Path
    output_dir: Path
    audio_dir: Optional[Path]
    ffmpeg_bin: str
    fallback_fps: int
    crf: int
    no_audio: bool
    resume: bool


def _configure_utf8_streams() -> None:
    for stream in (sys.stdout, sys.stderr):
        if stream is not None and hasattr(stream, "reconfigure"):
            stream.reconfigure(encoding="utf-8", errors="replace")


def _locate_ffmpeg(explicit_path: Optional[str]) -> str:
    if explicit_path:
        candidate = Path(explicit_path)
        if not candidate.is_file():
            raise SystemExit(f"FFmpeg executable not found: {candidate}")
        return str(candidate)
    detected = shutil.which("ffmpeg")
    if detected:
        return detected
    raise SystemExit(
        "FFmpeg was not found on PATH. Install FFmpeg or pass --ffmpeg <path-to-ffmpeg.exe>.\n"
        "Tip: You can add obs/overlay.html directly as an OBS Browser Source without FFmpeg."
    )


def find_audio(input_dir: Union[str, Path], audio_dir: Optional[Union[str, Path]], action_id: str) -> Optional[str]:
    """Return absolute path to matching `.m4a` audio for `action_id`, or `None` if absent."""
    base_dir = Path(input_dir).resolve()
    candidates = [action_id]
    spaced = _VERSION_SUFFIX_RE.sub(r" \1", action_id)
    if spaced != action_id:
        candidates.append(spaced)

    probe_dirs: list[Path] = []
    if audio_dir:
        probe_dirs.append(Path(audio_dir).resolve())
    probe_dirs.extend([base_dir.parent / "audio", base_dir / "audio"])

    seen: set[Path] = set()
    for folder in probe_dirs:
        if folder in seen or not folder.is_dir():
            continue
        seen.add(folder)
        for stem in candidates:
            clip = folder / f"{stem}.m4a"
            if clip.is_file() and clip.stat().st_size > 0:
                return str(clip.resolve())
    return None


def _build_ffmpeg_args(
    ffmpeg_bin: str,
    webp_path: Path,
    out_path: Path,
    audio_path: Optional[str],
    frame_w: int,
    frame_h: int,
    columns: int,
    frame_count: int,
    fps: int,
    crf: int,
    include_alpha_flag: bool,
) -> list[str]:
    crop_expr = (
        f"crop={frame_w}:{frame_h}:x='mod(n\\,{columns})*{frame_w}':y='floor(n/{columns})*{frame_h}',"
        "format=yuva420p"
    )
    args = [
        ffmpeg_bin,
        "-hide_banner",
        "-nostdin",
        "-y",
        "-v",
        "error",
        "-loop",
        "1",
        "-framerate",
        str(fps),
        "-i",
        str(webp_path),
        "-frames:v",
        str(frame_count),
        "-vf",
        crop_expr,
        "-fps_mode",
        "passthrough",
        "-c:v",
        "libvpx-vp9",
        "-auto-alt-ref",
        "0",
        "-pix_fmt",
        "yuva420p",
        "-row-mt",
        "1",
        "-b:v",
        "0",
        "-crf",
        str(crf),
    ]
    if include_alpha_flag:
        args.extend(["-alpha_mode", "1"])
    if audio_path:
        args.extend(
            [
                "-i",
                audio_path,
                "-map",
                "0:v:0",
                "-map",
                "1:a:0",
                "-c:a",
                "libopus",
                "-b:a",
                "128k",
                "-shortest",
            ]
        )
    args.extend(["-metadata:s:v:0", "alpha_mode=1", str(out_path)])
    return args


def _run_export(action_id: str, cfg: ExportConfig) -> str:
    webp_path = cfg.input_dir / f"{action_id}.webp"
    meta_path = cfg.input_dir / f"{action_id}.json"
    out_path = cfg.output_dir / f"{action_id}.webm"

    if cfg.resume and out_path.is_file() and out_path.stat().st_size > 0:
        return f"[{action_id}] skipped (existing {out_path.stat().st_size} bytes)"

    meta = json.loads(meta_path.read_text(encoding="utf-8"))
    frame_w = int(meta["FrameWidth"])
    frame_h = int(meta["FrameHeight"])
    columns = int(meta["Columns"])
    frame_count = int(meta["FrameCount"])
    fps = int(meta.get("SampleFps") or cfg.fallback_fps)
    rows = int(meta.get("Rows") or math.ceil(frame_count / columns))
    if frame_w <= 0 or frame_h <= 0 or columns <= 0 or frame_count <= 0:
        raise ValueError(f"Invalid spritesheet metadata: {meta_path}")

    audio_path = None if cfg.no_audio else find_audio(cfg.input_dir, cfg.audio_dir, action_id)

    with tempfile.TemporaryDirectory(prefix="anti-cat-obs-") as tmp_dir:
        cmd = _build_ffmpeg_args(
            cfg.ffmpeg_bin,
            webp_path,
            out_path,
            audio_path,
            frame_w,
            frame_h,
            columns,
            frame_count,
            fps,
            cfg.crf,
            include_alpha_flag=True,
        )
        proc = subprocess.run(cmd, cwd=tmp_dir, capture_output=True, text=True, encoding="utf-8", errors="replace")
        if proc.returncode != 0:
            fallback_cmd = _build_ffmpeg_args(
                cfg.ffmpeg_bin,
                webp_path,
                out_path,
                audio_path,
                frame_w,
                frame_h,
                columns,
                frame_count,
                fps,
                cfg.crf,
                include_alpha_flag=False,
            )
            proc = subprocess.run(
                fallback_cmd, cwd=tmp_dir, capture_output=True, text=True, encoding="utf-8", errors="replace"
            )
        if proc.returncode != 0:
            raise RuntimeError(f"FFmpeg failed for {webp_path.name}:\n{proc.stderr.strip()}")

    if not out_path.is_file() or out_path.stat().st_size == 0:
        raise RuntimeError(f"FFmpeg wrote no output for {action_id}")

    audio_note = f" +audio={Path(audio_path).name}" if audio_path else ""
    return (
        f"[{action_id}] {frame_count}f ({columns}x{rows}, {frame_w}x{frame_h}@{fps}fps) "
        f"crf={cfg.crf} size={out_path.stat().st_size}B{audio_note}"
    )


def _discover_actions(input_dir: Path, only_csv: Optional[str]) -> list[str]:
    discovered = sorted(
        entry.stem
        for entry in input_dir.iterdir()
        if entry.is_file() and entry.suffix.lower() == ".webp" and entry.with_suffix(".json").is_file()
    )
    if not only_csv:
        return discovered
    wanted = {item.strip() for item in only_csv.split(",") if item.strip()}
    return [action_id for action_id in discovered if action_id in wanted]


def parse_args(argv: Optional[Iterable[str]] = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Export tiled WebP spritesheets into alpha-transparent VP9 WebM clips for OBS."
    )
    parser.add_argument(
        "--input-dir",
        default=DEFAULT_INPUT_DIR,
        help="Directory holding paired <action>.webp and <action>.json files",
    )
    parser.add_argument(
        "--output-dir",
        default=DEFAULT_OUTPUT_DIR,
        help="Destination directory for exported .webm clips (default: exports_obs/)",
    )
    parser.add_argument("--audio-dir", help="Optional audio directory (auto-detected beside input-dir by default)")
    parser.add_argument("--only", help="Comma-separated list of action IDs to export")
    parser.add_argument("--no-audio", action="store_true", help="Export silent WebM clips without audio tracks")
    parser.add_argument("--resume", action="store_true", help="Skip actions whose non-empty .webm output already exists")
    parser.add_argument("--fps", type=int, default=12, help="Fallback frame rate when SampleFps is absent (default: 12)")
    parser.add_argument("--crf", type=int, default=20, help="VP9 constant rate factor quality (default: 20)")
    parser.add_argument("--jobs", type=int, default=4, help="Number of parallel export worker processes (default: 4)")
    parser.add_argument("--ffmpeg", help="Explicit path to ffmpeg executable")
    return parser.parse_args(list(argv) if argv is not None else None)


def main(argv: Optional[Iterable[str]] = None) -> int:
    _configure_utf8_streams()
    args = parse_args(argv)

    input_dir = Path(args.input_dir).resolve()
    output_dir = Path(args.output_dir).resolve()
    if not input_dir.is_dir():
        raise SystemExit(f"Input directory does not exist: {input_dir}")

    ffmpeg_bin = _locate_ffmpeg(args.ffmpeg)
    output_dir.mkdir(parents=True, exist_ok=True)

    action_ids = _discover_actions(input_dir, args.only)
    if not action_ids:
        raise SystemExit(f"No paired .webp/.json spritesheets found in: {input_dir}")

    cfg = ExportConfig(
        input_dir=input_dir,
        output_dir=output_dir,
        audio_dir=Path(args.audio_dir).resolve() if args.audio_dir else None,
        ffmpeg_bin=ffmpeg_bin,
        fallback_fps=args.fps,
        crf=args.crf,
        no_audio=bool(args.no_audio),
        resume=bool(args.resume),
    )

    errors: list[tuple[str, Exception]] = []
    total = len(action_ids)
    with ProcessPoolExecutor(max_workers=max(1, args.jobs)) as pool:
        future_map = {pool.submit(_run_export, action_id, cfg): action_id for action_id in action_ids}
        for idx, future in enumerate(as_completed(future_map), start=1):
            action_id = future_map[future]
            try:
                summary = future.result()
                print(f"[{idx}/{total}] {summary}", flush=True)
            except Exception as exc:
                errors.append((action_id, exc))
                print(f"[{idx}/{total}] [{action_id}] ERROR: {exc}", flush=True)

    if errors:
        print(f"Export finished with {len(errors)} failure(s).", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
