package com.cyberdemon.hateablememory;

import java.net.URI;
import java.util.Locale;

/** Pure helper utilities for Android bridge validation and scaling. */
public final class BridgeHelpers {

    public static final String DEFAULT_EMULATOR_SERVER = "https://10.0.2.2:8765";
    public static final String DEFAULT_TERMUX_SERVER = "https://127.0.0.1:8765";

    private BridgeHelpers() {}

    /**
     * Returns true only for loopback, emulator host, .local, or RFC1918 private LAN IPs
     * so self-signed development server certs are accepted strictly for local/LAN hosts.
     */
    public static boolean isLocalOrLanHost(String urlOrHost) {
        if (urlOrHost == null || urlOrHost.trim().isEmpty()) return false;
        String host = extractHost(urlOrHost).toLowerCase(Locale.ROOT);
        if (host.isEmpty()) return false;
        if ("localhost".equals(host) || "127.0.0.1".equals(host) || "10.0.2.2".equals(host)
                || "0.0.0.0".equals(host) || host.endsWith(".local")) {
            return true;
        }
        String[] parts = host.split("\\.");
        if (parts.length != 4) return false;
        try {
            int a = Integer.parseInt(parts[0]);
            int b = Integer.parseInt(parts[1]);
            int c = Integer.parseInt(parts[2]);
            int d = Integer.parseInt(parts[3]);
            if (a < 0 || a > 255 || b < 0 || b > 255 || c < 0 || c > 255 || d < 0 || d > 255) {
                return false;
            }
            if (a == 10) return true;
            if (a == 192 && b == 168) return true;
            if (a == 172 && b >= 16 && b <= 31) return true;
            return a == 127;
        } catch (NumberFormatException ignored) {
            return false;
        }
    }

    public static String extractHost(String urlOrHost) {
        String s = urlOrHost.trim();
        if (s.contains("://")) {
            try {
                URI uri = URI.create(s);
                if (uri.getHost() != null) return uri.getHost();
            } catch (IllegalArgumentException ignored) {}
        }
        int colon = s.indexOf(':');
        return colon > 0 ? s.substring(0, colon) : s;
    }

    public static String normalizeServerUrl(String raw) {
        if (raw == null) return DEFAULT_EMULATOR_SERVER;
        String s = raw.trim().replaceAll("/+$", "");
        if (s.isEmpty()) return DEFAULT_EMULATOR_SERVER;
        if (!s.startsWith("http://") && !s.startsWith("https://")) {
            if (!s.contains(":")) s = s + ":8765";
            s = "https://" + s;
        }
        return s;
    }

    public static int[] scaledDimensions(int width, int height, int maxWidth) {
        int w = Math.max(1, width);
        int h = Math.max(1, height);
        int cap = Math.max(64, maxWidth);
        if (w <= cap) return new int[] { w, h };
        int scaledH = Math.max(1, Math.round((float) h * cap / (float) w));
        return new int[] { cap, scaledH };
    }

    public static boolean isSafeExternalUrl(String url) {
        if (url == null) return false;
        String lower = url.trim().toLowerCase(Locale.ROOT);
        return lower.startsWith("https://") || lower.startsWith("http://");
    }
}
