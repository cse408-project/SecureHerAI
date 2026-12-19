import com.secureherai.sms.TiltPattern;
import com.secureherai.sms.TriggerBuffer;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.util.Arrays;

// Runs against the compiled Android detector classes without a device, network or microphone.
class CheckSafetySensors {
    private final TiltPattern tilt = new TiltPattern();
    private long ms = 10000;
    private int hits;

    private void hold(int degrees, int ticks, double lean) {
        double roll = Math.toRadians(degrees);
        double pitch = Math.toRadians(lean);
        double gravity = 9.81 * Math.cos(pitch);
        for (int i = 0; i < ticks; i++) {
            if (tilt.sample(ms += 20, (float)(gravity * Math.sin(roll)),
                    (float)(gravity * Math.cos(roll)), (float)(9.81 * Math.sin(pitch)))) hits++;
        }
    }

    private static void motion(int expected, int ticks, int lean, int... turns) {
        var session = new CheckSafetySensors();
        for (int d : turns) {
            session.hold(0, 13, lean);
            session.hold(d, ticks, lean);
        }
        if (session.hits != expected) throw new AssertionError(Arrays.toString(turns));
    }

    public static void main(String[] args) {
        motion(1, 18, 0, 50,-50,50,-50);
        motion(1, 18, 45, -38,38,-38,38);
        motion(0, 18, 0, 50,50,50,50);
        motion(0, 18, 0, 50,-50,50);
        motion(0, 18, 0, 25,-25,25,-25);
        motion(0, 3, 0, 50,-50,50,-50);
        motion(0, 140, 0, 50,-50,50,-50);
        motion(0, 18, 85, 50,-50,50,-50);

        var buffer = new TriggerBuffer();
        var frame = new short[320];
        for (short i = 0; i < 1500; i++) {
            Arrays.fill(frame, i);
            buffer.append(frame);
        }
        var clip = ByteBuffer.wrap(buffer.wave()).order(ByteOrder.LITTLE_ENDIAN);
        if (clip.capacity() != 640044 || clip.getInt(40) != 640000 || clip.getShort(44) != 500
                || clip.getShort(640042) != 1499 || buffer.wave() != null) throw new AssertionError("rolling WAV");
        var queued = new byte[clip.capacity()+32000];
        System.arraycopy(clip.array(),44,queued,32044,640000);
        var trimmed = ByteBuffer.wrap(TriggerBuffer.Companion.limit(queued)).order(ByteOrder.LITTLE_ENDIAN);
        if (trimmed.getInt(4) != 640036 || trimmed.getInt(40) != 640000 || trimmed.getShort(44) != 500
                || trimmed.getShort(640042) != 1499) throw new AssertionError("queued WAV");
        System.out.println("Eight motion scenarios and both 20-second audio checks passed.");
    }
}
