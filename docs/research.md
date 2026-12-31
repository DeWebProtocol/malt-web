---
layout: topic
title: Research
headline: What changes when you move a file?
intro: Moving a photo to another folder changes its location while the image stays the same. MALT lets a client verify the relationships between objects separately from the bytes they contain.
action: Read the research overview
link: /narrative/problem
---
## The data model

How can a name point to a different object while the original object
keeps its identity? MALT represents relationships as edges in a graph.

[Explore the abstraction](/narrative/abstraction)

## System design

A storage provider can answer a query and return evidence. The client
checks that evidence against the exact query and a snapshot it trusts.

[Study the system design](/narrative/system-design)

## Evaluation

Compare read latency, the work needed to update a structure and the
cost of storing its metadata. The evaluation guide explains what each
measurement counts.

[Read the evaluation guide](/narrative/evaluation-story)
