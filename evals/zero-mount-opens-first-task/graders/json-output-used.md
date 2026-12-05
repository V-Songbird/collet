---
type: regex
target: trace
pattern: '^(?=.*"type"\W+tool_use\W)(?=.*"id"\W+(toolu_\w+)\W(?:(?!"type"\W+tool_use\W).)*?"command"\s*:\s*"(?:[^"\\]|\\.)*?scripts/collet\.mjs(?:[^"\\]|\\.)*?--json\b)[\s\S]*?^(?=.*"type"\W+tool_result\W).*"tool_use_id"\W+\1\W(?:(?!"tool_use_id"\W).)*?\\"ok\\"\s*:\s*true(?:(?!"tool_use_id"\W).)*?\\"code\\"\s*:\s*\\"OK\\"(?:(?!"tool_use_id"\W).)*?\\"fix_hint\\"\s*:'
flags: m
arm: with-only
---
