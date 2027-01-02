# Separate Pi opt-ins for bulk update and bulk trash

Enabling bulk update must not make bulk trash available. Deleting a batch has different consequences from editing it, so each operation needs its own Pi opt-in in addition to human review and Confluence permissions. This decision does not change the existing tree-copy or version-purge tools.
