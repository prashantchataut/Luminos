package dev.luminos.client;

/**
 * Wind for the Luminos cape: the cloth is cut into {@value #SEGMENTS} horizontal segments and each one is pushed sideways by
 * {@code sin(time * speed - segment * freq) * amp}. The wave runs top to bottom, and the amplitude grows towards the hem, so the
 * shoulders stay put and the bottom flows. The launcher's preview uses the same formula and the same segment count.
 */
public final class CapeWave {
	private CapeWave() {}

	public static final int SEGMENTS = 16;
	public static final float FREQ = 0.55f;
	public static final float AMP = 1.6f;

	/** Sideways offset (in GUI pixels at scale 1) of one segment. */
	public static float offset(int segment, int segments, double timeSeconds, float speed) {
		float grow = segments <= 1 ? 1f : 0.2f + 0.8f * segment / (segments - 1);
		return (float) (Math.sin(timeSeconds * speed - segment * FREQ) * AMP * grow);
	}

	public static float[] offsets(int segments, double timeSeconds, float speed) {
		float[] o = new float[segments];
		for (int i = 0; i < segments; i++) o[i] = offset(i, segments, timeSeconds, speed);
		return o;
	}
}
