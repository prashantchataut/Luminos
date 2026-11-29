package dev.luminos.client;

import dev.luminos.client.ui.HudStudio;
import dev.luminos.client.ui.OneConfigPanel;
import com.mojang.blaze3d.platform.InputConstants;
import net.minecraft.client.gui.GuiGraphics;
import net.minecraft.client.gui.screens.Screen;
import net.minecraft.client.input.KeyEvent;
import net.minecraft.client.input.MouseButtonEvent;
import net.minecraft.network.chat.Component;

/**
 * Shell around {@link HudStudio} (virtual 1920x1080 canvas): drag a widget with magnetic guides, scroll to scale, right-click for the
 * context card. Opened from the main menu, the quick panel and by pressing H in the world (parent null = back to the game).
 */
public final class HudEditorScreen extends Screen {
	private final Screen parent;
	private final HudStudio studio;

	public HudEditorScreen(Screen parent) {
		super(Component.literal("Luminos HUD editor"));
		this.parent = parent;
		this.studio = new HudStudio(this::onClose,
				id -> Nav.open(minecraft, new LuminosQuickPanelScreen(Panel.Tab.MODULES, false, this).showModule(id)),
				() -> Nav.open(minecraft, new LuminosQuickPanelScreen(Panel.Tab.MODULES, false, this).showSection(OneConfigPanel.Section.HUD)));
	}

	/** The studio paints its own light dim; vanilla's blurred background must not touch the world. */
	@Override
	public void renderBackground(GuiGraphics g, int mx, int my, float pt) {}

	@Override
	public void render(GuiGraphics g, int mx, int my, float pt) { studio.render(new DrawContextBackend(g), minecraft, mx, my); }

	@Override
	public boolean mouseClicked(MouseButtonEvent e, boolean dbl) { return studio.click(e.x(), e.y(), e.button()); }

	@Override
	public boolean mouseDragged(MouseButtonEvent e, double dx, double dy) { return studio.drag(e.x(), e.y()); }

	@Override
	public boolean mouseReleased(MouseButtonEvent e) { studio.release(); return true; }

	@Override
	public boolean mouseScrolled(double x, double y, double sx, double sy) { return studio.scroll(x, y, sy); }

	@Override
	public boolean keyPressed(KeyEvent e) {
		if (e.key() == InputConstants.KEY_ESCAPE) return studio.escape();
		return super.keyPressed(e);
	}

	@Override
	public boolean shouldCloseOnEsc() { return false; }

	@Override
	public boolean isPauseScreen() { return false; }

	@Override
	public void onClose() {
		Config.save();
		Nav.open(minecraft, parent);
	}
}
