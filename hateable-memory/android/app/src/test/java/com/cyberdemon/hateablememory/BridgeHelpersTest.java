package com.cyberdemon.hateablememory;

import static org.junit.Assert.*;
import org.junit.Test;

public class BridgeHelpersTest {

    @Test
    public void localAndLanHostsAcceptedForDevTls() {
        assertTrue(BridgeHelpers.isLocalOrLanHost("https://10.0.2.2:8765/api/chat"));
        assertTrue(BridgeHelpers.isLocalOrLanHost("https://localhost:8765"));
        assertTrue(BridgeHelpers.isLocalOrLanHost("https://127.0.0.1:8765"));
        assertTrue(BridgeHelpers.isLocalOrLanHost("https://192.168.1.42:8765"));
        assertTrue(BridgeHelpers.isLocalOrLanHost("https://172.20.10.2:8765"));
        assertTrue(BridgeHelpers.isLocalOrLanHost("https://10.12.0.5:8765"));
    }

    @Test
    public void publicHostsRejectedForDevTls() {
        assertFalse(BridgeHelpers.isLocalOrLanHost("https://example.com"));
        assertFalse(BridgeHelpers.isLocalOrLanHost("https://8.8.8.8:8765"));
        assertFalse(BridgeHelpers.isLocalOrLanHost("https://172.32.0.1:8765"));
        assertFalse(BridgeHelpers.isLocalOrLanHost(""));
        assertFalse(BridgeHelpers.isLocalOrLanHost(null));
    }

    @Test
    public void serverUrlNormalizationHandlesDefaultsAndTrailingSlashes() {
        assertEquals(BridgeHelpers.DEFAULT_EMULATOR_SERVER, BridgeHelpers.normalizeServerUrl(""));
        assertEquals(BridgeHelpers.DEFAULT_EMULATOR_SERVER, BridgeHelpers.normalizeServerUrl(null));
        assertEquals("https://192.168.1.10:8765", BridgeHelpers.normalizeServerUrl("192.168.1.10:8765/"));
        assertEquals("https://192.168.1.10:8765", BridgeHelpers.normalizeServerUrl("192.168.1.10"));
        assertEquals("https://127.0.0.1:8765", BridgeHelpers.normalizeServerUrl("127.0.0.1"));
        assertEquals("http://10.0.2.2:8766", BridgeHelpers.normalizeServerUrl("http://10.0.2.2:8766///"));
    }

    @Test
    public void scaledDimensionsPreserveAspectRatioUnderCap() {
        assertArrayEquals(new int[] { 640, 360 }, BridgeHelpers.scaledDimensions(1280, 720, 640));
        assertArrayEquals(new int[] { 480, 320 }, BridgeHelpers.scaledDimensions(480, 320, 640));
    }

    @Test
    public void externalUrlValidationAllowsHttpAndHttpsOnly() {
        assertTrue(BridgeHelpers.isSafeExternalUrl("https://www.google.com/search?q=test"));
        assertTrue(BridgeHelpers.isSafeExternalUrl("http://localhost:8766"));
        assertFalse(BridgeHelpers.isSafeExternalUrl("javascript:alert(1)"));
        assertFalse(BridgeHelpers.isSafeExternalUrl("file:///etc/passwd"));
    }
}
