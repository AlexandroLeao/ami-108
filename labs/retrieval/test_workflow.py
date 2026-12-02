import asyncio
import json
import unittest

from test_grounded import EVIDENCE, retrieve
from workflow import MAX_STEPS, run_workflow


class WorkflowTests(unittest.IsolatedAsyncioTestCase):
    async def test_successful_route(self):
        report = await run_workflow("how to cross?", retrieve)
        self.assertEqual(report.result.source, EVIDENCE[2])
        self.assertEqual(report.path, ("validate", "retrieve", "context", "generate", "verify", "finish"))
        self.assertEqual(len(report.path), MAX_STEPS)

    async def test_invalid_and_empty_context(self):
        async def unexpected(*args):
            raise AssertionError("downstream service called")

        invalid = await run_workflow("", unexpected, unexpected)
        self.assertEqual((invalid.result.status, invalid.path), ("invalid", ("validate", "fallback")))
        for rows in ([], [(*EVIDENCE[:-1], 0.1)]):
            async def weak(*args):
                return rows

            report = await run_workflow("unknown", weak, unexpected)
            self.assertEqual(report.result.status, "insufficient")
            self.assertEqual(report.path, ("validate", "retrieve", "context", "fallback"))

    async def test_bad_generation_is_routed_to_fallback(self):
        for raw, reason in [("invalid", "invalid_output"),
                            (json.dumps({"answer": EVIDENCE[3], "source": "synthetic:fake"}), "unsupported_evidence")]:
            async def generate(context):
                return raw

            report = await run_workflow("question", retrieve, generate)
            self.assertEqual(report.result.reason, reason)
            self.assertEqual(report.path[-2:], ("verify", "fallback"))

    async def test_component_exception_has_deterministic_path(self):
        async def broken(*args):
            raise RuntimeError("private diagnostic")

        for fetch, model, node in ((broken, broken, "retrieve"), (retrieve, broken, "generate")):
            report = await run_workflow("question", fetch, model)
            self.assertEqual(report.result.reason, "component_failure")
            self.assertEqual(report.path[-2:], (node, "fallback"))
            self.assertEqual(report.result.answer, "")

    async def test_timeout_and_step_limit(self):
        async def slow(*args):
            await asyncio.sleep(1)
            return "{}"

        report = await run_workflow("question", retrieve, slow, timeout=0.05)
        self.assertEqual(report.result.reason, "timeout")
        report = await run_workflow("question", retrieve, step_limit=2)
        self.assertEqual(report.result.reason, "step_limit")
