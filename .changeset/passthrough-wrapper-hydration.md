---
'octane': patch
---

A page inside a component that only passes its children on, such as `<Providers>` with `return <>{children}</>` or `return <Theme value={theme}>{children}</Theme>`, now hydrates in place. With an `@if`, `@for`, `@switch` or `@try` anywhere inside, the browser built the whole page again, so typed text and focus were lost.
