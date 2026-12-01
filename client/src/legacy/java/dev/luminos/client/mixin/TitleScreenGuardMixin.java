package dev.luminos.client.mixin;

import dev.luminos.client.LuminosMainMenuScreen;
import net.minecraft.client.Minecraft;
import net.minecraft.client.gui.screens.TitleScreen;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;

/**
 * Safety net behind {@code MinecraftClientMixin.setScreen}. Vanilla's own {@code setScreen(null)} builds a TitleScreen internally
 * (after our interception ran), so if one ever reaches {@code init()} it is redirected here to the Luminos menu instead. Cancelling at
 * HEAD also stops the in-place cleanup mixin from touching a screen that is never shown.
 * Both the Mojang name ({@code init}) and the intermediary name ({@code method_25426}) are listed with {@code remap = false}, so the hook
 * resolves in a dev run and in production without depending on refmap content; {@code TitleGuard} is the tick-based backstop.
 */
@Mixin(TitleScreen.class)
public abstract class TitleScreenGuardMixin {
	@Inject(method = {"init", "method_25426"}, at = @At("HEAD"), cancellable = true, remap = false)
	private void luminos$redirect(CallbackInfo ci) {
		if (!LuminosMainMenuScreen.wanted()) return;
		Minecraft.getInstance().setScreen(new LuminosMainMenuScreen());
		ci.cancel();
	}
}
