"""A bounded LangChain pipeline for synthetic, extractive model output."""
import asyncio
import json
from dataclasses import dataclass
from typing import Awaitable, Callable, Literal

from langchain_core.runnables import RunnableLambda
from langsmith import tracing_context

from retrieval import supported, validate_query

Row = tuple[str, str, str, str, float]
Retrieve = Callable[[str, int], Awaitable[list[Row]]]
Model = Callable[[tuple[Row, ...]], Awaitable[str]]
TOP_K = 3
DEADLINE_SECONDS = 2.0


@dataclass(frozen=True)
class Result:
    status: Literal["answered", "insufficient", "invalid", "fallback"]
    answer: str = ""
    source: str = ""
    reason: str = ""


def filter_context(rows: list[Row]) -> tuple[Row, ...]:
    return tuple(supported(rows[:TOP_K]))


async def simulated_model(context: tuple[Row, ...]) -> str:
    _, _, source, body, _ = context[0]
    return json.dumps({"answer": body.split(". ", 1)[0].removesuffix(".") + ".", "source": source})


def validate_response(raw: str, context: tuple[Row, ...]) -> Result:
    if not isinstance(raw, str) or len(raw) > 2048:
        return Result("fallback", reason="invalid_output")
    try:
        proposal = json.loads(raw)
    except (ValueError, RecursionError):
        return Result("fallback", reason="invalid_output")
    if type(proposal) is not dict or set(proposal) != {"answer", "source"}:
        return Result("fallback", reason="invalid_output")
    answer, source = proposal["answer"], proposal["source"]
    if not isinstance(answer, str) or not 16 <= len(answer) <= 400 or not isinstance(source, str):
        return Result("fallback", reason="invalid_output")
    if not any(source == row[2] and answer in row[3] for row in context):
        return Result("fallback", reason="unsupported_evidence")
    return Result("answered", answer=answer, source=source)


def build_chain(retrieve: Retrieve, model: Model = simulated_model):
    async def gather(query: str) -> tuple[Row, ...]:
        return filter_context(await retrieve(query.strip(), TOP_K))

    async def answer(context: tuple[Row, ...]) -> Result:
        if not context:
            return Result("insufficient", reason="no_supported_context")
        return validate_response(await model(context), context)

    return RunnableLambda(gather) | RunnableLambda(answer)


async def run_chain(query: str, retrieve: Retrieve, model: Model = simulated_model,
                    *, timeout: float = DEADLINE_SECONDS) -> Result:
    try:
        validate_query(query, TOP_K)
    except ValueError:
        return Result("invalid", reason="invalid_query")
    try:
        with tracing_context(enabled=False):
            async with asyncio.timeout(timeout):
                return await build_chain(retrieve, model).ainvoke(query)
    except TimeoutError:
        return Result("fallback", reason="timeout")
    except Exception:
        return Result("fallback", reason="component_failure")
