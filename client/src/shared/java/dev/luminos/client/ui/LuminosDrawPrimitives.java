package dev.luminos.client.ui;

import dev.luminos.client.Gfx;

import java.util.Arrays;

/**
 * Crisp UI drawing on top of {@link Gfx}: anti-aliased rounded rectangles, 1px borders, glow rings, soft shadows, pill switches,
 * polygons, rings and a small set of vector icons, plus a typographic scale. Everything is built from {@code fill} rectangles, so the
 * same code paints identically in the game ({@code GuiGraphics}) and in the offscreen Java2D renderer used by the tests.
 *
 * <p>All coordinates are virtual (1920x1080) pixels; see {@link LuminosUiScaler}.
 */
public final class LuminosDrawPrimitives {
	private LuminosDrawPrimitives() {}

	// ------------------------------------------------------------------ rounded shapes
	/** Horizontal inset (in px, fractional) of a rounded rect's edge on row {@code i} of {@code h}. */
	private static float inset(float r, int i, int h) {
		int d = Math.min(i, h - 1 - i);
		if (d >= r) return 0f;
		float dy = r - d - 0.5f;
		return r - (float) Math.sqrt(Math.max(0, r * r - dy * dy));
	}

	public static void drawRoundedRect(Gfx g, int x, int y, int w, int h, int radius, int argb) {
		if (w <= 0 || h <= 0 || (argb >>> 24) == 0) return;
		int r = Math.min(radius, Math.min(w, h) / 2);
		if (r <= 0) { g.fill(x, y, x + w, y + h, argb); return; }
		for (int i = 0; i < r; i++) rowSpan(g, x, y + i, w, inset(r, i, h), argb);
		g.fill(x, y + r, x + w, y + h - r, argb);
		for (int i = h - r; i < h; i++) rowSpan(g, x, y + i, w, inset(r, i, h), argb);
	}

	private static void rowSpan(Gfx g, int x, int y, int w, float in, int argb) {
		int ix = (int) Math.floor(in);
		float cover = ix + 1 - in;   // coverage of the partially filled edge pixel
		if (cover < 0.999f && ix + 1 < w / 2) {
			int a = UiTheme.mulAlpha(argb, cover);
			g.fill(x + ix, y, x + ix + 1, y + 1, a);
			g.fill(x + w - ix - 1, y, x + w - ix, y + 1, a);
			ix++;
		}
		g.fill(x + ix, y, x + w - ix, y + 1, argb);
	}

	/** 1px (or {@code t}px) ring following the rounded outline: outer shape minus an inner shape inset by t. */
	public static void drawRoundedBorder(Gfx g, int x, int y, int w, int h, int radius, int argb) { drawRoundedBorder(g, x, y, w, h, radius, argb, 1); }

	public static void drawRoundedBorder(Gfx g, int x, int y, int w, int h, int radius, int argb, int t) {
		if (w <= 2 * t || h <= 2 * t || (argb >>> 24) == 0) return;
		int r = Math.min(radius, Math.min(w, h) / 2);
		if (r <= 0) { g.outline(x, y, w, h, argb); return; }
		int ri = Math.max(0, r - t), iw = w - 2 * t, ih = h - 2 * t;
		for (int i = 0; i < r; i++) ringRow(g, x, y, w, h, r, ri, t, iw, ih, i, argb);
		g.fill(x, y + r, x + t, y + h - r, argb);
		g.fill(x + w - t, y + r, x + w, y + h - r, argb);
		for (int i = h - r; i < h; i++) ringRow(g, x, y, w, h, r, ri, t, iw, ih, i, argb);
	}

	private static void ringRow(Gfx g, int x, int y, int w, int h, int r, int ri, int t, int iw, int ih, int i, int argb) {
		int o = Math.round(inset(r, i, h));
		int ii = i - t;
		if (ii < 0 || ii >= ih) { g.fill(x + o, y + i, x + w - o, y + i + 1, argb); return; }
		int in = t + Math.round(inset(ri, ii, ih));
		int segL = Math.max(o + 1, in);   // always at least one pixel of ring
		g.fill(x + o, y + i, x + segL, y + i + 1, argb);
		g.fill(x + w - segL, y + i, x + w - o, y + i + 1, argb);
	}

