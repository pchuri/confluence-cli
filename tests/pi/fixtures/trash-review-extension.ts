import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';
import { showTrashReview } from '../../../pi/ui/page-review.js';

// Run with Pi's offline mode, -e tests/pi/fixtures/trash-review-extension.ts, then /fixture-trash-review.
export default function (pi: ExtensionAPI) {
  pi.registerCommand('fixture-trash-review', {
    description: 'Open the trash review with fictional pages; never dispatch writes',
    handler: async (_args, ctx) => {
      const ids = await showTrashReview(ctx, [
        { id: '210', title: 'Old Launch Docs', spaceKey: 'DEMO', parentId: null, requested: true },
        { id: '211', title: 'Rollout Notes', spaceKey: 'DEMO', parentId: '210', requested: true },
        { id: '230', title: 'Draft Checklist', spaceKey: 'DEMO', parentId: null, requested: true },
      ]);
      ctx.ui.notify(ids ? `Fixture approved: ${ids.join(', ')}. Nothing sent.` : 'Fixture cancelled. Nothing sent.', 'info');
    },
  });
}
