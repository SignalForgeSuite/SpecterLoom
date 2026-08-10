# SpecterLoom Morning Sprint - 5-Prompt Build Plan

**Kreative Consulting Labs**  
**Date:** Monday, August 10, 2026

## Sprint Objective
Use the available pre-work hour to harden the verified DNS investigation loop, prove persistence, introduce a controlled 3D graph proof-of-concept, and begin the first true node-to-node investigative pivot.

## Build Order

### 1. Node Inspector Readability
**What we are proving:** Preserve the already-working inspector while making Fact Ledger, relationships, and SHA-256 evidence readable at normal desktop zoom.

**Done when:** Right rail is comfortably readable; hashes are shortened for display only; graph stays dominant.

### 2. Investigation History / Reopen
**What we are proving:** Prove SQLite persistence end-to-end by reopening an existing case without rerunning DNS.

**Done when:** Saved case appears, graph restores from database, inspector still works, no new transform fires.

### 3. 3D Graph Proof of Concept
**What we are proving:** Add a 2D | 3D renderer choice using the same persisted entities and relationships. Backend remains untouched.

**Done when:** 3D graph rotates/orbits, zooms, supports movable nodes, and node click still drives the existing inspector.

### 4. RDAP Transform
**What we are proving:** Add the second real intelligence source so domains/IPs can return registration, network, ASN, and organization data when publicly available.

**Done when:** RDAP results persist as evidence-backed entities/relationships with no guessing or fake values.

### 5. Pivot From Selected Node
**What we are proving:** Move from one-shot domain lookup to the real SpecterLoom loop: select an entity, choose a valid transform, discover more intelligence, and append it to the current case.

**Done when:** Selected node exposes allowed transforms; running one expands the existing persisted graph instead of starting over.

## Locked Build Order
**READABILITY -> PERSISTENCE -> 3D VIEW -> RDAP -> NODE PIVOT**

## Guardrails
- No fake entities, relationships, investigations, progress, or intelligence.
- SQLite remains the source of truth. Renderers visualize persisted data; they do not become the database.
- Do not redesign the entire UI during this sprint.
- 3D is a parallel renderer, not a replacement for the working 2D Cytoscape view.
- Every new transform must preserve source/provenance and evidence hashing.
- Stop and repair immediately if an earlier acceptance test fails before advancing.

## Sprint Finish Line
SpecterLoom is readable, can reopen saved investigations, can display the same real case in interactive 3D, has DNS + RDAP intelligence sources, and can launch the next transform directly from a selected graph entity.

This document is the baseline reference for later SpecterLoom build documentation and operator training.
