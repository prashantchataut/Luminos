package dev.luminos.client.preview;

import dev.luminos.client.LuminosRenderBackend;
import net.minecraft.core.Holder;
import net.minecraft.world.effect.MobEffect;
import net.minecraft.world.item.ItemStack;

import javax.imageio.ImageIO;
import java.awt.*;
import java.awt.geom.AffineTransform;
import java.awt.image.BufferedImage;
import java.io.File;
import java.io.InputStream;
import java.util.HashMap;
import java.util.Map;

/** Test/preview implementation of {@link LuminosRenderBackend}: the same view code as in game, painted onto a Java2D {@link BufferedImage}. */
public final class BufferedImageBackend implements LuminosRenderBackend {
	public String kind() { return "BufferedImage"; }
	final int w, h;
	final BufferedImage img;
	final Graphics2D g;
	static BufferedImage font;
	static final int[] adv = new int[256];
	static final Map<String, BufferedImage> glyphs = new HashMap<>();
	static final Map<String, BufferedImage> tex = new HashMap<>();

	final int scale;
	public int blurCalls;
	public BufferedImageBackend(int w, int h) throws Exception { this(w, h, PreviewMain.SCALE); }
	public BufferedImageBackend(int w, int h, int scale) throws Exception {
		this.w = w; this.h = h; this.scale = scale;
		img = new BufferedImage(w * scale, h * scale, BufferedImage.TYPE_INT_ARGB);
		g = img.createGraphics();
		g.scale(scale, scale);
		g.setRenderingHint(RenderingHints.KEY_INTERPOLATION, RenderingHints.VALUE_INTERPOLATION_NEAREST_NEIGHBOR);
		g.setRenderingHint(RenderingHints.KEY_ANTIALIASING, RenderingHints.VALUE_ANTIALIAS_OFF);
		if (font == null) loadFont();
	}

	static void loadFont() throws Exception {
		try (InputStream in = PreviewMain.class.getResourceAsStream("/assets/minecraft/textures/font/ascii.png")) {
			if (in == null) throw new IllegalStateException("ascii.png not on the classpath (the Minecraft jar is needed to render text)");
			font = ImageIO.read(in);
		}
		for (int c = 0; c < 256; c++) {
			int cx = (c % 16) * 8, cy = (c / 16) * 8, right = -1;
			for (int x = 0; x < 8; x++) for (int y = 0; y < 8; y++) if ((font.getRGB(cx + x, cy + y) >>> 24) > 0) right = Math.max(right, x);
			adv[c] = c == ' ' ? 4 : right < 0 ? 0 : right + 2;   // visible width + 1 spacing, as the game's bitmap provider does
		}
	}

	BufferedImage glyph(int c, int argb) {
		String key = c + ":" + argb;
		return glyphs.computeIfAbsent(key, k -> {
			BufferedImage o = new BufferedImage(8, 8, BufferedImage.TYPE_INT_ARGB);
			int cx = (c % 16) * 8, cy = (c / 16) * 8;
			for (int x = 0; x < 8; x++) for (int y = 0; y < 8; y++) {
				int a = font.getRGB(cx + x, cy + y) >>> 24;
				int ca = (argb >>> 24) * a / 255;
				if (a > 0) o.setRGB(x, y, (ca << 24) | (argb & 0xFFFFFF));
			}
			return o;
		});
	}

	static int shadow(int argb) { return (argb & 0xFF000000) | (((argb >> 16 & 0xFF) / 4) << 16) | (((argb >> 8 & 0xFF) / 4) << 8) | ((argb & 0xFF) / 4); }

	public void textFlat(String s, int x, int y, int color) { draw(s, x, y, color, false); }
	public void text(String s, int x, int y, int color) { draw(s, x, y, color, true); }
	private void draw(String s, int x, int y, int color, boolean shadowed) {
		if ((color >>> 24) == 0) color |= 0xFF000000;
		double sc = g.getTransform().getScaleX() / scale;
		g.setRenderingHint(RenderingHints.KEY_INTERPOLATION, Math.abs(sc - Math.round(sc)) < 0.02 ? RenderingHints.VALUE_INTERPOLATION_NEAREST_NEIGHBOR : RenderingHints.VALUE_INTERPOLATION_BILINEAR);
		for (int pass = shadowed ? 0 : 1; pass < 2; pass++) {
			int cx = x + (pass == 0 ? 1 : 0);
			int col = pass == 0 ? shadow(color) : color;
			int px = cx;
			for (char ch : s.toCharArray()) {
				int c = ch < 256 ? ch : '?';
				if (c != ' ') g.drawImage(glyph(c, col), px, y + (pass == 0 ? 1 : 0), null);
				px += adv[c];
			}
		}
	}
	public int textWidth(String s) { int t = 0; for (char ch : s.toCharArray()) t += adv[ch < 256 ? ch : '?']; return Math.max(0, t - 1); }

