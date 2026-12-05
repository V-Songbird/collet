---
type: regex
target: { source: file, path: .collet/ledger.jsonl }
pattern: '^(?=.*"status":"in_progress")(?=.*"scope":\[[^\]]*"src/price\.js")(?=.*"scope":\[[^\]]*"src/cart\.js")(?=.*"accept":"npm test").*$'
flags: m
---
