---
'octane': patch
---

Keep a list of plain elements working when it gets rows that wait for data, and a transition that waits for something else changes it back before they are there. The list stayed without these rows or showed the new ones too early, and then it no longer changed. In 0.46.1 the page could also fail with "Cannot read properties of null (reading 'isConnected')". This was the case for a list in a variable, in the children of a component, or after `&&`.