	public void fill(int x0, int y0, int x1, int y1, int color) {
		g.setComposite(AlphaComposite.SrcOver);
		g.setColor(new Color(color, true));
		g.fillRect(x0, y0, x1 - x0, y1 - y0);
	}
	public void outline(int x, int y, int w, int h, int color) { fill(x, y, x + w, y + 1, color); fill(x, y + h - 1, x + w, y + h, color); fill(x, y + 1, x + 1, y + h - 1, color); fill(x + w - 1, y + 1, x + w, y + h - 1, color); }
	/** Stand-in for the item sprite (the game draws the real model): a tinted tile at the same 16x16 footprint so the layout reads as in game. */
	public void item(ItemStack stack, int x, int y) {
		float hue = (Math.abs(stack.getItem().getDescriptionId().hashCode()) % 360) / 360f;
		tile(x + 1, y + 1, 14, Color.HSBtoRGB(hue, 0.45f, 0.78f));
	}

	private void tile(int x, int y, int size, int rgb) {
		Object aa = g.getRenderingHint(RenderingHints.KEY_ANTIALIASING);
		g.setRenderingHint(RenderingHints.KEY_ANTIALIASING, RenderingHints.VALUE_ANTIALIAS_ON);
		g.setComposite(AlphaComposite.SrcOver);
		g.setColor(new Color(rgb | 0xFF000000, true));
		g.fillRoundRect(x, y, size, size, 4, 4);
		g.setColor(new Color(255, 255, 255, 70));   // bevel: light top edge ...
		g.fillRoundRect(x + 1, y + 1, size - 2, Math.max(2, size / 5), 3, 3);
		g.setColor(new Color(0, 0, 0, 80));         // ... and a darker lower-right corner, which also keeps a white level badge ("II") legible
		g.fillRoundRect(x + size / 2, y + size / 2, size - size / 2, size - size / 2, 4, 4);
		g.setColor(new Color(0, 0, 0, 90));
		g.drawRoundRect(x, y, size - 1, size - 1, 4, 4);
		g.setRenderingHint(RenderingHints.KEY_ANTIALIASING, aa);
	}
	public void itemDecorations(ItemStack stack, int x, int y) {}
	public int width() { return w; }
	public int height() { return h; }
	public void push(float tx, float ty, float scale) { saved.push(g.getTransform()); g.translate(tx, ty); g.scale(scale, scale); }
	public void pop() { g.setTransform(saved.pop()); }
	final java.util.ArrayDeque<AffineTransform> saved = new java.util.ArrayDeque<>();
	public void effectIcon(Holder<MobEffect> effect, int x, int y, int size) { tile(x, y, size, effect.value().getColor()); }
	public void blur(int level) { blurCalls++; }
	public boolean hasTexture(String path) { return load(path) != null; }
	public BufferedImage image() { return img; }
	public void clip(int x0, int y0, int x1, int y1) { g.setClip(x0, y0, x1 - x0, y1 - y0); }
	public void unclip() { g.setClip(null); }

	BufferedImage load(String path) {
		return tex.computeIfAbsent(path, p -> {
			try (InputStream in = PreviewMain.class.getResourceAsStream("/assets/luminos_client/" + p)) { return in == null ? null : ImageIO.read(in); }
			catch (Exception e) { return null; }
		});
	}
	public boolean cover(String texture, int texW, int texH, int x, int y, int w, int h) {
		BufferedImage t = load(texture);
		if (t == null) return false;
		float scale = Math.max(w / (float) texW, h / (float) texH);
		int rw = Math.min(texW, Math.round(w / scale)), rh = Math.min(texH, Math.round(h / scale));
		int u = (texW - rw) / 2, v = (texH - rh) / 2;
		g.setRenderingHint(RenderingHints.KEY_INTERPOLATION, RenderingHints.VALUE_INTERPOLATION_BICUBIC);   // the texture has blur:true in its .mcmeta
		g.drawImage(t, x, y, x + w, y + h, u, v, u + rw, v + rh, null);
		g.setRenderingHint(RenderingHints.KEY_INTERPOLATION, RenderingHints.VALUE_INTERPOLATION_NEAREST_NEIGHBOR);
		return true;
	}
	public boolean texture(String texture, int x, int y, int w, int h, int texW, int texH) {
		BufferedImage t = load(texture);
		if (t == null) return false;
		g.setRenderingHint(RenderingHints.KEY_INTERPOLATION, RenderingHints.VALUE_INTERPOLATION_BICUBIC);
		g.drawImage(t, x, y, w, h, null);
		g.setRenderingHint(RenderingHints.KEY_INTERPOLATION, RenderingHints.VALUE_INTERPOLATION_NEAREST_NEIGHBOR);
		return true;
	}

	public boolean region(String texture, int x, int y, int w, int h, int u, int v, int uw, int vh, int texW, int texH) {
		BufferedImage t = load(texture);
		if (t == null) return false;
		g.drawImage(t, x, y, x + w, y + h, u, v, u + uw, v + vh, null);   // nearest neighbour: cape pixels stay crisp
		return true;
	}

	public void save(File f) throws Exception { g.dispose(); ImageIO.write(img, "png", f); }
}
