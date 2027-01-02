---
'octane': patch
---

Fix a hot update that failed with "Failed to execute 'insertBefore' on 'Node'" and left one of two components on its old version. It happened with components of one file that stand side by side and have a single element each, if the one that stands later is defined first, or if one of them is on the page twice.