	/** Active glow: concentric faint rings hugging the shape. {@code strength} 1..8 controls spread. */
	public static void drawGlowRect(Gfx g, int x, int y, int w, int h, int radius, int rgb, int strength) {
		for (int k = strength; k >= 1; k--) {
			float a = 0.30f * (float) Math.pow(1f - (k - 1) / (float) strength, 2);
			drawRoundedBorder(g, x - k, y - k, w + 2 * k, h + 2 * k, radius + k, UiTheme.withAlpha(rgb, Math.round(a * 255)));
		}
	}

	/** Soft drop shadow: stacked translucent rounded rects growing outward. */
	public static void drawShadow(Gfx g, int x, int y, int w, int h, int radius, int spread, int dy, int maxAlpha) {
		for (int k = spread; k >= 1; k--) {
			int a = Math.max(1, Math.round(maxAlpha * (1f - k / (float) (spread + 1)) / 3.2f));
			drawRoundedRect(g, x - k, y - k + dy, w + 2 * k, h + 2 * k, radius + k, a << 24);
		}
	}

	public static void drawCircle(Gfx g, float cx, float cy, float r, int argb) {
		int d = Math.round(r * 2);
		drawRoundedRect(g, Math.round(cx - r), Math.round(cy - r), d, d, d / 2, argb);
	}

	public static void drawRing(Gfx g, float cx, float cy, float r, float thick, int argb) {
		int d = Math.round(r * 2);
		drawRoundedBorder(g, Math.round(cx - r), Math.round(cy - r), d, d, d / 2, argb, Math.max(1, Math.round(thick)));
	}

	// ------------------------------------------------------------------ gradients and polygons
	public static void vGradient(Gfx g, int x, int y, int w, int h, int top, int bottom, int step) {
		for (int i = 0; i < h; i += step) g.fill(x, y + i, x + w, Math.min(y + h, y + i + step), UiTheme.lerp(top, bottom, (i + step / 2f) / h));
	}

	public static void hGradient(Gfx g, int x, int y, int w, int h, int left, int right, int step) {
		for (int i = 0; i < w; i += step) g.fill(x + i, y, Math.min(x + w, x + i + step), y + h, UiTheme.lerp(left, right, (i + step / 2f) / w));
	}

	/** Scanline polygon fill (even-odd). {@code pts} = x0,y0,x1,y1,... */
	public static void fillPolygon(Gfx g, float[] pts, int argb) {
		int n = pts.length / 2;
		float minY = Float.MAX_VALUE, maxY = -Float.MAX_VALUE;
		for (int i = 0; i < n; i++) { minY = Math.min(minY, pts[i * 2 + 1]); maxY = Math.max(maxY, pts[i * 2 + 1]); }
		float[] xs = new float[n];
		for (int y = (int) Math.floor(minY); y <= (int) Math.ceil(maxY); y++) {
			float yc = y + 0.5f;
			int c = 0;
			for (int i = 0; i < n; i++) {
				float x0 = pts[i * 2], y0 = pts[i * 2 + 1], x1 = pts[((i + 1) % n) * 2], y1 = pts[((i + 1) % n) * 2 + 1];
				if ((y0 <= yc && y1 > yc) || (y1 <= yc && y0 > yc)) xs[c++] = x0 + (yc - y0) / (y1 - y0) * (x1 - x0);
			}
			Arrays.sort(xs, 0, c);
			for (int k = 0; k + 1 < c; k += 2) g.fill(Math.round(xs[k]), y, Math.round(xs[k + 1]), y + 1, argb);
		}
	}

	public static void drawLine(Gfx g, float x0, float y0, float x1, float y1, float thick, int argb) {
		float dx = x1 - x0, dy = y1 - y0, len = (float) Math.sqrt(dx * dx + dy * dy);
		if (len < 0.01f) return;
		float nx = -dy / len * thick / 2, ny = dx / len * thick / 2;
		fillPolygon(g, new float[] { x0 + nx, y0 + ny, x1 + nx, y1 + ny, x1 - nx, y1 - ny, x0 - nx, y0 - ny }, argb);
	}

