# Project SpecterLoom v0.1

Certificate Transparency discovery uses the public crt.sh JSON endpoint. Each transform is
bounded to 500 source records and reports explicit truncation metadata when more are available.

### Standalone OSINT Relationship Graph & Evidence Workstation
An independent research and cyber intelligence data-ingestion asset developed by SkunkWerx Division under Kreative Consulting Labs (KCL).

## Core Architecture Environment
* **Frontend UI Workspace:** React / Vite / TypeScript using Cytoscape.js canvas mapping, hosted locally on `http://localhost:5173`.
* **Backend Server API:** Python / FastAPI utilizing SQLAlchemy and native relational mapping, hosted locally on `http://localhost:8000`.
* **Database Storage Vault:** Serverless SQLite repository (`data/specterloom.db`).
* **LAN Portability:** Configured for deliberate loopback binding to support secure, authenticated mobile analysis over a trusted local LAN router (e.g., Apple iPad workspace mapping).

## Operational Guardrails
* **Zero-Overhead Rule:** Built entirely on open-source, self-hosted, deterministic Python data-crawler layers. No paid external lookup API keys required.
* **Data Integrity Boundary:** Explicit `Relationship ↔ Evidence` multi-join table structure. Cross-contamination between case workflows is strictly prevented via root-level case indexing.
