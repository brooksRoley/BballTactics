// The rules version this build was made with (scripts/rulesVersion.mjs, baked
// in by vite.config.js). Sent with every round result: the server re-runs the
// fight only when its own copy of the rules has the same version.
/* global __RULES_VERSION__ */
export const RULES_VERSION = typeof __RULES_VERSION__ !== 'undefined' ? __RULES_VERSION__ : 'unbuilt';