	// ------------------------------------------------------------------ switches
	/** Pill switch. {@code anim} 0 = off position, 1 = on position (eased by the caller). */
	public static void drawToggleSwitch(Gfx g, int x, int y, int w, int h, boolean enabled, float anim) {
		int accent = UiTheme.accent();
		float a = Math.max(0, Math.min(1, anim));
		drawRoundedRect(g, x, y, w, h, h / 2, UiTheme.lerp(UiTheme.SW_OFF, accent, a));
		int d = h - 6;
		int kx = Math.round(x + 3 + a * (w - h));
		drawRoundedRect(g, kx, y + 3, d, d, d / 2, 0xFFFFFFFF);
	}

	/** Small square check box used for boolean sub-settings. */
	public static void drawCheckbox(Gfx g, int x, int y, int size, boolean on) {
		if (on) { drawRoundedRect(g, x, y, size, size, 5, UiTheme.accent()); icon(g, "check", x + 4, y + 4, size - 8, 0xFFFFFFFF); }
		else { drawRoundedRect(g, x, y, size, size, 5, UiTheme.INPUT); drawRoundedBorder(g, x, y, size, size, 5, 0x30FFFFFF); }
	}

	// ------------------------------------------------------------------ typography
	/** Font size in virtual px. The vanilla glyph is 8px tall, so size / 8 is the scale. */
	public static final int XS = 12, SM = 12, MD = 16, LG = 24, XL = 32, XXL = 48;

	public static int textWidth(Gfx g, String s, int px) { return Math.round(g.textWidth(s) * px / 8f); }

	public static void text(Gfx g, String s, float x, float y, int px, int argb) {
		g.push(x, y, px / 8f);
		g.textFlat(s, 0, 0, argb);
		g.pop();
	}

	/** Synthetic bold: the same run drawn twice, half a glyph pixel apart. */
	public static void textBold(Gfx g, String s, float x, float y, int px, int argb) {
		text(g, s, x, y, px, argb);
		text(g, s, x + px / 16f, y, px, argb);
	}

	/** Letter-spaced bold run (wordmark, badges). */
	public static void textSpaced(Gfx g, String s, float x, float y, int px, int argb, float spacing) {
		float cx = x;
		for (char c : s.toCharArray()) {
			String ch = String.valueOf(c);
			textBold(g, ch, cx, y, px, argb);
			cx += (g.textWidth(ch) + 1) * px / 8f + spacing;
		}
	}

	public static int spacedWidth(Gfx g, String s, int px, float spacing) {
		float w = 0;
		for (char c : s.toCharArray()) w += (g.textWidth(String.valueOf(c)) + 1) * px / 8f + spacing;
		return Math.round(w - spacing);
	}

	/** Text vertically centred in a box of height h. */
	public static void textMid(Gfx g, String s, float x, float by, float h, int px, int argb, boolean bold) {
		float y = by + (h - 7 * px / 8f) / 2f;
		if (bold) textBold(g, s, x, y, px, argb); else text(g, s, x, y, px, argb);
	}

	public static void textCentered(Gfx g, String s, float cx, float by, float h, int px, int argb, boolean bold) {
		textMid(g, s, cx - textWidth(g, s, px) / 2f, by, h, px, argb, bold);
	}

	/** Truncates with ".." so the run never exceeds maxW virtual pixels. */
	public static String fit(Gfx g, String s, int px, int maxW) {
		if (textWidth(g, s, px) <= maxW) return s;
		String t = s;
		while (t.length() > 1 && textWidth(g, t + "..", px) > maxW) t = t.substring(0, t.length() - 1);
		return t.trim() + "..";
	}

	public static void drawTitle(Gfx g, String s, float x, float y) { textBold(g, s, x, y, LG, UiTheme.INK); }

	public static void drawSubtitle(Gfx g, String s, float x, float y) { text(g, s, x, y, SM, UiTheme.MUTE); }

	/** Rounded tag with centred text; returns its width. */
	public static int drawBadge(Gfx g, String s, int x, int y, int h, int fg, int bg) {
		int w = textWidth(g, s, XS) + 16;
		drawRoundedRect(g, x, y, w, h, h / 2, bg);
		textCentered(g, s, x + w / 2f, y, h, XS, fg, true);
		return w;
	}

	public static final int MONO_ADV = 10;
	public static int monoWidth(String s) { return s.length() * MONO_ADV + 14; }

