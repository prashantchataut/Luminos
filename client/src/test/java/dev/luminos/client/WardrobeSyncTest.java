package dev.luminos.client;

import static org.junit.jupiter.api.Assertions.*;

import java.nio.file.Files;
import java.nio.file.Path;
import org.junit.jupiter.api.Test;

class WardrobeSyncTest {
	private static final String LAUNCHER_JSON = "{\"version\":1,\"skinPreset\":\"up-7\",\"skinModel\":\"slim\",\"skinTexture\":\"config/luminos/wardrobe-skin.png\","
		+ "\"capeId\":\"luminos-original-moon\",\"capeStyle\":\"dithered-moon-animated\",\"capeSegments\":16,\"capeWaveSpeed\":2.5,\"capeShimmer\":false,\"updated\":1}";

	@Test void parsesWhatTheLauncherWrites() {
		WardrobeSync.State s = WardrobeSync.parse(LAUNCHER_JSON);
		assertEquals("up-7", s.skinPreset);
		assertTrue(s.slim());
		assertEquals("luminos-original-moon", s.capeId);
		assertTrue(s.animatedCape());
		assertEquals(16, s.capeSegments);
		assertEquals(2.5f, s.capeWaveSpeed);
		assertFalse(s.capeShimmer);
	}

	@Test void garbageGivesDefaultsAndNeverThrows() {
		for (String bad : new String[] { "", "not json", "[]", "null", "{\"capeSegments\":9999,\"capeWaveSpeed\":-5}" }) {
			WardrobeSync.State s = WardrobeSync.parse(bad);
			assertNotNull(s.capeId);
			assertTrue(s.capeSegments >= 1 && s.capeSegments <= 64);
			assertTrue(s.capeWaveSpeed >= 0.1f && s.capeWaveSpeed <= 4f);
		}
	}

	@Test void reloadsOnlyWhenTheFileChanges() throws Exception {
		WardrobeSync.reset();
		Path dir = Files.createTempDirectory("luminos-ward");
		Path f = dir.resolve("wardrobe.json");
		assertFalse(WardrobeSync.refresh(f), "no file yet");
		Files.writeString(f, LAUNCHER_JSON);
		assertTrue(WardrobeSync.refresh(f));
		assertEquals("luminos-original-moon", WardrobeSync.current().capeId);
		assertFalse(WardrobeSync.refresh(f), "unchanged file is not re-read");
		Files.writeString(f, LAUNCHER_JSON.replace("luminos-original-moon", "eclipse-monarch-3d").replace("dithered-moon-animated", "static"));
		Files.setLastModifiedTime(f, java.nio.file.attribute.FileTime.fromMillis(System.currentTimeMillis() + 5000));
		assertTrue(WardrobeSync.refresh(f));
		assertEquals("eclipse-monarch-3d", WardrobeSync.current().capeId);
		assertFalse(WardrobeSync.current().animatedCape());
	}

	@Test void capeWaveHasSixteenSegmentsThatFlowFromTheShouldersToTheHem() {
		assertEquals(16, CapeWave.SEGMENTS);
		float[] a = CapeWave.offsets(16, 1.0, 1f), b = CapeWave.offsets(16, 1.6, 1f);
		assertEquals(16, a.length);
		assertNotEquals(a[15], b[15], 1e-4f, "the hem moves over time");
		double maxTop = 0, maxHem = 0;
		for (double t = 0; t < 20; t += 0.05) {
			maxTop = Math.max(maxTop, Math.abs(CapeWave.offset(0, 16, t, 1f)));
			maxHem = Math.max(maxHem, Math.abs(CapeWave.offset(15, 16, t, 1f)));
		}
		assertTrue(maxHem > maxTop * 3, "amplitude grows towards the hem");
		assertEquals((float) (Math.sin(2.0 * 1.5 - 4 * CapeWave.FREQ) * CapeWave.AMP * (0.2f + 0.8f * 4 / 15)), CapeWave.offset(4, 16, 2.0, 1.5f), 1e-5f);
	}
}
