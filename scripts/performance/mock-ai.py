"""Synthetic provider for the bounded performance lab."""
import asyncio
import os

import uvicorn

from app.generation import AuthorizedContext
from app.main import create_app


class Stub:
    def __init__(self) -> None:
        self.attempts = 0

    async def generate(self, context: AuthorizedContext) -> str:
        limit = int(os.environ["AMI_PERF_ATTEMPT_LIMIT"])
        if self.attempts >= limit:
            print("PERF_STUB_LIMIT", flush=True)
            raise RuntimeError("Synthetic attempt limit exceeded")
        self.attempts += 1
        print("PERF_STUB_ATTEMPT", flush=True)
        await asyncio.sleep(float(os.environ["AMI_PERF_DELAY"]))
        return context.approved_text


uvicorn.run(
    create_app(Stub(), os.environ["AMI_AI_INTERNAL_TOKEN"]),
    host="127.0.0.1", port=18000, access_log=False, proxy_headers=False,
)
