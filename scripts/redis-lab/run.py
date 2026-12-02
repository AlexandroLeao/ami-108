#!/usr/bin/env python3
"""Standalone, synthetic, post-authorization file cache experiment. Not a game runtime."""
import concurrent.futures
import hashlib
import json
import os
from pathlib import Path
import re
import secrets
import socket
import statistics
import subprocess
import tempfile
import time

import redis
from redis.backoff import NoBackoff
from redis.retry import Retry

IMAGE = "redis:8.6.8-alpine"
PORT = 16379
TTL = 30
SIZES = {"small": 64 * 1024, "large": 512 * 1024}
VERSIONS = ("v1", "v2")
if os.environ.get("GITHUB_ACTIONS") != "true" or os.environ.get("GITHUB_REPOSITORY") != "AlexandroLeao/ami-108":
    raise SystemExit("Refusing: this launcher is restricted to the repository's disposable CI runner")
run = os.environ.get("GITHUB_RUN_ID", "")
attempt = os.environ.get("GITHUB_RUN_ATTEMPT", "")
if not re.fullmatch(r"\d+", run) or not re.fullmatch(r"\d+", attempt):
    raise SystemExit("Refusing: missing runner identity")
name = f"ami07-lab-{run}-{attempt}"
try:
    with socket.create_connection(("127.0.0.1", PORT), timeout=0.2):
        raise SystemExit("Refusing: laboratory port is already in use")
except ConnectionRefusedError:
    pass

def docker(args, timeout=30):
    result = subprocess.run(["docker", *args], capture_output=True, text=True, timeout=timeout)
    if result.returncode:
        raise RuntimeError("Docker operation failed: " + args[0])
    return result.stdout.strip()

password = secrets.token_hex(24)  # disposable lab credential; never print
cid = ""
client = None

def key(version, asset):
    assert version in VERSIONS and asset in SIZES
    return f"ami108:lab:asset:{version}:{asset}"

