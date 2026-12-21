# Engineering decisions

Reuse the typed academic model, existing PDF.js and CSV state machine. Keep parsing and edited previews ephemeral. Do not upload source documents or call paid providers. Test against a separate local QA stack and synthetic identities. Use Node 24 throughout to match CI and hosting.

Use the existing typed tables and no schema change. Keep a single target per review. Choose it before selecting a file. Preserve partial source weights and show conflicts instead of replacing prior records. Keep worker updates opt-in per tab with a confirmation, retry check on foreground/online and a periodic check. Keep synthetic QA logs and supplied files outside Git.
