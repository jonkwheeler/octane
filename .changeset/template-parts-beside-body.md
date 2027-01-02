---
'octane': patch
---

Keep the page when something around `<Body>` changes in a compiled `.tsrx` document, as in a `.tsx` one. In a TanStack Start app, `@if (user) { <Analytics /> }` next to `<Body>` emptied the whole page as it left, and so did `@switch`, `@for`, `@try` and components. Each of them could also show its content on the wrong side of the page. A document in the root route's `component` now keeps the server's page too, instead of building it again.
