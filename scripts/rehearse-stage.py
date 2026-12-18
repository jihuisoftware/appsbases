"""Exercise the release build behind TLS and recover an isolated PostgreSQL database."""
import json
import hashlib
from concurrent.futures import ThreadPoolExecutor
import os
import re
import shutil
import socket
import ssl
import subprocess
import tempfile
import time
from contextlib import ExitStack
from pathlib import Path
from urllib.error import HTTPError
from urllib.parse import urlencode, urljoin
from urllib.request import HTTPSHandler, ProxyHandler, Request, build_opener
from uuid import uuid4

ROOT = Path(__file__).resolve().parents[1]
ARCHIVE = ROOT / "scripts/pg-archive.sh"


def free_port():
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        return sock.getsockname()[1]


def run(args, env, **options):
    return subprocess.run(args, env=env, cwd=ROOT, check=True, timeout=90, **options)


def stop(process):
    if process.poll() is None:
        process.terminate()
        try:
            process.wait(timeout=10)
        except subprocess.TimeoutExpired:
            process.kill()
            process.wait()


def wait_ready(process, probe):
    end = time.monotonic() + 15
    while time.monotonic() < end:
        if process.poll() is not None:
            raise RuntimeError("服务提前退出")
        try:
            probe()
            return
        except OSError:
            time.sleep(.1)
    raise RuntimeError("服务启动超时")


