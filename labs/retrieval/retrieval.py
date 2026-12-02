"""Offline embedding and exact vector search over the synthetic lab corpus."""
from dataclasses import dataclass
from hashlib import file_digest, sha256
from pathlib import Path

import numpy as np
import onnxruntime as ort
from tokenizers import Tokenizer

DIMENSION = 384
MAX_TOKENS = 128
MIN_SIMILARITY = 0.33
FILES = {
    "model.onnx": "afdb6f1a0e45b715d0bb9b11772f032c399babd23bfc31fed1c170afc848bdb1",
    "tokenizer.json": "da0e79933b9ed51798a3ae27893d3c5fa4a201126cef75586296df9b4d2c62a0",
}


@dataclass(frozen=True)
class Chunk:
    id: str
    document: str
    source: str
    text: str


def chunks(documents):
    seen = set()
    for document in sorted(documents, key=lambda doc: doc["id"]):
        for index, paragraph in enumerate(document["text"].split("\n\n"), 1):
            text = " ".join(paragraph.split())
            if not text:
                continue
            if len(text) > 400:
                raise ValueError("Corpus paragraphs must be at most 400 characters")
            digest = sha256(text.encode()).hexdigest()
            if digest in seen:
                continue
            seen.add(digest)
            identifier = document["id"]
            yield Chunk(f"{identifier}:{index}", identifier, f"synthetic:{identifier}", text)


def validate_query(query, top_k):
    if not isinstance(query, str) or not 1 <= len(query.strip()) <= 400:
        raise ValueError("Query must contain 1–400 characters")
    if type(top_k) is not int or not 1 <= top_k <= 10:
        raise ValueError("top_k must be an integer between 1 and 10")


def vector_literal(values):
    vector = np.asarray(values)
    if vector.shape != (DIMENSION,) or not np.isfinite(vector).all() or not np.any(vector):
        raise ValueError("Expected a finite, nonzero 384-dimensional vector")
    return "[" + ",".join(format(float(value), ".9g") for value in vector) + "]"


class Encoder:
    def __init__(self, directory: Path):
        for name, expected in FILES.items():
            with (directory / name).open("rb") as file:
                if file_digest(file, "sha256").hexdigest() != expected:
                    raise ValueError(f"Artifact checksum mismatch: {name}")
        self.tokenizer = Tokenizer.from_file(str(directory / "tokenizer.json"))
        self.tokenizer.enable_truncation(MAX_TOKENS)
        self.tokenizer.enable_padding()
        options = ort.SessionOptions()
        options.intra_op_num_threads = 2
        options.inter_op_num_threads = 1
        self.session = ort.InferenceSession(
            str(directory / "model.onnx"), options, providers=["CPUExecutionProvider"]
        )

    def embed(self, texts):
        encoded = self.tokenizer.encode_batch(texts)
        mask = np.asarray([item.attention_mask for item in encoded], dtype=np.int64)
        inputs = {
            "input_ids": np.asarray([item.ids for item in encoded], dtype=np.int64),
            "attention_mask": mask,
            "token_type_ids": np.asarray([item.type_ids for item in encoded], dtype=np.int64),
        }
        hidden = self.session.run(["last_hidden_state"], inputs)[0]
        pooled = (hidden * mask[:, :, None]).sum(axis=1) / mask.sum(axis=1)[:, None]
        return pooled / np.linalg.norm(pooled, axis=1, keepdims=True)


def ingest(conn, encoder, corpus):
    conn.execute("CREATE EXTENSION IF NOT EXISTS vector")
    conn.execute("CREATE SCHEMA IF NOT EXISTS ami_retrieval_lab")
    conn.execute("""
        CREATE TABLE IF NOT EXISTS ami_retrieval_lab.chunks (
          id text PRIMARY KEY, document text NOT NULL, source text NOT NULL,
          body text NOT NULL UNIQUE, embedding vector(384) NOT NULL
        )
        """)
    records = list(chunks(corpus))
    vectors = encoder.embed([chunk.text for chunk in records])
    conn.execute("DELETE FROM ami_retrieval_lab.chunks")
    with conn.cursor() as cursor:
        cursor.executemany(
            "INSERT INTO ami_retrieval_lab.chunks VALUES (%s, %s, %s, %s, %s::vector)",
            [(c.id, c.document, c.source, c.text, vector_literal(v)) for c, v in zip(records, vectors, strict=True)],
        )
    return len(records)


def search(conn, encoder, query, top_k=3):
    validate_query(query, top_k)
    vector = vector_literal(encoder.embed([query.strip()])[0])
    return conn.execute("""
        SELECT id, document, source, body, 1 - (embedding <=> %s::vector) AS similarity
        FROM ami_retrieval_lab.chunks ORDER BY similarity DESC, id LIMIT %s
        """, (vector, top_k)).fetchall()


def supported(rows):
    return [row for row in rows if row[-1] >= MIN_SIMILARITY]
