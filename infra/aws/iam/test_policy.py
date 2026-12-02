#!/usr/bin/env python3
"""Offline exact-action/exact-resource identity-policy subset; no AWS calls."""
import json
from pathlib import Path
import re
import unittest

ROOT = Path(__file__).resolve().parent
STREAM = "arn:aws:logs:us-east-1:111122223333:log-group:/ami108/synthetic-lab:log-stream:app"
POLICY = json.loads((ROOT / "log-reader.example.json").read_text())

def evaluate(policy, action, resource):
    if set(policy) != {"Version", "Statement"} or policy["Version"] != "2012-10-17":
        raise ValueError("Unsupported policy form")
    decisions = []
    for s in policy["Statement"]:
        if set(s) != {"Sid", "Effect", "Action", "Resource"}:
            raise ValueError("Unsupported policy fields")
        if s["Effect"] not in ("Allow", "Deny") or not isinstance(s["Action"], list) or not isinstance(s["Resource"], list):
            raise ValueError("Unsupported statement")
        if not s["Action"] or not s["Resource"]:
            raise ValueError("Empty statement")
        if any(not re.fullmatch(r"[a-zA-Z0-9]+:[a-zA-Z0-9]+", a) for a in s["Action"]):
            raise ValueError("Wildcard actions unsupported")
        for r in s["Resource"]:
            if r == "*" and s["Effect"] == "Deny":
                continue
            if not r.startswith("arn:aws:logs:") or "*" in r or "?" in r or "$" in r:
                raise ValueError("Only exact Logs ARNs or global deny supported")
        if action.lower() in [a.lower() for a in s["Action"]] and (
            resource in s["Resource"] or "*" in s["Resource"]
        ):
            decisions.append(s["Effect"])
    return "explicitDeny" if "Deny" in decisions else "allowed" if "Allow" in decisions else "implicitDeny"

class PolicyTests(unittest.TestCase):
    def test_matrix(self):
        rows = [
            ("logs:GetLogEvents", STREAM, "allowed"),
            ("logs:GetLogEvents", STREAM.replace("us-east-1", "us-west-2"), "implicitDeny"),
            ("logs:GetLogEvents", STREAM.replace("111122223333", "444455556666"), "implicitDeny"),
            ("logs:GetLogEvents", STREAM.replace(":app", ":other"), "implicitDeny"),
            ("logs:PutLogEvents", STREAM, "implicitDeny"),
            ("logs:DeleteLogStream", STREAM, "explicitDeny"),
            ("logs:DeleteLogGroup", STREAM, "explicitDeny"),
            ("logs:CreateLogGroup", STREAM, "implicitDeny"),
            ("iam:PassRole", STREAM, "implicitDeny"),
            ("ec2:RunInstances", STREAM, "implicitDeny"),
        ]
        for action, resource, expected in rows:
            with self.subTest(action=action, resource=resource):
                result = evaluate(POLICY, action, resource)
                self.assertEqual(result, expected)
                print(json.dumps({"action": action, "synthetic_resource": resource, "decision": result}))
    def test_deny_overrides_allow(self):
        combined = {"Version": POLICY["Version"], "Statement": POLICY["Statement"] + [
            {"Sid": "ConflictingGrant", "Effect": "Allow", "Action": ["logs:DeleteLogStream"], "Resource": [STREAM]}]}
        self.assertEqual(evaluate(combined, "logs:DeleteLogStream", STREAM), "explicitDeny")
    def test_unsupported_fails_closed(self):
        for patch in ({"Condition": {}}, {"Action": ["logs:*"]}, {"Resource": ["*"]}):
            with self.subTest(patch=patch):
                bad = {"Version": POLICY["Version"], "Statement": [{**POLICY["Statement"][0], **patch}]}
                with self.assertRaises(ValueError):
                    evaluate(bad, "logs:GetLogEvents", STREAM)

if __name__ == "__main__":
    unittest.main(verbosity=2)