def rehearse(temp, cleanup):
    # Test data must never use credentials, services or databases from the caller.
    env = {key: value for key, value in os.environ.items()
           if not key.startswith(("PG", "APPSBASES_")) and key not in ("DATABASE_URL", "NODE_ENV")}
    env.update(PGHOST=str(temp), PGUSER="pilot_admin", PGPORT="5432", LC_ALL="C")
    cluster = temp / "cluster"
    run(["initdb", "-D", cluster, "-U", env["PGUSER"], "--no-locale", "--encoding=UTF8",
         "--auth-local=trust", "--auth-host=reject"], env, stdout=subprocess.DEVNULL)
    start_pg = ["pg_ctl", "-D", cluster, "-l", temp / "postgres.log", "-w", "start", "-o",
                f"-k '{temp}' -c listen_addresses='' -c unix_socket_permissions=0700"]
    stop_pg = ["pg_ctl", "-D", cluster, "-m", "fast", "-w", "stop"]
    run(start_pg, env)
    def shutdown_pg():
        if (cluster/"postmaster.pid").exists():
            run(stop_pg, env)
    cleanup.callback(shutdown_pg)
    run(["createuser", "--no-superuser", "--no-createrole", "--no-createdb", "pilot_app"], env)

    def database_url(name):
        return "postgresql://pilot_app@localhost/" + name + "?" + urlencode({"host": str(temp)})

    for i, suite in enumerate(["hub", "console", "products", "workspace", "accounts", "operations", "task-import", "publications", "rate-limit", "pets", "media", "hosted-agent", "feedback"]):
        name = f"suite_{i}"
        run(["createdb", "--owner=pilot_app", name], env)
        run(["node", "--experimental-strip-types", "--test", f"server/{suite}.test.ts"],
            {**env, "APPSBASES_TEST_DATABASE_URL": database_url(name)})

    run(["createdb", "--owner=pilot_app", "pilot_source"], env)
    tls_port = free_port()
    api_port = free_port()
    while api_port == tls_port:
        api_port = free_port()
    origin = f"https://127.0.0.1:{tls_port}"
    showcase_port=free_port()
    while showcase_port in [api_port,tls_port]:
        showcase_port=free_port()
    cert = temp / "tls.crt"
    key = temp / "tls.key"
    run(["openssl", "req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "1",
         "-subj", "/CN=127.0.0.1", "-addext", "subjectAltName=IP:127.0.0.1",
         "-keyout", key, "-out", cert], env, stderr=subprocess.DEVNULL)
    nginx = temp / "nginx.conf"
    nginx.write_text(f"""
worker_processes 1;
pid "{temp}/nginx.pid";
error_log stderr error;
events {{ worker_connections 64; }}
http {{
    access_log off;
    client_body_temp_path "{temp}/body";
    proxy_temp_path "{temp}/proxy";
    fastcgi_temp_path "{temp}/fastcgi";
    uwsgi_temp_path "{temp}/uwsgi";
    scgi_temp_path "{temp}/scgi";
    types {{ text/html html; text/javascript js; text/css css; video/mp4 mp4; image/svg+xml svg; image/webp webp; image/png png; }}
    upstream appsbases_api {{ server 127.0.0.1:{api_port}; }}
    server {{
        listen 127.0.0.1:{tls_port} ssl;
        ssl_certificate "{cert}";
        ssl_certificate_key "{key}";
        root "{ROOT}/dist";
        include "{ROOT}/deploy/nginx-locations.conf";
    }}
    server {{
        listen 127.0.0.1:{showcase_port} ssl;
        ssl_certificate "{cert}";
        ssl_certificate_key "{key}";
        root "{ROOT}/dist-showcase";
        include "{ROOT}/deploy/showcase-nginx.conf";
    }}
}}
""")
    gateway = subprocess.Popen(["nginx", "-p", str(temp), "-e", "stderr", "-c", str(nginx),
                                "-g", "daemon off;"], env=env)
    cleanup.callback(stop, gateway)
    opener = build_opener(ProxyHandler({}), HTTPSHandler(context=ssl.create_default_context(cafile=cert)))

    def request(path, method="GET", data=None, cookie="", expected=200, source=origin, forwarded=None, byte_range=None):
        headers = {"Origin": source, "Content-Type": "application/json", "Cookie": cookie}
        if forwarded:
            headers["X-Forwarded-For"] = forwarded
        if byte_range:
            headers["Range"] = byte_range
        payload = json.dumps(data).encode() if data is not None else None
        try:
            response = opener.open(Request(origin+path, payload, headers, method=method), timeout=4)
        except HTTPError as error:
            if error.code != expected:
                raise
            response = error
        with response:
            assert response.status == expected, (path, response.status)
            raw = response.read()
            content = json.loads(raw) if raw and response.headers.get_content_type() == "application/json" else raw
            return content, response.headers

    wait_ready(gateway, lambda: request("/"))
    slugs = ["homepage","operation-agent","orange-agent","orange-streaming","pet-street"]
    static=f"https://127.0.0.1:{showcase_port}"
    for page in ["/"]+[f"/products/{slug}/" for slug in slugs]:
        with opener.open(static+page,timeout=4) as response:
            html=response.read()
            assert response.status==200 and b'view=desk' not in html
            assert b'rel="canonical"' in html and b'property="og:image"' in html
    for path in ["/unknown/path/","/api/health/live","/apps/homepage/"]:
        try:
            opener.open(static+path,timeout=4)
            raise AssertionError(path)
        except HTTPError as error:
            assert error.code==404 and "页面未找到" in error.read().decode()
    pages = ["/"] + [f"/{area}/{slug}/" for area in ["products","apps"] for slug in slugs]
    for page in pages:
        html, headers = request(page)
        assert headers.get("Cache-Control") == "no-cache" and b'id="root"' in html
        scripts = re.findall(rb'<script[^>]+src="([^"]+)"', html)
        styles = re.findall(rb'<link rel="stylesheet"[^>]+href="([^"]+)"', html)
        assert scripts and styles
        for asset in scripts + styles:
            content, headers = request(urljoin(page, asset.decode()))
            assert content and "immutable" in headers["Cache-Control"]
        if not page.startswith("/apps/"):
            assert b'<h1' in html and b'property="og:description"' in html
            assert "台州集汇软件" in html.decode()
            links = [urljoin(page, link.decode()) for link in re.findall(rb'<a [^>]*href="([^"]+)"', html)]
            covers = re.findall(rb'<img [^>]*src="([^"]+\.svg)"',html)
            assert len(covers) >= (6 if page == "/" else 2)
            for cover in covers:
                assert request(urljoin(page,cover.decode()))[0].startswith(b"<svg")
            if page == "/":
                assert {f"/products/{slug}/" for slug in slugs}.issubset(links)
                assert not any(link.startswith("/apps/") for link in links)
            else:
                app = page.replace("/products/","/apps/")
                assert "/#projects" in links
                if page=="/products/orange-streaming/":
                    assert app not in links and "多平台推流" in html.decode()
                else:
                    assert app in links
                for link in links:
                    if link.startswith(app):
                        assert request(link)[0] == request(app)[0]
    assert len(re.findall(b'<loc>',request('/sitemap.xml')[0]))==6
    assert b'Sitemap:' in request('/robots.txt')[0]
    for slug in ['home',*slugs]:
        assert request('/share/'+slug+'.png')[0].startswith(b'\x89PNG')
    worker = next((ROOT/"dist/assets").glob("pdf.worker*.mjs"))
    assert request("/assets/"+worker.name)[1].get_content_type()=="text/javascript"
    sample, headers = request("/media/wave.mp4",byte_range="bytes=0-15",expected=206)
    assert len(sample) == 16 and headers.get_content_type() == "video/mp4"
    assert "页面未找到" in request("/not-a-registered-route", expected=404)[0].decode()

    error_log = temp / "api-errors.log"
    errors = cleanup.enter_context(error_log.open("a"))
    def start_api(name, bootstrap=False, state="state"):
        args = ["node", "--experimental-strip-types", "server/start.ts"]
        if bootstrap:
            args.append("--bootstrap")
        process = subprocess.Popen(args, cwd=ROOT, stderr=errors, env={**env, "NODE_ENV": "production", "APPSBASES_RELEASE":"stage",
            "APPSBASES_PILOT_METRICS":"1",
            "DATABASE_URL": database_url(name), "APPSBASES_ORIGINS": origin,
            "APPSBASES_API_PORT": str(api_port), "APPSBASES_TRUST_PROXY":"1", "APPSBASES_STATE": str(temp/state)})
        cleanup.callback(stop, process)
        def listen():
            with socket.create_connection(("127.0.0.1", api_port), timeout=1):
                pass
        wait_ready(process, listen)
        return process

    api = start_api("pilot_source", True)
    assert request("/api/health/ready")[0] == {"ok": True}
    ops = "/api/operations/"
    pub = "/api/publications/"
    password = str(uuid4())
    def sign_in(path, login, invite=None):
        data = {"login":login, "name":login, "password":password}
        if invite:
            data["invite"] = invite
        _, headers = request(ops+path, "POST", data)
        cookie = headers["Set-Cookie"]
        assert all(flag in cookie for flag in ["Secure", "HttpOnly", "SameSite=Strict", "Path=/api;"])
        return cookie.split(";")[0]

    admin = sign_in("register", "pilot", (temp/"state/initial-invite.txt").read_text().strip())
    request(ops+"login","POST",{"login":"pilot","password":"incorrect"},expected=401,forwarded="192.0.2.9")
    bucket = run(["psql","-XAt","-d","pilot_source","-c","SELECT source,attempts FROM login_limits"],env,capture_output=True,text=True)
    assert bucket.stdout.strip() == hashlib.sha256(b"127.0.0.1").hexdigest()+"|2"
    invite, _ = request(ops+"invitations", "POST", {"canEdit":False}, admin)
    reader = sign_in("register", "reader", invite["invite"])
    pending, _ = request(ops+"invitations", "POST", {"canEdit":True}, admin)
    actor = request(ops+"board", cookie=admin)[0]["user"]["id"]
    feedback = "/api/feedback/"
    assert request(feedback)[0] == {"channel":None}
    toggle = {"actorId":actor,"enabled":True,"channel":None}
    request(feedback+"channel","PATCH",toggle,reader,403)
    channel = request(feedback+"channel","PATCH",toggle,admin)[0]["channel"]
    assert request(feedback)[0] == {"channel":channel}
    visitor = {"channel":channel,"requestId":str(uuid4()),"product":"orange-agent","message":"试点反馈样本"}
    request(feedback,"POST",visitor,expected=403,source="https://foreign.invalid")
    receipt = request(feedback,"POST",visitor)[0]
    assert request(feedback,"POST",visitor)[0] == receipt
    request(feedback+"inbox",expected=401)
    request(feedback+"inbox",cookie=reader,expected=403)
    assert [r["id"] for r in request(feedback+"inbox",cookie=admin)[0]["items"]] == [receipt["id"]]
    request(ops+"members/"+actor+"/editorial", "PATCH", {"role":"publisher"}, admin)
    task_data = {"title":"恢复演练", "requestId":str(uuid4())}
    request(ops+"tasks", "POST", task_data, admin, 403, source="https://foreign.invalid")
    task = request(ops+"tasks", "POST", task_data, admin)[0]["id"]
    previous_board = request(ops+"board",cookie=admin)[0]
    check_board = ops+"board?after="+previous_board["revision"]
    assert request(check_board,cookie=admin)[0] == {"unchanged":True}
    assert request(check_board,cookie=reader)[0]["user"]["id"] != actor
    handoff = {"stage":"已完成","version":1,"requestId":str(uuid4()),"title":"已复核发布材料","assignee":actor,"due":"2026-12-15"}
    request(ops+"tasks/"+task,"PATCH",handoff,admin)
    assert request(check_board,cookie=admin)[0]["tasks"][0]["version"]==2
    conflict = request(ops+"tasks/"+task,"PATCH",{**handoff,"requestId":str(uuid4())},admin,409)[0]
    assert conflict["latest"]["version"] == 2 and conflict["latest"]["assignee"] == actor
    work = str(uuid4())
    draft = {"id":work,"title":"已批准版本","summary":"摘要","body":"第一版","category":"交互设计","experience":"/apps/pet-street/"}
    share = "/works/"+work
    request(pub+"drafts", "POST", draft, admin)
    request(share,expected=404)
    request(pub+work+"/publish", "POST", {"version":1,"expectedPublished":None}, admin)
    request(pub+work+"/draft", "PATCH", {**draft,"version":1,"title":"第二版草稿"},admin)
    shared, headers = request(share)
    assert headers["Cache-Control"]=="no-store" and headers.get_content_type()=="text/html"
    assert f'property="og:url" content="{origin}{share}"' in shared.decode()
    assert "已批准版本" in shared.decode() and "第二版草稿" not in shared.decode()
    assert request(share,"HEAD")[1]["X-Work-Version"]=="1"
    archive = temp/"source.dump"
    media_path = "/api/media/"
    team = request(media_path,cookie=admin)[0]["user"]["team_id"]
    reader_id = request(media_path,cookie=reader)[0]["user"]["id"]
    topic = {"title":"会话恢复验收","messages":[{"role":"user","content":"私人提问"},{"role":"assistant","content":"部分正文","status":"stopped"}]}
    archive_input = {"ownerId":reader_id,"topic":topic,"localId":"first","source":"https://example.test"}
    account_record = request("/api/agent/topics","POST",archive_input,reader)[0]["entry"]["id"]
    assert not request("/api/agent/topics","POST",archive_input,reader)[0]["added"]
    account_path = "/api/agent/topics/"+account_record
    request(account_path,cookie=admin,expected=404)
    # A database fixture represents a worker that was active at the instant of the snapshot.
    hosted_topic, hosted_run = str(uuid4()), str(uuid4())
    seed = [{"prompt":"在哪儿续聊？","answer":"在我的托管主题中。"}]
    fixture = f"""INSERT INTO hosted_topics(id,owner,title,seed) VALUES('{hosted_topic}','{reader_id}','恢复验收','{json.dumps(seed)}'::jsonb);
      INSERT INTO hosted_runs(id,owner,topic,ordinal,question_id,prompt,model,answer,status,lease_until)
      SELECT item,'{reader_id}','{hosted_topic}',n,item,'验收问答','fixture','历史回复'||n,'complete',now()
      FROM (SELECT n,gen_random_uuid() AS item FROM generate_series(1,13) n) AS history;
      INSERT INTO hosted_runs(id,owner,topic,ordinal,question_id,prompt,model,answer,lease_until)
      VALUES('{hosted_run}','{reader_id}','{hosted_topic}',14,'{hosted_run}','测试','fixture','已保存部分',now()+interval '1 hour');
      INSERT INTO hosted_usage(owner,day,used) VALUES('{reader_id}',(now() AT TIME ZONE 'UTC')::date,1);"""
    run(["psql","-X","-v","ON_ERROR_STOP=1","-d","pilot_source","-c",fixture],{**env,"PGUSER":"pilot_app"})
    archived_desk = request("/api/agent/hosted/",cookie=reader)[0]
    bookmark = {"ownerId":reader_id,"title":"个人波形","url":"https://sample.invalid/wave.mp4","hls":False}
    assert request(media_path+"bookmarks","POST",bookmark,reader)[0]["added"]
    assert not request(media_path+"bookmarks","POST",bookmark,reader)[0]["added"]
    assert not request(media_path,cookie=admin)[0]["bookmarks"]
    subtitles = temp/"test.vtt"
    subtitles.write_text("WEBVTT\n\n00:00:00.000 --> 00:00:03.000\n测试字幕\n")
    run(["python3","scripts/prepare-media.py","--team",team,"--video",ROOT/"public/media/wave.mp4",
         "--title","测试片目","--source","项目样片，仅供验收","--captions",subtitles],{**env,"APPSBASES_STATE":str(temp/"state")})
    asset = request(media_path,cookie=admin)[0]["assets"][0]["id"]
    media_id = str(uuid4())
    item = media_path+"items/"+media_id
    request(media_path+"items","POST",{"id":media_id,"assetId":asset,"title":"播放验收","ownerId":actor,"viewer":reader_id},admin)
    request(item+"/publish","POST",{"ownerId":actor,"version":1},admin)
    lease = request(item+"/play","POST",{"ownerId":reader_id},reader)[0]["id"]
    play = media_path+"play/"+lease+"/"
    for name in ["master.m3u8","stream.m3u8","low.m3u8","low-000000.ts","poster.jpg","seg-000000.ts","captions.vtt","video.mp4"]:
        data, headers = request(play+name,cookie=reader)
        assert data and headers["Cache-Control"] == "no-store"
        request(play+name,cookie=admin,expected=404)
    request(item+"/poster",cookie=reader)
    request(item+"/poster",expected=401)
    part, headers = request(play+"video.mp4",cookie=reader,expected=206,byte_range="bytes=12-51")
    assert part == data[12:52] and headers["Content-Range"]=="bytes 12-51/"+str(len(data))
    assert request(play+"video.mp4","HEAD",cookie=reader)[1]["Content-Length"]==str(len(data))
    request(play+"video.mp4",cookie=reader,expected=416,byte_range="bytes=999999999-")
    request(media_path+"leases/"+lease+"/progress","PUT",{"ownerId":reader_id,"sequence":1,"position":4},reader)
    pet_id, entry_id = str(uuid4()), str(uuid4())
    pet_base = "/api/pets/"
    timeline = pet_base+pet_id+"/entries"
    photo_path = timeline+"/"+entry_id+"/photo"
    request(pet_base,"POST",{"ownerId":actor,"id":pet_id,"name":"团子","species":"猫"},admin)
    request(timeline,"POST",{"ownerId":actor,"id":entry_id,"time":"2026-10-01T08:00:00.000Z","zone":"Asia/Shanghai","activity":"玩耍","note":"虚构记录"},admin)
    photo = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jAioAAAAASUVORK5CYII="
    request(photo_path,"PUT",{"ownerId":actor,"photo":photo},admin)
    correction = {"ownerId":actor,"version":2,"activity":"喂食","time":"2026-10-01T10:02:03.456Z","zone":"Asia/Shanghai","note":"已更正的晚餐"}
    corrected = request(timeline+"/"+entry_id,"PATCH",correction,admin)[0]
    assert corrected["version"]==3 and corrected["has_photo"] and corrected["occurred_at"]==correction["time"]
    assert request(timeline+"/"+entry_id,"PATCH",correction,admin)[0]==corrected
    stale = request(timeline+"/"+entry_id,"PATCH",{**correction,"note":"旧设备修改"},admin,409)[0]
    assert stale["latest"]==corrected
    request(timeline+"/"+entry_id,"PATCH",{**correction,"ownerId":reader_id},reader,404)
    request(pet_base+pet_id,"PATCH",{"ownerId":actor,"version":1,"name":"团子一号","species":"猫","avatar":photo},admin)
    request(photo_path+"?version=2",cookie=admin,expected=404)
    original, photo_headers = request(photo_path,cookie=admin)
    assert photo_headers["Cache-Control"]=="no-store" and photo_headers.get_content_type()=="image/png"
    export = request(pet_base+pet_id+"/exports","POST",{"ownerId":actor,"photos":True},admin)[0]
    download = pet_base+"exports/"+export["id"]
    snapshot, download_headers = request(download,cookie=admin)
    assert "attachment" in download_headers["Content-Disposition"] and snapshot["entries"][0]["photo"]==photo
    assert snapshot["pet"]["name"]=="团子一号" and snapshot["entries"][0]["note"]==correction["note"]
    assert snapshot["pet"]["avatar"] == photo
    request(download,cookie=reader,expected=404)
    # Exercise the browser upload contract over the actual same-origin gateway.
    boundary = uuid4().hex
    chunks = []
    for field, value in [("title","测试上传"), ("source","团队制作")]:
        chunks.append(f'--{boundary}\r\nContent-Disposition: form-data; name="{field}"\r\n\r\n{value}\r\n'.encode())
    chunks.append(f'--{boundary}\r\nContent-Disposition: form-data; name="video"; filename="demo.mp4"\r\nContent-Type: video/mp4\r\n\r\n'.encode())
    chunks.extend([(ROOT/"public/media/wave.mp4").read_bytes(),f"\r\n--{boundary}--\r\n".encode()])
    upload = Request(origin+media_path+"upload",b"".join(chunks),headers={"Origin":origin,"Cookie":admin,
                      "X-Owner-ID":actor,"Content-Type":"multipart/form-data; boundary="+boundary})
    with opener.open(upload,timeout=60) as response:
        updates = [json.loads(line) for line in response]
    assert updates[-1]["percent"]==100
    spare = updates[-1]["asset"]
    request(media_path+"assets","DELETE",{"ownerId":reader_id,"assetId":spare},reader,403)
    request(media_path+"assets","DELETE",{"ownerId":actor,"assetId":asset},admin,409)
    request(media_path+"assets","DELETE",{"ownerId":actor,"assetId":spare},admin)
    assert not (temp/"state/media"/team/spare).exists()
    personal_site = {"name":"公开个人主页","bio":"站点介绍","avatar":photo,"banner":"","theme":"薄荷","links":[],"photos":[],"articles":[]}
    request(pub+"sites/save","POST",{"actorId":reader_id,"draft":personal_site,"handle":"sample-home","version":0},reader)
    request(pub+"sites/publish","POST",{"actorId":actor,"owner":reader_id,"version":1,"published":None},admin)
    assert "公开个人主页" in request("/works/@sample-home")[0].decode()
    care_path = pet_base+"care/"+pet_id
    request(care_path,"POST",{"actorId":actor,"action":"add","id":str(uuid4()),"kind":"体重","amount":3500,"day":"2025-11-30","note":"复验"},admin)
    request(care_path,cookie=reader,expected=404)
    request(media_path+"organize","POST",{"ownerId":reader_id,"item":media_id,"active":True},reader)
    hub = ops+"hub/"
    fid = str(uuid4())
    sample_bytes = bytes(range(256))*2048
    upload_file = Request(origin+hub+"upload",sample_bytes,headers={"Origin":origin,"Cookie":admin,
        "Content-Type":"application/octet-stream","X-Owner-ID":actor,"X-File-ID":fid,"X-File-Name":"schedule.bin"})
    with opener.open(upload_file,timeout=15) as response:
        assert json.loads(response.read())["id"]==fid
    request(hub+"download/"+fid,cookie=reader,expected=404)
    file_settings={"actorId":actor,"id":fid,"version":1,"folder":"工作资料","shared":True,"title":"进度表.bin"}
    request(hub+"files","PATCH",file_settings,admin)
    request(hub+"messages/"+reader_id,"POST",{"actorId":actor,"id":str(uuid4()),"attachment":fid,"content":"请确认进度"},admin)
    request(hub+"calendar","POST",{"actorId":actor,"id":str(uuid4()),"version":0,"title":"排期会议","note":"演练",
        "starts":"2026-12-18T09:00","ends":"2026-12-18T10:00","shared":True},admin)
    run(["bash", ARCHIVE, "backup", archive], {**env, "PGUSER":"pilot_app","PGDATABASE":"pilot_source"})
    shutil.copytree(temp/"state/media",temp/"recovered-state/media",ignore=shutil.ignore_patterns(".prepare-*"))
    request(item+"/withdraw","POST",{"ownerId":actor,"version":2},admin)
    for name in ["master.m3u8","stream.m3u8","low.m3u8","low-000000.ts","poster.jpg","seg-000000.ts","captions.vtt","video.mp4"]:
        request(play+name,cookie=reader,expected=403)
    request(item+"/poster",cookie=reader,expected=404)
    assert archive.stat().st_mode & 0o077 == 0
    digest=hashlib.sha256(archive.read_bytes()).digest()
    duplicate=subprocess.run(["bash",ARCHIVE,"backup",archive],env={**env,"PGDATABASE":"pilot_source"},
                             capture_output=True,timeout=15)
    assert duplicate.returncode != 0 and hashlib.sha256(archive.read_bytes()).digest() == digest
    request(ops+"tasks", "POST", {"title":"快照后的任务","requestId":str(uuid4())},admin)
    # Restore data and objects under the application owner. Creation rights are temporary, only in this cluster.
    run(["psql","-X","-d","postgres","-c","ALTER ROLE pilot_app CREATEDB"],env)
    started = time.monotonic()
    run(["bash", ARCHIVE, "restore", archive, "pilot_restored"],{**env,"PGUSER":"pilot_app"})
    restore_seconds = time.monotonic() - started
    existing=subprocess.run(["bash",ARCHIVE,"restore",archive,"pilot_source"],env=env,capture_output=True,timeout=15)
    assert existing.returncode != 0
    run(["psql","-X","-d","postgres","-c","ALTER ROLE pilot_app NOCREATEDB"],env)
    assert len(request(ops+"board",cookie=admin)[0]["tasks"]) == 2
    stop(api)
    start_api("pilot_restored",state="recovered-state")
    request(ops+"board",cookie=admin,expected=401)
    request(ops+"register","POST",{"name":"旧邀请","login":"unused","password":password,"invite":pending["invite"]},expected=400)
    admin = sign_in("login","pilot")
    reader = sign_in("login","reader")
    restored_bytes, file_headers=request(hub+"download/"+fid,cookie=reader)
    assert restored_bytes==sample_bytes and "attachment" in file_headers["Content-Disposition"]
    assert request(hub+"messages/"+actor,cookie=reader)[0]["messages"][0]["file_name"]=="进度表.bin"
    assert request(hub+"calendar?after=2026-12-01",cookie=reader)[0]["events"][0]["title"]=="排期会议"
    request(hub+"files","PATCH",{**file_settings,"version":2,"shared":False},admin)
    request(hub+"download/"+fid,cookie=reader,expected=404)
    assert request(hub+"messages/"+actor,cookie=reader)[0]["messages"][0]["file_name"] is None
    assert request(pub+"sites/sample-home")[0]["live"]==personal_site
    assert request(care_path,cookie=admin)[0]["items"][0]["amount"]==3500
    request(care_path,cookie=reader,expected=404)
    assert request(media_path,cookie=reader)[0]["items"][0]["favorite"]
    assert request(item+"/poster",cookie=reader)[1].get_content_type()=="image/jpeg"
    assert request(feedback+"inbox",cookie=admin)[0]["items"][0]["message"] == visitor["message"]
    request(feedback+"inbox/"+receipt["id"],"PATCH",{"actorId":actor,"resolved":True},admin)
    assert not request(feedback+"inbox",cookie=admin)[0]["items"]
    assert request(feedback+"inbox?state=resolved",cookie=admin)[0]["items"][0]["id"] == receipt["id"]
    request(feedback+"channel","PATCH",{**toggle,"channel":channel,"enabled":False},admin)
    request(feedback,"POST",{**visitor,"requestId":str(uuid4())},expected=409)
    assert request(account_path,cookie=reader)[0]["messages"] == topic["messages"]
    hosted_path = "/api/agent/hosted/runs/"+hosted_run
    recovered = request(hosted_path,cookie=reader)[0]
    assert recovered["answer"] == "已保存部分" and recovered["status"] == "interrupted"
    thread_path = "/api/agent/hosted/topics/"+hosted_topic
    latest = request(thread_path,cookie=reader)[0]
    assert latest["topic"]["seed"] == seed and latest["runs"][-1]["id"] == hosted_run
    assert len(latest["runs"]) == 12 and latest["before"] == 3
    older = request(thread_path+"?before=3",cookie=reader)[0]
    assert [r["answer"] for r in older["runs"]] == ["历史回复1","历史回复2"] and older["before"] is None
    recovered_desk = request("/api/agent/hosted/",cookie=reader)[0]
    expected_usage = archived_desk["used"] if archived_desk["resetAt"] == recovered_desk["resetAt"] else 0
    assert recovered_desk["used"] == expected_usage
    request(thread_path,cookie=admin,expected=404)
    request(hosted_path,cookie=admin,expected=404)
    request(account_path,cookie=admin,expected=404)
    request(play+"video.mp4",cookie=reader,expected=404)
    restored = request(item+"/play","POST",{"ownerId":reader_id},reader)[0]
    assert [b["url"] for b in request(media_path,cookie=reader)[0]["bookmarks"]] == [bookmark["url"]]
    assert not request(media_path,cookie=admin)[0]["bookmarks"]
    assert restored["position"]==4
    assert request(media_path+"play/"+restored["id"]+"/video.mp4",cookie=reader)[0]==data
    board = request(ops+"board",cookie=reader)[0]
    assert request(timeline,cookie=admin)[0]["entries"][0]==corrected
    assert request(pet_base,cookie=admin)[0]["pets"][0]["name"]=="团子一号"
    assert request(pet_base+pet_id+"/avatar?version=2",cookie=admin)[0]==original
    request(pet_base+pet_id+"/avatar",cookie=reader,expected=404)
    assert request(photo_path,cookie=admin)[0]==original
    request(photo_path,cookie=reader,expected=404)
    request(download,cookie=admin,expected=404)
    assert [(t["id"],t["stage"],t["version"]) for t in board["tasks"]] == [(task,"已完成",2)]
    assert not board["user"]["can_edit"]
    request(ops+"tasks","POST",task_data,reader,403)
    history = request(ops+"tasks/"+task+"/history",cookie=admin)[0]
    assert [row["version"] for row in history] == [2,1]
    assert history[0]["before"]["title"] == "恢复演练" and history[0]["after"]["title"] == handoff["title"]
    assert history[0]["after"]["assignee"] == actor and history[0]["after"]["due"] == handoff["due"]
    restored_report = request(ops+"report",cookie=reader)[0]
    assert "已完成 1 项" in restored_report["text"] and handoff["title"] not in restored_report["unfinished"]
    assert request(ops+"tasks","POST",task_data,admin)[0]["id"] == task
    public, headers = request(pub+work)
    assert headers["Cache-Control"]=="no-store" and public["title"]=="已批准版本"
    restored_page = request(share)[0].decode()
    assert 'href="/apps/pet-street/"' in restored_page and "交互设计" in restored_page
    featured, headers = request(pub+"?limit=3")
    assert headers["Cache-Control"]=="no-store" and [w["title"] for w in featured]==["已批准版本"]
    request(pub+"?limit=0",expected=400)
    assert request(pub+"desk",cookie=admin)[0]["works"][0]["title"]=="第二版草稿"
    request(pub+work+"/withdraw","POST",{"expectedPublished":1},admin)
    request(pub+work,expected=404)
    withdrawn = request(share,expected=404)[0].decode()
    assert "已批准版本" not in withdrawn and "返回作品列表" in withdrawn
    request(share,"HEAD",expected=404)
    assert request(pub)[0] == []
    assert request(pub+"?limit=3")[0] == []
    # Local fault injection and alert correlation, without sending notifications.
    run(stop_pg,env)
    failure, headers = request(ops+"tasks","POST",{"title":"模拟中断写入","requestId":str(uuid4())},admin,500)
    request_id = headers["X-Request-Id"]
    assert failure["requestId"] == request_id
    log = error_log.read_text()
    assert "模拟中断写入" not in log and password not in log
    assert any(row["requestId"] == request_id and row["release"] == "stage" and row["status"] == 500
               for row in (json.loads(line) for line in log.splitlines() if line.startswith('{"event":"api_error"')))
    assert request("/api/health/live")[0] == {"ok": True}
    request("/api/health/ready",expected=503)
    run(start_pg,env)
    assert request("/api/health/ready")[0] == {"ok": True}
    assert request(ops+"board",cookie=admin)[0]["tasks"][0]["id"] == task
    # Seven independent handoffs in an isolated restored DB, not seven elapsed days.
    assert len(request(ops+"board",cookie=reader)[0]["tasks"]) == 1
    request(ops+"members/"+reader_id,"PATCH",{"canEdit":True},admin)
    times = []
    def poll(cookie):
        started = time.monotonic()
        current = request(ops+"board",cookie=cookie)[0]
        times.append((time.monotonic()-started)*1000)
        return current
    with ThreadPoolExecutor(max_workers=4) as pool:
        for i in range(7):
            entry = {"title":"模拟交接 "+str(i),"requestId":str(uuid4()),"assignee":reader_id}
            new_id = request(ops+"tasks","POST",entry,admin)[0]["id"]
            path = ops+"tasks/"+new_id
            edit = {"stage":"已完成","requestId":str(uuid4()),"version":1}
            writes = [pool.submit(request,path,"PATCH",edit,reader) for _ in range(2)]
            reads = [pool.submit(poll,cookie) for cookie in [admin,reader]]
            assert all(w.result()[0]["version"]==2 for w in writes)
            for read, cookie in zip(reads,[admin,reader]):
                marker=read.result()["revision"]
                board=request(ops+"board?after="+marker,cookie=cookie)[0]
                if "unchanged" in board:
                    board=read.result()
                assert next(t for t in board["tasks"] if t["id"]==new_id)["version"]==2
            assert len(request(path+"/history",cookie=admin)[0]) == 2
            assert f"已完成 {i+2} 项" in request(ops+"report",cookie=admin)[0]["text"]
    request(ops+"members/"+reader_id,"PATCH",{"canEdit":False},admin)
    log=error_log.read_text()
    metrics=[json.loads(line) for line in log.splitlines() if line.startswith('{"event":"team_request"')]
    assert sum(row["replayed"] for row in metrics) >= 7
    assert any(row["conflict"] and row["status"] == 409 for row in metrics)
    assert any(row["operation"] == "report" and row["durationMs"] >= 0 for row in metrics)
    assert any(row["requestId"] == request_id and row["status"] == 500 for row in metrics)
    assert "模拟交接" not in log and "模拟中断写入" not in log and password not in log
    print(f"模拟 7 轮交接，14 次并发看板读取最大耗时 {max(times):.1f} ms，重复写入、版本与简报核对通过，失败写入可关联日志。")
    print(f"样本备份 {archive.stat().st_size} 字节，创建新库并还原用时 {restore_seconds:.2f} 秒。")
    print("通过：真实 PostgreSQL、HTTPS、构建产物、独立还原、会话失效、权限与历史、草稿隔离和撤回。")


if __name__ == "__main__":
    if not __debug__:
        raise SystemExit("验收脚本需要启用 Python 断言")
    for command in ["node","initdb","pg_ctl","createdb","createuser","pg_dump","pg_restore","psql","openssl","nginx"]:
        if not shutil.which(command):
            raise SystemExit(f"PATH 缺少 {command}")
    if not all((ROOT/folder/"index.html").is_file() for folder in ("dist","dist-showcase")):
        raise SystemExit("请先运行 npm run build 和 npm run build:site")
    with tempfile.TemporaryDirectory(prefix="appsbases-stage-") as directory, ExitStack() as stack:
        rehearse(Path(directory), stack)
