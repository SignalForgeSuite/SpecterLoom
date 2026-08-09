# SpecterLoom Sandbox Defensive Specification

## 1. Input Sanitization & Remote Code Execution Guardrails
* **Subprocess Execution Lock:** The backend engine is strictly forbidden from executing raw, unvalidated command line strings directly from user terminal inputs (`shell=True` configurations are completely banned).
* **Adapter Registry Constraints:** All external network scans must route through hardcoded, pre-validated system adapter files.

## 2. Closed-Loop Network Posture
* **CORS Access Parameters:** Wildcard access maps (`CORS *`) are banned. The platform requires explicit loopback hostname strings to prevent unintended network leaks over public Wi-Fi connections.
* **AI Processing Fencing:** Any future localized LLM advisor layers (e.g., local Ollama nodes) must read fully normalized database rows. Raw unparsed web text can never be passed directly to the model context to eliminate prompt-injection attacks.
