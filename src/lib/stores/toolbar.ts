import { writable } from "svelte/store";
import { TOOLBAR_HEIGHT } from "$lib/utils/layout";

/**
 * The toolbar's measured height.
 *
 * It is TOOLBAR_HEIGHT at normal widths, but on very narrow windows the
 * toolbar wraps to two rows instead of letting its controls collide. The tab
 * row, editor, ToC and reader panel position themselves from the chrome
 * height, so that height has to come from the toolbar rather than from a
 * constant.
 */
export const toolbarHeight = writable(TOOLBAR_HEIGHT);
