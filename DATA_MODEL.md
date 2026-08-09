# SpecterLoom Core Data Schema Definitions

## 1. Primary Targeted Entity Classes
The local database engine handles 14 distinct core entity configurations natively:
`DOMAIN` | `IP` | `EMAIL` | `USERNAME` | `BUSINESS` | `PERSON` | `PHONE` | `WEBSITE` | `SOCIAL_PROFILE` | `ORGANIZATION` | `LOCATION` | `DOCUMENT` | `HOST` | `DNS_RECORD` | `CERTIFICATE`

## 2. Evidence & Provenance Join Matrix
* **The Integrity Rule:** A relationship connection line (Edge) on our Cytoscape canvas can never exist without empirical proof. 
* **The Structure:** A dedicated join layer maps one single connection edge to multiple independent verification tracking cards (`Relationship ↔ Evidence`). Connections get stronger as different background modules (DNS, SSL Certificates, Web Scraping) verify the same data block.
* **Verification State Classes:** `FACT` | `OBSERVATION` | `INFERENCE` | `ASSUMPTION` | `UNKNOWN`
