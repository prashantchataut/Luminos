package dev.luminos.client.preview;

import dev.luminos.client.Feature;
import dev.luminos.client.Features;
import dev.luminos.client.Gfx;
import dev.luminos.client.ModPanelView;
import net.minecraft.core.Holder;
import net.minecraft.world.effect.MobEffect;
import net.minecraft.world.item.ItemStack;

import javax.imageio.ImageIO;
import java.awt.*;
import java.awt.geom.AffineTransform;
import java.awt.image.BufferedImage;
import java.io.File;
import java.io.InputStream;
import java.nio.file.Files;
import java.util.HashMap;
import java.util.Map;

/**
 * Offscreen renderer for docs/design/rounds/ingame-*.png. It runs the REAL layout and paint code (TitleScene, ModPanelView) through a
 * Java2D implementation of {@link Gfx}: same coordinates, same colours, same cover-fit math. Text uses Minecraft's own ascii.png bitmap
 * font (taken from the game jar on the classpath, never written to the repo) with vanilla advances and the 1/4-brightness drop shadow.
 * Not a screenshot of the running game: GUI scale 2, no GPU. It exists so the layout is looked at before it ships.
 */
public final class PreviewMain {
	static final int SCALE = 2;

	public static void main(String[] args) throws Exception {
		System.setProperty("java.awt.headless", "true");
		File out = new File(args.length > 0 ? args[0] : "build/preview");
		out.mkdirs();
		System.setProperty("luminos.config.dir", Files.createTempDirectory("luminos-preview").toString());
		net.minecraft.SharedConstants.tryDetectVersion();
		net.minecraft.server.Bootstrap.bootStrap();
		int w = 1280 / SCALE, h = 720 / SCALE;

		// a believable, quiet state: a handful of modules on
		for (Feature f : Features.ALL) {
			String n = f.name.toLowerCase();
			f.set.accept(n.contains("keystroke") || n.contains("cps") || n.contains("fps") || n.contains("coordinates") || n.contains("fullbright") || n.contains("zoom") || n.contains("armor") || n.contains("toggle") || n.contains("time"));
		}

		// 1. the v4.4 startup screen, "SINGLEPLAYER" hovered (two passes: hover easing and hit areas settle)
		dev.luminos.client.MainMenuView menu = new dev.luminos.client.MainMenuView(id -> {});
		BufferedImageBackend g = new BufferedImageBackend(w, h);
		for (int i = 0; i < 6; i++) { g = new BufferedImageBackend(w, h); menu.render(g, w / 2, h / 2 + 20, 0, "PlayerOne", 144, "1.21.11", "Sodium + Native Engine Active"); }
		g.save(new File(out, "ingame-mainmenu-4.4.png"));

		// 2. Right Ctrl panel over the menu: grid only, then grid + inline settings drawer
		for (int variant = 0; variant < 2; variant++) {
			BufferedImageBackend p = new BufferedImageBackend(w, h);
			menu.render(p, -1, -1, 0, "PlayerOne", 144, "1.21.11", "Sodium + Native Engine Active");
			ModPanelView v = new ModPanelView(() -> {}, () -> {}, () -> {});
			if (variant == 1) v.openSettings("keystrokes");
			int mx = variant == 0 ? w / 2 - 40 : -1, my = variant == 0 ? h / 2 - 20 : -1;
			v.render(p, mx, my);
			v.render(p, mx, my);   // second pass: hit areas and hover are settled
			p.save(new File(out, variant == 0 ? "ingame-quickpanel-grid-4.4.png" : "ingame-quickpanel-4.4.png"));
		}
		System.out.println("rendered into " + out.getAbsolutePath());
	}
}
