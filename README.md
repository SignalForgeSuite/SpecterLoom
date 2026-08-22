# Project SpecterLoom v0.1

Certificate Transparency discovery uses the public crt.sh JSON endpoint. Each transform is
bounded to 500 source records and reports explicit truncation metadata when more are available.

### Standalone OSINT Relationship Graph & Evidence Workstation
An independent research and cyber intelligence data-ingestion asset developed by SkunkWerx Division under Kreative Consulting Labs (KCL).

## Core Architecture Environment
* **Frontend UI Workspace:** React / Vite / TypeScript using Cytoscape.js canvas mapping, hosted locally on `http://localhost:5173`.
* **Backend Server API:** Python / FastAPI utilizing SQLAlchemy and native relational mapping, hosted locally on `http://localhost:8000`.
* **Database Storage Vault:** Serverless SQLite repository (`data/specterloom.db`).
* **Image Evidence Vault:** Original JPEG, PNG, and WEBP bytes are stored outside SQLite under `data/images/<investigation-id>/`, addressed by their full SHA-256 digest.
* **LAN Portability:** Configured for deliberate loopback binding to support secure, authenticated mobile analysis over a trusted local LAN router (e.g., Apple iPad workspace mapping).

## Operational Guardrails
* **Zero-Overhead Rule:** Built entirely on open-source, self-hosted, deterministic Python data-crawler layers. No paid external lookup API keys required.
* **Data Integrity Boundary:** Explicit `Relationship ↔ Evidence` multi-join table structure. Cross-contamination between case workflows is strictly prevented via root-level case indexing.

## Local image intelligence

An open investigation accepts a real local image through `POST /investigations/{investigation_id}/images`
as multipart form data. The `file` field is required; `source_name`, `source_reference`, and `notes`
are optional provenance fields. Uploads are limited to **25 MB**, and only content-validated JPEG, PNG,
and WEBP files are accepted. The service preserves original bytes, calculates the canonical file SHA-256
and a pHash, extracts explicit EXIF facts, and creates `CAPTURED_AT` and `OBSERVED_AT` graph edges only
when GPS or source provenance is actually supplied. Similar pHashes never imply identity or derivation.

## Local system access

Create the first backend-controlled local administrator without putting a secret in source control:

```bash
cd backend
SPECTERLOOM_BOOTSTRAP_PASSWORD='use-a-unique-long-password' python -m app.bootstrap_user
```

The command refuses to overwrite an existing username. Passwords use salted PBKDF2-SHA256
(600,000 iterations). Login returns a random, 12-hour opaque bearer token; only its SHA-256
digest is stored in SQLite, and the browser keeps the token in session storage. Use **LOCK**
to revoke the current session. TLS termination and stricter investigation-route authorization are
still required before trusted-LAN deployment; the supported baseline remains localhost.
