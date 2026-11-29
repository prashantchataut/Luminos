package dev.luminos.client.ui;

import dev.luminos.client.Gfx;

/**
 * Virtual 1920x1080 canvas. Every v5 menu and HUD is laid out in this one coordinate space, so a card is the same size relative to the
 * window whether the player runs GUI scale 1, 2, 3 or 4. The canvas is scaled uniformly (min of the two axis ratios) and centred, so a
 * window that is not 16:9 gets letterboxing instead of stretched UI.
 *
 * <p>Rendering and hit-testing share {@link #compute}: what {@link #beginVirtualSpace} draws at virtual (x, y) is exactly where
 * {@link #toVirtualX} / {@link #toVirtualY} map a mouse click back to (x, y).
 */
public final class LuminosUiScaler {
	private LuminosUiScaler() {}

	public static final int VW = 1920, VH = 1080;

	/** scale = gui pixels per virtual pixel; offX/offY = letterbox offset in gui pixels. */
	public record Space(float scale, float offX, float offY, int screenW, int screenH) {
		public float toVirtualX(double mouseX) { return (float) ((mouseX - offX) / scale); }
		public float toVirtualY(double mouseY) { return (float) ((mouseY - offY) / scale); }
		public float toGuiX(double vx) { return (float) (vx * scale + offX); }
		public float toGuiY(double vy) { return (float) (vy * scale + offY); }
	}

	public static Space compute(int screenWidth, int screenHeight) {
		float sx = screenWidth / (float) VW, sy = screenHeight / (float) VH;
		float scale = Math.min(sx, sy);
		return new Space(scale, (screenWidth - VW * scale) / 2f, (screenHeight - VH * scale) / 2f, screenWidth, screenHeight);
	}

	/** Pushes the transform that maps virtual 1920x1080 onto the current screen. Pair with {@link #endVirtualSpace}. */
	public static Space beginVirtualSpace(Gfx g, int screenWidth, int screenHeight) {
		Space s = compute(screenWidth, screenHeight);
		g.push(s.offX(), s.offY(), s.scale());
		return s;
	}

	public static Space beginVirtualSpace(Gfx g) { return beginVirtualSpace(g, g.width(), g.height()); }

	public static void endVirtualSpace(Gfx g) { g.pop(); }

	public static float toVirtualX(double mouseX, int screenWidth, int screenHeight) { return compute(screenWidth, screenHeight).toVirtualX(mouseX); }

	public static float toVirtualY(double mouseY, int screenWidth, int screenHeight) { return compute(screenWidth, screenHeight).toVirtualY(mouseY); }

	/**
	 * Framebuffer pixels that one virtual pixel covers. With a 3840x2160 framebuffer and a 1280x720 GUI (scale 3) the 1920x1080 canvas
	 * is drawn at 1280x720 GUI pixels = 3840x2160 framebuffer pixels, i.e. 2.0 physical pixels per virtual pixel, whatever the GUI scale.
	 */
	public static float physicalPixelsPerVirtual(int framebufferW, int guiW, int guiH) {
		Space s = compute(guiW, guiH);
		float guiToFb = guiW <= 0 ? 1f : framebufferW / (float) guiW;
		return s.scale() * guiToFb;
	}
}
