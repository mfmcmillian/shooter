// Written by tools/make_ui_kit.py. Do not edit: change the tool and run it again.
// The proportions of the HUD art in images/ui-*.png, which the HUD needs to put the pieces together.
export const UI_KIT = {
  /** Width of a button cap (ui-plate-*, ui-frame-*), as a multiple of its height. */
  plateCap: 1.146,
  /** The bar housing (ui-tube-*): its cap, and how far in its open channel starts, all as multiples of its height. */
  tube: { cap: 1.149, left: 0.309, right: 0.306, top: 0.213, bottom: 0.202 },
  /** Width of a panel corner (ui-panel-*), as a multiple of its height, and the colour of the glass that fills a panel. */
  panelCorner: 1.36,
  glass: { r: 0.071, g: 0.106, b: 0.157 },
  /** Width over height of the wordmark (ui-logo) and of one energy cell (ui-cell). */
  logo: 3.051,
  cell: 0.446
}
