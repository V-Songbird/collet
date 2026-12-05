---
type: regex
target: files
pattern: '^\.collet/(?:(?:task|state|source)\.mjs|checks/(?:run|scope)\.mjs)$'
flags: m
match: not_contains
---
