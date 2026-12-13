// Identifiers for the interactive props in and around the cabin (and out on the
// grounds). Pure data shared by the ECS, the views and the UI.

export const PROP_IDS = [
  'woodpile',
  'stove',
  'coffee',
  'broom',
  'calendar',
  'bed',
  'binder',
  'skillet',
  'rocker',
  'lamp',
  'lantern',
  'radio',
  'firepit',
  'dock',
  'shed',
  'stones',
  'canoe',
  'rod',
  // Milestone 10: the paper guestbook (always there) and the upgrade props,
  // which only exist in the world once owned.
  'guestbook',
  'garden',
  'sauna',
  'string-lights',
  'espresso',
  'hot-tub',
] as const;
export type PropId = (typeof PROP_IDS)[number];
