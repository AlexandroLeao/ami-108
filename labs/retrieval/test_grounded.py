import asyncio
import json
import unittest

from grounded import run_chain

EVIDENCE = ("a:1", "a", "synthetic:a", "The ferry crosses the river. Service depends on wind.", 0.8)


async def retrieve(query, top_k):
    return [EVIDENCE]


class GroundedTests(unittest.IsolatedAsyncioTestCase):
    async def test_grounded_answer(self):
        result = await run_chain("How can I cross?", retrieve)
        self.assertEqual(result.status, "answered")
        self.assertEqual(result.answer, "The ferry crosses the river.")
        self.assertEqual(result.source, "synthetic:a")

    async def test_refusal_and_invalid_input_do_not_generate(self):
        async def weak(query, top_k):
            return [(*EVIDENCE[:-1], 0.1)]

        calls = []

        async def unexpected(context):
            calls.append(context)
            return "{}"

        self.assertEqual((await run_chain("unknown", weak, unexpected)).status, "insufficient")
        self.assertEqual((await run_chain(" ", retrieve, unexpected)).status, "invalid")
        self.assertEqual(calls, [])

    async def test_bad_output_and_citations(self):
        proposals = [
            ("not JSON", "invalid_output"),
            ("x" * 2049, "invalid_output"),
            (json.dumps({"answer": EVIDENCE[3], "source": "synthetic:invented"}), "unsupported_evidence"),
            (json.dumps({"answer": "The ferry is powered by rockets.", "source": EVIDENCE[2]}), "unsupported_evidence"),
        ]
        for raw, reason in proposals:
            async def simulate(context):
                return raw

            with self.subTest(reason=reason):
                self.assertEqual((await run_chain("question", retrieve, simulate)).reason, reason)

    async def test_timeout_and_failure(self):
        async def slow(context):
            await asyncio.sleep(1)
            return "{}"

        async def broken(*args):
            raise RuntimeError("private diagnostic")

        self.assertEqual((await run_chain("question", retrieve, slow, timeout=0.05)).reason, "timeout")
        for retrieval, model in [(retrieve, broken), (broken, slow)]:
            result = await run_chain("question", retrieval, model)
            self.assertEqual((result.status, result.reason), ("fallback", "component_failure"))
            self.assertEqual(result.answer, "")
