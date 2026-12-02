"""Explicit, bounded LangGraph workflow with no tools or persistence."""
import asyncio
from dataclasses import dataclass
from typing import TypedDict

from langgraph.errors import GraphRecursionError
from langgraph.graph import END, START, StateGraph
from langsmith import tracing_context

from grounded import (
    DEADLINE_SECONDS, TOP_K, Model, Result, Retrieve, Row,
    filter_context, simulated_model, validate_response,
)
from retrieval import validate_query

MAX_STEPS = 6


class State(TypedDict, total=False):
    query: str
    rows: list[Row]
    context: tuple[Row, ...]
    raw: str
    result: Result
    path: tuple[str, ...]


@dataclass(frozen=True)
class WorkflowResult:
    result: Result
    path: tuple[str, ...]


def build_workflow(retrieve: Retrieve, model: Model):
    def mark(state: State, node: str, **updates) -> State:
        return {"path": (*state.get("path", ()), node), **updates}

    def check_input(state: State) -> State:
        try:
            validate_query(state["query"], TOP_K)
        except ValueError:
            return mark(state, "validate", result=Result("invalid", reason="invalid_query"))
        return mark(state, "validate")

    async def fetch(state: State) -> State:
        try:
            return mark(state, "retrieve", rows=await retrieve(state["query"].strip(), TOP_K))
        except Exception:
            return mark(state, "retrieve", result=Result("fallback", reason="component_failure"))

    def check_context(state: State) -> State:
        context = filter_context(state["rows"])
        if not context:
            return mark(state, "context", result=Result("insufficient", reason="no_supported_context"))
        return mark(state, "context", context=context)

    async def generate(state: State) -> State:
        try:
            return mark(state, "generate", raw=await model(state["context"]))
        except Exception:
            return mark(state, "generate", result=Result("fallback", reason="component_failure"))

    def check_output(state: State) -> State:
        return mark(state, "verify", result=validate_response(state["raw"], state["context"]))

    def finalize(state: State) -> State:
        return mark(state, "finish")

    def fallback(state: State) -> State:
        return mark(state, "fallback")

    graph = StateGraph(State)
    for name, node in [
        ("validate", check_input), ("retrieve", fetch), ("context", check_context),
        ("generate", generate), ("verify", check_output), ("finish", finalize), ("fallback", fallback),
    ]:
        graph.add_node(name, node)
    graph.add_edge(START, "validate")
    for node, following in [
        ("validate", "retrieve"), ("retrieve", "context"),
        ("context", "generate"), ("generate", "verify"),
    ]:
        graph.add_conditional_edges(node, lambda state: "result" in state, {True: "fallback", False: following})
    graph.add_conditional_edges("verify", lambda state: state["result"].status == "answered",
                                {True: "finish", False: "fallback"})
    graph.add_edge("finish", END)
    graph.add_edge("fallback", END)
    return graph.compile()


async def run_workflow(query: str, retrieve: Retrieve, model: Model = simulated_model,
                       *, timeout: float = DEADLINE_SECONDS, step_limit: int = MAX_STEPS) -> WorkflowResult:
    if step_limit < 1:
        return WorkflowResult(Result("fallback", reason="step_limit"), ())
    try:
        with tracing_context(enabled=False):
            async with asyncio.timeout(timeout):
                final = await build_workflow(retrieve, model).ainvoke(
                    {"query": query},
                    # LangGraph needs one additional superstep to observe termination.
                    config={"recursion_limit": min(step_limit, MAX_STEPS) + 1},
                )
        if len(final["path"]) > min(step_limit, MAX_STEPS):
            return WorkflowResult(Result("fallback", reason="step_limit"), ())
        return WorkflowResult(final["result"], final["path"])
    except GraphRecursionError:
        reason = "step_limit"
    except TimeoutError:
        reason = "timeout"
    except Exception:
        reason = "component_failure"
    return WorkflowResult(Result("fallback", reason=reason), ())
