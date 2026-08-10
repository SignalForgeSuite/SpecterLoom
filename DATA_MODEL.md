# SpecterLoom Core Data Schema Definitions

## 1. Primary Targeted Entity Classes
The local database engine handles these core entity configurations natively:
`PERSON` | `EMAIL` | `PHONE` | `USERNAME` | `DOMAIN` | `IP` | `DNS_RECORD` | `HOST` | `SOURCE` | `NETWORK` | `ASN` | `ORGANIZATION` | `REGISTRAR` | `CERTIFICATE` | `BUSINESS` | `ADDRESS` | `LOCATION` | `PLACE`

## 2. Evidence & Provenance Join Matrix
* **The Integrity Rule:** A relationship connection line (Edge) on our Cytoscape canvas can never exist without empirical proof. 
* **The Structure:** A dedicated join layer maps one single connection edge to multiple independent verification tracking cards (`Relationship ↔ Evidence`). Connections get stronger as different background modules (DNS, SSL Certificates, Web Scraping) verify the same data block.
* **Observed Entity Provenance:** Public contact observations are directly linked through `Entity ↔ Evidence`; a contact cannot enter through the controlled ingestion endpoint without a source name and reference.
* **Verification State Classes:** `FACT` | `OBSERVATION` | `INFERENCE` | `ASSUMPTION` | `UNKNOWN`

## 3. Public Contact Safety Boundary
`POST /investigations/{id}/entities/contact` accepts one evidence-backed `PERSON`, `EMAIL`, `PHONE`, or `USERNAME` observation. Email domains are normalized without changing local-part case, international phones are validated and stored as E.164, and national-format phones remain explicitly region-ambiguous. Equal person names are not identity proof and are not merged.

The only initial contact transform is deterministic `EMAIL → USES_DOMAIN → DOMAIN` extraction through `POST /investigations/{id}/transforms/email-domain`. No person inference, reverse-phone search, credential source, or username identity matching is performed.
