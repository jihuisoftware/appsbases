"""Package a rights-cleared local video into the team's private media directory."""
import argparse
import json
import os
import subprocess
import tempfile
from pathlib import Path
from uuid import UUID, uuid4

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("--team", type=UUID, required=True)
parser.add_argument("--video", type=Path, required=True)
parser.add_argument("--title", required=True)
parser.add_argument("--source", required=True, help="素材来源与授权说明")
parser.add_argument("--captions", type=Path, help="可选 WebVTT 字幕")
args = parser.parse_args()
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
        subprocess.run(["ffmpeg","-nostdin","-loglevel","error","-protocol_whitelist","file,pipe",*options],
                       cwd=package,check=True)
    encode(["-i",str(args.video.resolve()),"-map","0:v:0","-map","0:a:0?","-c:v","libx264",
            "-vf","scale=trunc(iw/2)*2:trunc(ih/2)*2","-pix_fmt","yuv420p","-preset","veryfast",
            "-force_key_frames","expr:gte(t,n_forced*4)","-c:a","aac","-movflags","+faststart","video.mp4"])
    encode(["-i","video.mp4","-c","copy","-f","hls","-hls_time","4","-hls_playlist_type","vod",
            "-hls_segment_filename","seg-%06d.ts","stream.m3u8"])
    duration = float(subprocess.check_output(["ffprobe","-v","error","-show_entries","format=duration",
                                              "-of","csv=p=0",package/"video.mp4"]))
    if not 0 < duration <= 24*3600:
        raise ValueError("片长应在 24 小时内")
    bitrate = max(1, int((package/"video.mp4").stat().st_size*8/duration*1.5))
    (package/"master.m3u8").write_text(f"#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH={bitrate}\nstream.m3u8\n")
    if args.captions:
        captions = args.captions.read_text(encoding="utf-8-sig")
        if not captions.startswith("WEBVTT") or len(captions.encode()) > 2*1024*1024:
            raise ValueError("字幕需要是 2 MiB 以内的 WebVTT")
        (package/"captions.vtt").write_text(captions,encoding="utf-8")
    (package/"asset.json").write_text(json.dumps(dict(title=args.title.strip(),source=args.source.strip(),
        duration=duration,captions=bool(args.captions)),ensure_ascii=False),encoding="utf-8")
    package.rename(root/asset)
print("受控素材已准备，可在所属团队的媒体库登记：",asset)
