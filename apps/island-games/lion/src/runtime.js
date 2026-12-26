/** Per-page runtime: each subsystem registers named functions before initialization.
 * No window globals; cycles communicate only through this explicit shared context.
 * Values initialized in main.js order; DOM and audio lifecycle are owned by their modules.
 */
export const runtime = Object.create(null);
