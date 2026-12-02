import unittest

from evaluate import ranking_metrics
from retrieval import chunks, supported, validate_query, vector_literal


class RetrievalTests(unittest.TestCase):
    def test_stable_chunks_and_duplicate_text(self):
        documents = [{"id": "b", "text": "Same   text"},
                     {"id": "a", "text": "Same text\n\nSecond paragraph"}]
        actual = list(chunks(documents))
        self.assertEqual([chunk.id for chunk in actual], ["a:1", "a:2"])
        self.assertEqual(actual[1].source, "synthetic:a")

    def test_invalid_inputs(self):
        for query, k in [(" ", 1), ("x" * 401, 1), ("valid", True), ("valid", 0), ("valid", 11)]:
            with self.subTest(k=k), self.assertRaises(ValueError):
                validate_query(query, k)
        for vector in ([1], [0] * 384, [float("nan")] * 384):
            with self.subTest(), self.assertRaises(ValueError):
                vector_literal(vector)

    def test_metrics_and_abstention(self):
        self.assertEqual(ranking_metrics(["wrong", "one", "two"], ["one", "two"], 3), (1, 2 / 3, 0.5))
        self.assertEqual(ranking_metrics(["one", "one", "wrong"], ["one", "two"], 3), (0.5, 1 / 3, 1))
        self.assertEqual(supported([("id", "doc", "source", "body", 0.1)]), [])
