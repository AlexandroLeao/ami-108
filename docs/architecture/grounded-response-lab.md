# AMI-13 LangChain evaluation laboratory

[Issue #133](https://github.com/AlexandroLeao/ami-108/issues/133) extends the
[AMI-12 laboratory](semantic-retrieval-lab.md). The standard retrieval
workflow executes both the standalone ranking and chain evaluations.

Run `uv sync --project labs/retrieval --locked` then
`bash labs/retrieval/run.sh`. The pinned LangChain Core dependency lives
exclusively in the laboratory. No external model service is configured.

A bounded Runnable sequence retrieves three candidates, filters by cosine
score, and calls an asynchronous simulated model only with the accepted
context. The response must be a JSON object with an exact quote and source
that occur together in an accepted chunk. Empty or weak context produces
a refusal. Invalid input stops before retrieval. Invalid outputs, component
errors, and the two-second async deadline return deterministic fallbacks.
The deadline bounds waiting for cooperative coroutines. The laboratory
adapter uses a bounded local query and cannot preempt synchronous CPU or
database work already dispatched to a thread.

The local CPU reference run passed seven unit tests and six end-to-end
fixtures. The four answerable fixtures returned their expected synthetic
sources. The remaining fixtures exercised refusal and input rejection.
Unit tests separately cover malformed JSON, nonexistent sources, unsupported
claims, component failures and timeout. This demonstrates deterministic
contract behavior with real reference embeddings and simulated extraction.
It does not measure an LLM's generative or semantic answer quality. A quote
can be faithfully cited and still be irrelevant to an unseen query.

The prior AMI-12 [pgvector run](https://github.com/AlexandroLeao/ami-108/actions/runs/46953706113)
measured Recall@3 1.00, Precision@3 0.40 and MRR 0.90. Median retrieval was
2.14 ms, maximum 2.98 ms, and process peak RSS was 138,332 KiB on the CI
runner. The one out-of-corpus question was correctly refused by the
similarity gate.

Revert the lab changes to restore the AMI-12-only evaluation. The game
runtime, hosted LLM and database require no rollback.