	/** Monospace-feeling value pill (tabular figures: each glyph on a fixed advance). */
	public static int drawMonoValue(Gfx g, String s, int x, int y, int h, int fg, int bg) {
		int adv = MONO_ADV, w = monoWidth(s);
		drawRoundedRect(g, x, y, w, h, 6, bg);
		float cx = x + 7;
		for (char c : s.toCharArray()) {
			String ch = String.valueOf(c);
			text(g, ch, cx + (adv - textWidth(g, ch, SM)) / 2f, y + (h - 7 * SM / 8f) / 2f, SM, fg);
			cx += adv;
		}
		return w;
	}

	/** Keycap badge, e.g. [R-Shift]. Returns its width. */
	public static int drawKeycap(Gfx g, String label, int x, int y, int h) {
		int w = Math.max(h, textWidth(g, label, XS) + 14);
		drawRoundedRect(g, x, y + 1, w, h, 5, 0xFF0A0B0E);
		drawRoundedRect(g, x, y, w, h, 5, 0xFF2B2F3A);
		drawRoundedBorder(g, x, y, w, h, 5, 0x24FFFFFF);
		textCentered(g, label, x + w / 2f, y, h, XS, UiTheme.INK, true);
		return w;
	}

	// ------------------------------------------------------------------ icons
	/** Vector icon fitted into a size x size box at (x, y). Unknown names draw a dot. */
	public static void icon(Gfx g, String name, float x, float y, float s, int c) {
		float t = Math.max(1.6f, s * 0.11f);
		switch (name) {
			case "bolt" -> poly(g, x, y, s, c, .58f, .02f, .18f, .56f, .46f, .56f, .38f, .98f, .82f, .40f, .54f, .40f);
			case "play" -> poly(g, x, y, s, c, .22f, .08f, .92f, .5f, .22f, .92f);
			case "globe" -> { drawRing(g, x + s / 2, y + s / 2, s * .46f, t, c); drawLine(g, x + s * .04f, y + s / 2, x + s * .96f, y + s / 2, t * .8f, c); drawLine(g, x + s / 2, y + s * .04f, x + s / 2, y + s * .96f, t * .8f, c); drawRing(g, x + s / 2, y + s / 2, s * .22f, t * .8f, c); }
			case "target" -> { drawRing(g, x + s / 2, y + s / 2, s * .46f, t, c); drawRing(g, x + s / 2, y + s / 2, s * .26f, t, c); drawCircle(g, x + s / 2, y + s / 2, s * .09f, c); }
			case "cross" -> { drawRing(g, x + s / 2, y + s / 2, s * .30f, t, c); for (int i = 0; i < 4; i++) { float dx = i == 0 ? -1 : i == 1 ? 1 : 0, dy = i == 2 ? -1 : i == 3 ? 1 : 0; drawLine(g, x + s / 2 + dx * s * .32f, y + s / 2 + dy * s * .32f, x + s / 2 + dx * s * .5f, y + s / 2 + dy * s * .5f, t, c); } }
			case "crown" -> poly(g, x, y, s, c, .04f, .80f, .04f, .24f, .30f, .50f, .50f, .12f, .70f, .50f, .96f, .24f, .96f, .80f);
			case "sliders" -> { float[] ys = { .22f, .5f, .78f }, ks = { .64f, .30f, .56f }; for (int i = 0; i < 3; i++) { drawLine(g, x + s * .08f, y + s * ys[i], x + s * .92f, y + s * ys[i], t, c); drawCircle(g, x + s * ks[i], y + s * ys[i], s * .13f, c); } }
			case "gear" -> { for (int i = 0; i < 8; i++) { double a = i * Math.PI / 4; drawLine(g, x + s / 2 + (float) Math.cos(a) * s * .30f, y + s / 2 + (float) Math.sin(a) * s * .30f, x + s / 2 + (float) Math.cos(a) * s * .47f, y + s / 2 + (float) Math.sin(a) * s * .47f, s * .2f, c); } drawRing(g, x + s / 2, y + s / 2, s * .34f, s * .15f, c); }
			case "x" -> { drawLine(g, x + s * .15f, y + s * .15f, x + s * .85f, y + s * .85f, t * 1.2f, c); drawLine(g, x + s * .85f, y + s * .15f, x + s * .15f, y + s * .85f, t * 1.2f, c); }
			case "check" -> { drawLine(g, x + s * .1f, y + s * .55f, x + s * .38f, y + s * .85f, t * 1.3f, c); drawLine(g, x + s * .38f, y + s * .85f, x + s * .92f, y + s * .18f, t * 1.3f, c); }
			case "star" -> { float[] p = new float[20]; for (int i = 0; i < 10; i++) { double a = -Math.PI / 2 + i * Math.PI / 5; float r = (i % 2 == 0 ? .5f : .21f) * s; p[i * 2] = x + s / 2 + (float) Math.cos(a) * r; p[i * 2 + 1] = y + s * .53f + (float) Math.sin(a) * r; } fillPolygon(g, p, c); }
			case "star-o" -> { float[] p = new float[20]; for (int i = 0; i < 10; i++) { double a = -Math.PI / 2 + i * Math.PI / 5; float r = (i % 2 == 0 ? .5f : .21f) * s; p[i * 2] = x + s / 2 + (float) Math.cos(a) * r; p[i * 2 + 1] = y + s * .53f + (float) Math.sin(a) * r; } for (int i = 0; i < 10; i++) drawLine(g, p[i * 2], p[i * 2 + 1], p[((i + 1) % 10) * 2], p[((i + 1) % 10) * 2 + 1], t * .85f, c); }
			case "search" -> { drawRing(g, x + s * .42f, y + s * .42f, s * .34f, t, c); drawLine(g, x + s * .67f, y + s * .67f, x + s * .94f, y + s * .94f, t * 1.3f, c); }
			case "back" -> { drawLine(g, x + s * .9f, y + s / 2, x + s * .12f, y + s / 2, t * 1.2f, c); drawLine(g, x + s * .42f, y + s * .2f, x + s * .1f, y + s / 2, t * 1.2f, c); drawLine(g, x + s * .42f, y + s * .8f, x + s * .1f, y + s / 2, t * 1.2f, c); }
			case "mouse" -> { drawRoundedRect(g, Math.round(x + s * .22f), Math.round(y + s * .04f), Math.round(s * .56f), Math.round(s * .92f), Math.round(s * .28f), c); drawLine(g, x + s / 2, y + s * .08f, x + s / 2, y + s * .42f, t * .8f, 0xCC0E1013); drawLine(g, x + s * .22f, y + s * .42f, x + s * .78f, y + s * .42f, t * .8f, 0xCC0E1013); }
			case "keys" -> { float q = s * .44f; for (int i = 0; i < 4; i++) drawRoundedRect(g, Math.round(x + (i % 2) * s * .56f), Math.round(y + (i / 2) * s * .56f), Math.round(q), Math.round(q), 3, c); }
			case "shield" -> poly(g, x, y, s, c, .5f, .03f, .92f, .18f, .86f, .62f, .5f, .97f, .14f, .62f, .08f, .18f);
			case "drop" -> { poly(g, x, y, s, c, .5f, .03f, .84f, .56f, .16f, .56f); drawCircle(g, x + s / 2, y + s * .64f, s * .31f, c); }
			case "compass" -> { drawRing(g, x + s / 2, y + s / 2, s * .46f, t, c); poly(g, x, y, s, c, .5f, .16f, .62f, .5f, .5f, .84f, .38f, .5f); }
			case "bars" -> { for (int i = 0; i < 4; i++) { float bh = s * (.28f + .24f * i); drawRoundedRect(g, Math.round(x + i * s * .26f), Math.round(y + s - bh), Math.round(s * .18f), Math.round(bh), 2, c); } }
			case "clock" -> { drawRing(g, x + s / 2, y + s / 2, s * .46f, t, c); drawLine(g, x + s / 2, y + s / 2, x + s / 2, y + s * .22f, t, c); drawLine(g, x + s / 2, y + s / 2, x + s * .72f, y + s * .6f, t, c); }
			case "chip" -> { drawRoundedRect(g, Math.round(x + s * .18f), Math.round(y + s * .18f), Math.round(s * .64f), Math.round(s * .64f), 4, c); for (int i = 0; i < 3; i++) { float p = s * (.3f + i * .2f); g.fill(Math.round(x + p), Math.round(y), Math.round(x + p + t), Math.round(y + s * .18f), c); g.fill(Math.round(x + p), Math.round(y + s * .82f), Math.round(x + p + t), Math.round(y + s), c); g.fill(Math.round(x), Math.round(y + p), Math.round(x + s * .18f), Math.round(y + p + t), c); g.fill(Math.round(x + s * .82f), Math.round(y + p), Math.round(x + s), Math.round(y + p + t), c); } }
			case "list" -> { for (int i = 0; i < 3; i++) { drawCircle(g, x + s * .1f, y + s * (.2f + i * .3f), s * .07f, c); drawRoundedRect(g, Math.round(x + s * .26f), Math.round(y + s * (.2f + i * .3f) - s * .05f), Math.round(s * .72f), Math.round(s * .11f), 2, c); } }
			case "map" -> { drawRoundedRect(g, Math.round(x + s * .04f), Math.round(y + s * .1f), Math.round(s * .92f), Math.round(s * .8f), 5, c); drawCircle(g, x + s * .56f, y + s * .46f, s * .12f, 0xFF15171C); }
			case "sun" -> { drawCircle(g, x + s / 2, y + s / 2, s * .23f, c); for (int i = 0; i < 8; i++) { double a = i * Math.PI / 4; drawLine(g, x + s / 2 + (float) Math.cos(a) * s * .33f, y + s / 2 + (float) Math.sin(a) * s * .33f, x + s / 2 + (float) Math.cos(a) * s * .48f, y + s / 2 + (float) Math.sin(a) * s * .48f, t, c); } }
			case "cube" -> { poly(g, x, y, s, c, .5f, .03f, .93f, .26f, .93f, .74f, .5f, .97f, .07f, .74f, .07f, .26f); drawLine(g, x + s * .07f, y + s * .26f, x + s * .5f, y + s * .5f, t * .7f, 0x990E1013); drawLine(g, x + s * .93f, y + s * .26f, x + s * .5f, y + s * .5f, t * .7f, 0x990E1013); drawLine(g, x + s * .5f, y + s * .5f, x + s * .5f, y + s * .97f, t * .7f, 0x990E1013); }
			case "eye" -> { poly(g, x, y, s, c, .02f, .5f, .5f, .14f, .98f, .5f, .5f, .86f); drawCircle(g, x + s / 2, y + s / 2, s * .16f, 0xFF15171C); }
			case "sword" -> { drawLine(g, x + s * .14f, y + s * .86f, x + s * .86f, y + s * .14f, t * 1.4f, c); drawLine(g, x + s * .26f, y + s * .52f, x + s * .48f, y + s * .74f, t * 1.2f, c); }
			case "bubble" -> { drawRoundedRect(g, Math.round(x), Math.round(y + s * .08f), Math.round(s), Math.round(s * .68f), 5, c); poly(g, x, y, s, c, .2f, .7f, .2f, .96f, .5f, .74f); }
			case "tag" -> poly(g, x, y, s, c, .04f, .5f, .3f, .14f, .96f, .14f, .96f, .86f, .3f, .86f);
			case "cloud" -> { drawCircle(g, x + s * .32f, y + s * .56f, s * .22f, c); drawCircle(g, x + s * .56f, y + s * .42f, s * .27f, c); drawCircle(g, x + s * .76f, y + s * .62f, s * .18f, c); drawRoundedRect(g, Math.round(x + s * .3f), Math.round(y + s * .6f), Math.round(s * .46f), Math.round(s * .2f), 3, c); }
			case "flame" -> poly(g, x, y, s, c, .5f, .02f, .8f, .4f, .9f, .66f, .74f, .94f, .26f, .94f, .1f, .66f, .24f, .4f, .4f, .5f);
			case "wave" -> { for (int r = 0; r < 3; r++) for (int i = 0; i < 12; i++) { float xx = x + i * s / 12f; g.fill(Math.round(xx), Math.round(y + s * (.25f + r * .25f) + (float) Math.sin(i * .9f + r) * s * .06f), Math.round(xx + s / 12f + 1), Math.round(y + s * (.25f + r * .25f) + (float) Math.sin(i * .9f + r) * s * .06f + t), c); } }
			case "arrow" -> { drawLine(g, x + s * .1f, y + s / 2, x + s * .9f, y + s / 2, t * 1.2f, c); drawLine(g, x + s * .6f, y + s * .2f, x + s * .9f, y + s / 2, t * 1.2f, c); drawLine(g, x + s * .6f, y + s * .8f, x + s * .9f, y + s / 2, t * 1.2f, c); }
			case "tnt" -> { drawRoundedRect(g, Math.round(x + s * .1f), Math.round(y + s * .3f), Math.round(s * .8f), Math.round(s * .66f), 4, c); drawLine(g, x + s * .5f, y + s * .3f, x + s * .72f, y + s * .06f, t, c); }
			case "sparks" -> { drawCircle(g, x + s * .3f, y + s * .68f, s * .12f, c); drawCircle(g, x + s * .7f, y + s * .3f, s * .16f, c); drawCircle(g, x + s * .68f, y + s * .78f, s * .08f, c); drawCircle(g, x + s * .28f, y + s * .22f, s * .07f, c); }
			case "box" -> { drawRoundedBorder(g, Math.round(x + s * .08f), Math.round(y + s * .08f), Math.round(s * .84f), Math.round(s * .84f), 4, c, Math.max(2, Math.round(t))); drawCircle(g, x + s / 2, y + s / 2, s * .09f, c); }
			case "lens" -> { drawRing(g, x + s * .42f, y + s * .42f, s * .34f, t, c); drawLine(g, x + s * .67f, y + s * .67f, x + s * .94f, y + s * .94f, t * 1.3f, c); drawLine(g, x + s * .3f, y + s * .42f, x + s * .54f, y + s * .42f, t * .8f, c); drawLine(g, x + s * .42f, y + s * .3f, x + s * .42f, y + s * .54f, t * .8f, c); }
			case "keyboard" -> { drawRoundedBorder(g, Math.round(x), Math.round(y + s * .2f), Math.round(s), Math.round(s * .6f), 5, c, Math.max(1, Math.round(t * .8f))); for (int i = 0; i < 3; i++) g.fill(Math.round(x + s * (.2f + i * .22f)), Math.round(y + s * .36f), Math.round(x + s * (.3f + i * .22f)), Math.round(y + s * .44f), c); g.fill(Math.round(x + s * .26f), Math.round(y + s * .56f), Math.round(x + s * .74f), Math.round(y + s * .64f), c); }
			case "hud" -> { drawRoundedBorder(g, Math.round(x), Math.round(y + s * .1f), Math.round(s), Math.round(s * .8f), 4, c, Math.max(1, Math.round(t * .8f))); drawRoundedRect(g, Math.round(x + s * .12f), Math.round(y + s * .24f), Math.round(s * .36f), Math.round(s * .2f), 2, c); drawRoundedRect(g, Math.round(x + s * .56f), Math.round(y + s * .56f), Math.round(s * .3f), Math.round(s * .2f), 2, c); }
			case "plus" -> { drawLine(g, x + s / 2, y + s * .12f, x + s / 2, y + s * .88f, t * 1.2f, c); drawLine(g, x + s * .12f, y + s / 2, x + s * .88f, y + s / 2, t * 1.2f, c); }
			case "reset" -> { drawRing(g, x + s / 2, y + s / 2, s * .38f, t, c); poly(g, x, y, s, UiTheme.mulAlpha(c, 1f), .62f, .02f, .98f, .08f, .78f, .34f); }
			case "copy" -> { drawRoundedBorder(g, Math.round(x + s * .3f), Math.round(y + s * .3f), Math.round(s * .66f), Math.round(s * .66f), 4, c, Math.max(1, Math.round(t * .8f))); drawRoundedBorder(g, Math.round(x + s * .04f), Math.round(y + s * .04f), Math.round(s * .6f), Math.round(s * .6f), 4, c, Math.max(1, Math.round(t * .8f))); }
			case "user" -> { drawCircle(g, x + s / 2, y + s * .32f, s * .22f, c); drawRoundedRect(g, Math.round(x + s * .15f), Math.round(y + s * .58f), Math.round(s * .7f), Math.round(s * .4f), Math.round(s * .2f), c); }
			default -> drawCircle(g, x + s / 2, y + s / 2, s * .25f, c);
		}
	}

	private static void poly(Gfx g, float x, float y, float s, int c, float... unit) {
		float[] p = new float[unit.length];
		for (int i = 0; i < unit.length; i += 2) { p[i] = x + unit[i] * s; p[i + 1] = y + unit[i + 1] * s; }
		fillPolygon(g, p, c);
	}
}
