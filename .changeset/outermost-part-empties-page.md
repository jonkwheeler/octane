---
'octane': patch
---

Keep the page when something around the `<Body>` of a server-rendered document changes. In a TanStack Start app, a component next to `<Body>` that renders nothing could empty the whole page as it left. A document that had been replaced by another one failed with "Cannot read properties of null" as soon as the `key` around it changed.
