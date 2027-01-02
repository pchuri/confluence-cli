const { createTrashReview } = require('../../pi/ui/review-state.js');

const page = (id, title, parentId = null, requested = true) => ({ id, title, spaceKey: 'DEMO', parentId, requested });
const pages = [
  page('210', 'Old Launch Docs'),
  page('211', 'Rollout Notes', '210'),
  page('212', 'FAQ Draft', '210'),
  page('230', 'Draft Checklist'),
];

test('blocking a missing child keeps the parent checked and does not approve', () => {
  const review = createTrashReview(pages);
  review.toggle('211');
  expect(review.view()).toMatchObject({ selectedCount: 3, phrase: 'TRASH 3', blocked: { parentId: '210', childId: '211' } });
  review.setConfirmation('TRASH 3');
  expect(review.approve()).toBeUndefined();
  review.toggle('210');
  review.setConfirmation('TRASH 2');
  expect(review.approve()).toEqual(['212', '230']);
});

test('changing the selected pages clears confirmation even at the same count', () => {
  const review = createTrashReview(pages);
  review.toggle('210');
  review.toggle('211');
  review.setConfirmation('TRASH 2');
  expect(review.approve()).toEqual(['212', '230']);
  review.toggle('212');
  review.toggle('211');
  expect(review.view().phrase).toBe('TRASH 2');
  expect(review.approve()).toBeUndefined();
});

test('an unrequested child is visible but cannot be added from the review', () => {
  const review = createTrashReview([pages[0], page('211', 'Rollout Notes', '210', false)]);
  expect(review.view().rows).toContainEqual(expect.objectContaining({ id: '211', checked: false }));
  expect(review.toggle('211')).toBe(false);
  review.setConfirmation('TRASH 1');
  expect(review.approve()).toBeUndefined();
  review.toggle('210');
  review.setConfirmation('TRASH 0');
  expect(review.approve()).toBeUndefined();
});
