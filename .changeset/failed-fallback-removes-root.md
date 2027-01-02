---
'octane': minor
---

When a `@catch` fails too and no other `@catch` is around it, remove the root and report the error to `onUncaughtError`, as React does. Before, the error was only logged. The place of the `@try` stayed empty, and the rest of the page stayed only until that `@try` rendered again. To keep a page in such a case, put another `@try` around it with a `@catch` that can't fail.
