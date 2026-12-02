"""Evaluation of ranked retrieval, with abstention measured separately."""
import argparse
import json
import os
import resource
from pathlib import Path
from statistics import mean, median
from time import perf_counter

import psycopg

from chain_evaluation import evaluate_chain

from retrieval import Encoder, ingest, search, supported

FIXTURES = json.loads(Path(__file__).with_name("fixtures.json").read_text())


def ranking_metrics(ranked, relevant, top_k):
    relevant = set(relevant)
    hits = [(rank, doc) for rank, doc in enumerate(ranked[:top_k], 1) if doc in relevant]
    if not relevant:
        raise ValueError("Ranking metrics require relevance labels")
    unique_hits = {doc for _, doc in hits}
    return len(unique_hits) / len(relevant), len(unique_hits) / top_k, 1 / hits[0][0] if hits else 0


def evaluate(retrieve, top_k=3):
    scores, latency, results = [], [], []
    for query in FIXTURES["queries"]:
        start = perf_counter()
        rows = retrieve(query["text"], top_k)
        latency.append((perf_counter() - start) * 1000)
        ranked = [row[1] for row in rows]
        references = [row[2] for row in supported(rows)]
        if query["relevant"]:
            scores.append(ranking_metrics(ranked, query["relevant"], top_k))
        results.append({"query": query["id"], "ranked": ranked, "references": references})
    recall, precision, mrr = map(mean, zip(*scores, strict=True))
    return {"k": top_k, "recall": recall, "precision": precision, "mrr": mrr,
            "median_ms": median(latency), "max_ms": max(latency), "queries": results}


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("model", type=Path)
    parser.add_argument("--reference-only", action="store_true")
    args = parser.parse_args()
    start = perf_counter()
    model = Encoder(args.model)
    if args.reference_only:
        from retrieval import chunks

        corpus = list(chunks(FIXTURES["documents"]))
        embeddings = model.embed([chunk.text for chunk in corpus])

        def reference(query, top_k):
            scores = embeddings @ model.embed([query])[0]
            order = sorted(range(len(corpus)), key=lambda i: (-scores[i], corpus[i].id))
            return [(c.id, c.document, c.source, c.text, float(scores[i]))
                    for i in order[:top_k] if (c := corpus[i])]

        report = evaluate(reference)
        report["engine"] = "numpy-exact-reference"
        report["chain"] = evaluate_chain(reference)
    else:
        if os.environ.get("AMI_RETRIEVAL_OWNED_DB") != "1":
            raise SystemExit("Use the disposable database launcher")
        with psycopg.connect(
            host="127.0.0.1", port=int(os.environ["AMI_RETRIEVAL_PORT"]),
            dbname="ami_retrieval", user="ami_retrieval",
            password=os.environ["AMI_RETRIEVAL_PASSWORD"], connect_timeout=5,
            options="-c statement_timeout=5000",
        ) as conn:
            count = ingest(conn, model, FIXTURES["documents"])
            assert ingest(conn, model, FIXTURES["documents"]) == count
            assert conn.execute("SELECT count(*) FROM ami_retrieval_lab.chunks").fetchone()[0] == count
            def retrieve(query, k):
                return search(conn, model, query, k)

            report = evaluate(retrieve)
            report["chain"] = evaluate_chain(retrieve)
            report.update(engine="pgvector", chunks=count)
    report.update(elapsed_s=perf_counter() - start, peak_rss_kib=resource.getrusage(resource.RUSAGE_SELF).ru_maxrss)
    print(json.dumps(report, indent=2))
    assert report["recall"] >= 0.8 and report["mrr"] >= 0.7
    assert not report["queries"][-1]["references"], "Unanswerable fixture must abstain"


if __name__ == "__main__":
    main()