def percentile(samples, p):
    ordered = sorted(samples)
    return ordered[max(0, min(len(ordered) - 1, (len(ordered) * p + 99) // 100 - 1))]

def report(values):
    return {"samples": len(values), "p50_ms": round(statistics.median(values), 4),
            "p95_ms": round(percentile(values, 95), 4)}

try:
    cid = docker(["run", "--pull=never", "--rm", "-d", "--name", name,
                  "--label", "ami108.lab=ami07", "--memory", "192m", "--cpus", "1",
                  "--pids-limit", "100", "--tmpfs", "/data:rw,size=16m",
                  "-p", f"127.0.0.1:{PORT}:6379", IMAGE, "redis-server",
                  "--save", "", "--appendonly", "no", "--maxmemory", "48mb",
                  "--maxmemory-policy", "allkeys-lru", "--requirepass", password])
    assert re.fullmatch(r"[a-f0-9]{64}", cid)
    identity = json.loads(docker(["inspect", cid]))[0]
    assert identity["Id"] == cid
    assert identity["Name"] == "/" + name
    assert identity["Config"]["Image"] == IMAGE
    assert identity["Config"]["Labels"]["ami108.lab"] == "ami07"
    assert identity["NetworkSettings"]["Ports"]["6379/tcp"] == [
        {"HostIp": "127.0.0.1", "HostPort": str(PORT)}]
    assert identity["HostConfig"]["Memory"] == 192 * 1024 * 1024
    assert identity["HostConfig"]["Tmpfs"]["/data"].startswith("rw,size=16m")
    client = redis.Redis(host="127.0.0.1", port=PORT, password=password,
                         socket_timeout=0.3, socket_connect_timeout=0.3,
                         retry=Retry(NoBackoff(), 0), decode_responses=False)
    for _ in range(30):
        try:
            if client.ping():
                break
        except redis.RedisError:
            time.sleep(0.1)
    else:
        raise RuntimeError("Redis lab not ready")
    assert client.info("server")["redis_version"] == "8.6.8"
    assert redis.__version__ == "7.4.1"
    assert client.dbsize() == 0
    assert client.config_get("save")["save"] == ""
    assert client.config_get("appendonly")["appendonly"] == "no"
    unauth = redis.Redis(host="127.0.0.1", port=PORT, socket_timeout=0.3,
                         socket_connect_timeout=0.3, retry=Retry(NoBackoff(), 0))
    try:
        unauth.get(key("v1", "small"))
        raise AssertionError("Unauthenticated cache read was accepted")
    except redis.AuthenticationError:
        pass
    finally:
        unauth.close()

    with tempfile.TemporaryDirectory(prefix="ami07-fixtures-") as tmp:
        files = {}
        hashes = {}
        for version in VERSIONS:
            for asset, size in SIZES.items():
                payload = hashlib.shake_256(f"synthetic-{version}-{asset}".encode()).digest(size)
                path = Path(tmp) / f"{version}-{asset}.bin"
                path.write_bytes(payload)
                files[(version, asset)] = path
                hashes[(version, asset)] = hashlib.sha256(payload).digest()

        def load(allowed, requested, version, use_cache, backend=client):
            # The capability check is deliberately before any lookup or fallback.
            # This is a synthetic boundary model, not the actual session guard.
            if requested != allowed or requested not in SIZES or version not in VERSIONS:
                raise PermissionError("Unauthorized synthetic asset")
            expected = hashes[(version, requested)]
            if use_cache:
                try:
                    value = backend.get(key(version, requested))
                    if value is not None and hashlib.sha256(value).digest() == expected:
                        return value, "hit"
                except redis.RedisError:
                    pass
            value = files[(version, requested)].read_bytes()
            assert hashlib.sha256(value).digest() == expected
            if use_cache:
                try:
                    backend.set(key(version, requested), value, ex=TTL)
                except redis.RedisError:
                    pass
            return value, "source"

        assert load("small", "small", "v1", False)[1] == "source"
        assert client.dbsize() == 0
        assert load("small", "small", "v1", True)[1] == "source"
        assert load("small", "small", "v1", True)[1] == "hit"
        assert 0 < client.ttl(key("v1", "small")) <= TTL
        assert load("small", "small", "v2", True)[1] == "source"
        assert load("small", "small", "v2", True)[0] != load("small", "small", "v1", True)[0]
        assert load("large", "large", "v1", True)[1] == "source"

        class ForbiddenBackend:
            def get(self, *_):
                raise AssertionError("Denied request reached cache")
            def set(self, *_args, **_kwargs):
                raise AssertionError("Denied request wrote cache")

        for bad, version in [("large", "v1"), ("unknown", "v1"), ("small", "v3")]:
            try:
                load("small", bad, version, True, ForbiddenBackend())
                raise AssertionError("Unauthorized fixture returned")
            except PermissionError:
                pass
        assert client.pexpire(key("v1", "small"), 100)
        deadline = time.monotonic() + 2
        while client.exists(key("v1", "small")) and time.monotonic() < deadline:
            time.sleep(0.05)
        assert not client.exists(key("v1", "small"))
        assert load("small", "small", "v1", True)[1] == "source"
        assert client.delete(key("v1", "small")) == 1
        assert load("small", "small", "v1", True)[1] == "source"
        client.set(key("v1", "small"), b"invalid-synthetic-data", ex=TTL)
        assert load("small", "small", "v1", True)[1] == "source"
        assert load("small", "small", "v1", True)[1] == "hit"

        def bench(asset, workers, cached):
            def worker():
                samples = []
                for _ in range(20):
                    start = time.perf_counter()
                    _, origin = load(asset, asset, "v1", cached)
                    samples.append((time.perf_counter() - start) * 1000)
                    assert origin == ("hit" if cached else "source")
                return samples
            # Both paths read identical bytes and validate their digest.
            load(asset, asset, "v1", False)
            if cached:
                load(asset, asset, "v1", True)
            start = time.perf_counter()
            with concurrent.futures.ThreadPoolExecutor(max_workers=workers) as pool:
                samples = [v for group in pool.map(lambda _: worker(), range(workers)) for v in group]
            wall = time.perf_counter() - start
            return {**report(samples), "reads_per_second": round(len(samples)/wall, 2),
                    "wall_seconds": round(wall, 4)}

        for asset, size in SIZES.items():
            for workers in (1, 2, 5):
                for trial in (1, 2, 3):
                    for cached in ((False, True) if trial % 2 else (True, False)):
                        print(json.dumps({"asset_bytes": size, "workers": workers, "trial": trial,
                                          "mode": "redis_hit" if cached else "direct_file",
                                          **bench(asset, workers, cached)}), flush=True)
        memory = client.info("memory")
        assert client.dbsize() <= len(SIZES) * len(VERSIONS)
        print(json.dumps({"version": "8.6.8", "client": redis.__version__,
                          "redis_used_memory_peak_bytes": memory["used_memory_peak"],
                          "keys": client.dbsize()}), flush=True)
        # A real stopped Redis, not merely a mocked exception.
        docker(["stop", "--time", "2", cid])
        cid = ""
        started = time.perf_counter()
        try:
            client.ping()
            raise AssertionError("Redis was not stopped")
        except redis.RedisError:
            pass
        assert load("small", "small", "v1", True)[1] == "source"
        assert load("large", "large", "v1", False)[1] == "source"
        print(json.dumps({"checks": {"authorization_before_cache": True, "auth_required": True,
              "version_isolation": True, "expiration": True, "invalidation": True,
              "corrupt_value_fallback": True, "stopped_redis_fallback": True,
              "disabled_cache": True}, "failure_probe_wall_ms": round((time.perf_counter()-started)*1000, 3),
              "status": "passed"}), flush=True)
finally:
    if client is not None:
        client.close()
    if cid and re.fullmatch(r"[a-f0-9]{64}", cid):
        # Only the exact container ID created by this process.
        docker(["stop", "--time", "2", cid])
