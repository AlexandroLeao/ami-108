"""Deterministic evaluation using the real AMI-12 retriever."""
import asyncio
import json
from pathlib import Path

from grounded import run_chain
from workflow import run_workflow


def evaluate_chain(retrieve):
    cases = json.loads(Path(__file__).with_name("chain_cases.json").read_text())

    async def evaluate():
        outcomes = []

        async def fetch(query, k):
            return await asyncio.to_thread(retrieve, query, k)

        for case in cases:
            result = await run_chain(case["query"], fetch)
            workflow = await run_workflow(case["query"], fetch)
            assert workflow.result == result
            outcomes.append({"status": result.status, "source": result.source, "path": workflow.path})
            assert result.status == case["status"] and result.source == case.get("source", "")
        return {"model": "deterministic_extract", "cases_passed": len(outcomes), "outcomes": outcomes}

    return asyncio.run(evaluate())
