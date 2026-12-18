"""Package a rights-cleared local video into the team's private media directory."""
import argparse
import json
import os
import subprocess
import shutil
import tempfile
from pathlib import Path
from uuid import UUID, uuid4

def program(binary):
    found = shutil.which(binary)
    if found:
        return found
    # Resolve project-local, platform-specific npm packages for development.
    return subprocess.check_output(["node", "-p", f"require('@{binary}-installer/{binary}').path"],
        cwd=Path(__file__).resolve().parents[1], text=True).strip()


ffmpeg, ffprobe = program("ffmpeg"), program("ffprobe")
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("--team", type=UUID, required=True)
parser.add_argument("--video", type=Path, required=True)
parser.add_argument("--title", required=True)
parser.add_argument("--source", required=True, help="素材来源与授权说明")
parser.add_argument("--captions", type=Path, help="可选 WebVTT 字幕")
parser.add_argument("--web", action="store_true")
args = parser.parse_args()


def progress(percent):
    if args.web:
        print(json.dumps({"percent": percent}), flush=True)

if not args.video.is_file() or not (1 <= len(args.title.strip()) <= 140 and 1 <= len(args.source.strip()) <= 400):
    parser.error("需要本地文件、片名（最多 140 字）和授权说明（最多 400 字）")
state = Path(os.environ.get("APPSBASES_STATE", Path.home()/".local/state/appsbases"))
root = (state/"media"/str(args.team)).resolve()
if root.is_relative_to(Path(__file__).resolve().parents[1]):
    parser.error("私有媒体目录须位于网站源码与公开资源目录之外")
os.umask(0o077)
root.mkdir(mode=0o700, parents=True, exist_ok=True)
asset = str(uuid4())
with tempfile.TemporaryDirectory(dir=root, prefix=".prepare-") as tmp:
    package = Path(tmp)/"package"
    package.mkdir()
    def encode(options):
        subprocess.run([ffmpeg,"-nostdin","-loglevel","error","-protocol_whitelist","file,pipe",*options],
                       cwd=package,check=True,timeout=900 if args.web else None)
    progress(10)
    source_options = ["-f","mov","-enable_drefs","0","-use_absolute_path","0"] if args.web else []
    limits = ["-t","3601","-threads","3","-maxrate","4000k","-bufsize","8000k"] if args.web else []
    encode([*source_options,"-i",str(args.video.resolve()),*limits,"-map","0:v:0","-map","0:a:0?","-c:v","libx264",
            "-vf","scale=w='min(iw,1920)':h='min(ih,1080)':force_original_aspect_ratio=decrease:force_divisible_by=2","-pix_fmt","yuv420p","-preset","veryfast",
            "-force_key_frames","expr:gte(t,n_forced*4)","-c:a","aac","-movflags","+faststart","video.mp4"])
    progress(55)
    encode(["-i","video.mp4","-c","copy","-f","hls","-hls_time","4","-hls_playlist_type","vod",
            "-hls_segment_filename","seg-%06d.ts","stream.m3u8"])
    duration = float(subprocess.check_output([ffprobe,"-v","error","-show_entries","format=duration",
                                              "-of","csv=p=0",package/"video.mp4"]))
    if not 0 < duration <= (3600 if args.web else 24*3600):
        raise ValueError("片长应在 24 小时内")
    progress(65)
    encode(["-i","video.mp4","-frames:v","1","-vf","scale=480:-2","-q:v","4","poster.jpg"])
    progress(70)
    encode(["-i","video.mp4","-c:v","libx264","-preset","veryfast","-threads","3",
            "-vf","scale=w='min(iw/2,640)':h='min(ih/2,360)':force_original_aspect_ratio=decrease:force_divisible_by=2",
            "-b:v","420k","-force_key_frames","expr:gte(t,n_forced*4)","-c:a","aac","-b:a","64k",
            "-f","hls","-hls_time","4","-hls_playlist_type","vod",
            "-hls_segment_filename","low-%06d.ts","low.m3u8"])
    progress(95)
    def bandwidth(prefix):
        return max(1,int(sum(f.stat().st_size for f in package.glob(prefix+"-*.ts")) * 8/duration*1.3))
    (package/"master.m3u8").write_text("#EXTM3U\n"+
        f"#EXT-X-STREAM-INF:BANDWIDTH={bandwidth('seg')}\nstream.m3u8\n"+
        f"#EXT-X-STREAM-INF:BANDWIDTH={bandwidth('low')}\nlow.m3u8\n")
    if args.captions:
        captions = args.captions.read_text(encoding="utf-8-sig")
        if not captions.startswith("WEBVTT") or len(captions.encode()) > 2*1024*1024:
            raise ValueError("字幕需要是 2 MiB 以内的 WebVTT")
        (package/"captions.vtt").write_text(captions,encoding="utf-8")
    (package/"asset.json").write_text(json.dumps(dict(title=args.title.strip(),source=args.source.strip(),
        duration=duration,captions=bool(args.captions),variants=True,
        bytes=sum(f.stat().st_size for f in package.iterdir())),ensure_ascii=False),encoding="utf-8")
    package.rename(root/asset)
if args.web:
    print(json.dumps({"asset":asset}),flush=True)
else:
    print("受控素材已准备，可在所属团队的媒体库登记：",asset)
