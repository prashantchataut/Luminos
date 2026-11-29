package dev.luminos.client;

/**
 * The single drawing surface every Luminos screen paints through. {@code LuminosMainMenuScreen}, {@code LuminosQuickPanelScreen},
 * {@code HudEditorScreen} and the in-game HUD hand one of these to the shared views ({@code StartupMenu}, {@code OneConfigPanel},
 * {@code HudStudio}, {@code Hud}); the views contain ALL layout, colour and hit-testing, and never touch Minecraft's renderer directly.
 *
 * <ul>
 *   <li>{@code DrawContextBackend}: in game, over Minecraft's {@code GuiGraphics} (OpenGL).</li>
 *   <li>{@code BufferedImageBackend}: in tests, over a Java2D {@code BufferedImage}, at the same virtual 1920x1080 canvas.</li>
 * </ul>
 * Because both run the same view code, a PNG from the test backend and the in-game screen differ only in how a rectangle or a glyph
 * is rasterised, never in where or what it is.
 */
public interface LuminosRenderBackend extends Gfx {
	/** The virtual canvas the v5 screens are laid out on (see {@code LuminosUiScaler}). */
	int VIRTUAL_WIDTH = 1920;
	int VIRTUAL_HEIGHT = 1080;

	/** {@code "DrawContext"} in game, {@code "BufferedImage"} in tests. */
	String kind();
}
