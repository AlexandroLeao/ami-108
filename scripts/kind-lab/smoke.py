#!/usr/bin/env python3
"""Fixed loopback smoke, against the CI-owned cluster only."""
import json
import os
import re
import subprocess
import time
import urllib.request
import uuid

assert os.environ.get("GITHUB_ACTIONS") == "true"
assert os.environ.get("GITHUB_REPOSITORY") == "AlexandroLeao/ami-108"
assert os.environ.get("KUBECONFIG")
run = os.environ["GITHUB_RUN_ID"]
attempt = os.environ["GITHUB_RUN_ATTEMPT"]
assert run.isdigit() and attempt.isdigit()
def kubectl(*args):
    return subprocess.check_output(["kubectl", *args], text=True, timeout=150)
assert kubectl("config", "current-context").strip() == f"kind-ami108-{run}-{attempt}"
def k(*args):
    return kubectl("-n", "ami108-lab", *args)
class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None
opener = urllib.request.build_opener(urllib.request.ProxyHandler({}), NoRedirect())
ORIGIN = "http://127.0.0.1:13000"
cookie = ""
def call(path, method="GET", payload=None):
    headers = {"Origin": ORIGIN}
    if cookie:
        headers["Cookie"] = cookie
    data = None
    if payload is not None:
        data = json.dumps(payload).encode()
        headers["Content-Type"] = "application/json"
    req = urllib.request.Request(ORIGIN + path, data=data, method=method, headers=headers)
    with opener.open(req, timeout=12) as response:
        raw = response.read(128 * 1024)
        return response.status, json.loads(raw), response.headers
for _ in range(40):
    try:
        status, view, _ = call("/health")
        if status == 200 and view == {"status": "ok", "service": "web"}:
            break
    except (OSError, ValueError):
        pass
    time.sleep(.5)
else:
    raise RuntimeError("Web port-forward not healthy")
def wait_internal_readiness():
    # Pod readiness does not guarantee Service routing has converged.
    # Retry only this read-only probe, never the state-changing requests.
    deadline = time.monotonic() + 30
    attempts = 0
    while time.monotonic() < deadline:
        attempts += 1
        remaining = deadline - time.monotonic()
        if remaining <= 0:
            break
        try:
            result = subprocess.run(
                ["kubectl", "-n", "ami108-lab", "exec", "deployment/web", "--",
                 "node", "-e",
                 "fetch('http://api:3001/health/ready',{signal:AbortSignal.timeout(3000),redirect:'error'}).then(async r=>{if(!r.ok)process.exit(1);console.log(await r.text())}).catch(()=>process.exit(1))"],
                text=True, capture_output=True, timeout=min(6, remaining),
            )
            if result.returncode == 0 and json.loads(result.stdout) == {
                "status": "ready", "service": "api", "database": "ok", "ai": "ok"
            }:
                print(json.dumps({"internal_readiness": True, "attempts": attempts}), flush=True)
                return
        except (subprocess.TimeoutExpired, ValueError):
            pass
        time.sleep(min(0.5, max(0, deadline - time.monotonic())))
    raise RuntimeError("Web-to-API readiness did not converge within 30 seconds")

wait_internal_readiness()
status, created, headers = call("/api/game/session","POST",{"locale":"pt-BR"})
assert status == 201
cookie = headers["Set-Cookie"].split(";",1)[0]
assert re.fullmatch(r"ami_session=[A-Za-z0-9_-]{43}", cookie)
revision = created["revision"]
payload = {"commandId":str(uuid.uuid4()),"expectedRevision":revision,"locale":"en"}
status, result, _ = call("/api/game/locale","PATCH",payload)
assert status == 200 and result["status"] == "APPLIED"
expected = result["view"]["revision"]
assert expected == revision + 1 and result["view"]["locale"] == "en"
_, replay, _ = call("/api/game/locale","PATCH",payload)
assert replay["status"] == "REPLAYED" and replay["view"]["revision"] == expected
old = json.loads(k("get","pods","-l","app=api","-o","json"))["items"][0]["metadata"]["uid"]
k("rollout","restart","deployment/api")
k("rollout","status","deployment/api","--timeout=120s")
new = json.loads(k("get","pods","-l","app=api","-o","json"))["items"][0]["metadata"]["uid"]
assert old != new
wait_internal_readiness()
_, after, _ = call("/api/game/view")
assert after["revision"] == expected and after["locale"] == "en"
_, replay, _ = call("/api/game/locale","PATCH",payload)
assert replay["status"] == "REPLAYED" and replay["view"]["revision"] == expected
counts = k("exec","deployment/db","--","psql","-X","-U","ami_kind","-d","ami_kind","-Atc",
    'SELECT (SELECT count(*) FROM "GameSession") || chr(124) || (SELECT count(*) FROM "GameCommandReceipt")').strip()
assert counts == "1|1", counts
services = json.loads(k("get","services","-o","json"))["items"]
assert {x["metadata"]["name"] for x in services} == {"web","api","ai","db"}
assert all(x["spec"]["type"] == "ClusterIP" for x in services)
pods = json.loads(k("get","pods","-o","json"))["items"]
assert len(pods) == 4
for pod in pods:
    assert pod["spec"]["automountServiceAccountToken"] is False
    assert all(x["resources"]["limits"]["memory"] for x in pod["spec"]["containers"])
    assert all(c["ready"] for c in pod["status"]["containerStatuses"])
print(json.dumps({"status":"passed","services":4,"session_count":1,"receipt_count":1,
 "internal_readiness":True,"api_pod_replaced":True,"revision_preserved":True,"replay_preserved":True,
 "images":[{"app":p["metadata"]["labels"]["app"],"image":p["spec"]["containers"][0]["image"],
 "image_id":p["status"]["containerStatuses"][0]["imageID"],
 "limits":p["spec"]["containers"][0]["resources"]["limits"]} for p in pods]}))
