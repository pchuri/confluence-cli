# Confluence in Pi

The agent proposes page changes. The operator reviews what will change before Pi sends anything to Confluence.

## Language

**Bulk preview**:
The read-only proposal for a batch of page changes, including the exact pages and their proposed effects. It is not approval to send changes.

**Bulk review**:
The operator’s chance to inspect a **Bulk preview** and remove pages. Approval applies only to the checked pages and the effects shown in that review.

**Bulk receipt**:
The record of what actually happened to each approved page, including pages Pi never attempted.

**Conflict**:
An update Confluence refused because the page version no longer matched the reviewed version.

**Unknown outcome**:
A change Pi sent but cannot confirm succeeded or failed. It is not the same as a page Pi never attempted.

**Not attempted**:
An approved page for which Pi did not send a change.
