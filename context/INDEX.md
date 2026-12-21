# Moved: the context index

The Creatio app workflow moved into the `creatio-app-orchestrator` skill. This file stays so that the Cursor rule an
older `clio install-toolkit` wrote still leads to it. Resolve the paths below from the folder that holds this file.

1. Read `../skills/creatio-app-orchestrator/SKILL.md`: its Load Order names what to read for each stage.
2. The orchestration contract and the Business Plan format are in
   `../skills/creatio-app-orchestrator/references/orchestration-contract.md`.
