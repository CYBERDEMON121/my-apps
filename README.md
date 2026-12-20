# My Apps

Collection of personal Android applications, custom launchers, audio players, utilities, and the **hateable memory** Android app.

> **Note:** The `c2-apk-builder/` directory from the original archive was intentionally excluded from this repository.

---

## Repository Structure

```text
my-apps/
├── README.md
├── cyberdemonapps/
│   ├── hackerui/             # CYBERDEMON OS launcher & subsystem (17 incremental APKs)
│   ├── frozenlauncher-abi/   # Frozen Launcher, Sri Launcher, CyberPod/Frozen Player (5 APKs)
│   ├── frozenlauncher-mila/  # Frozen Launcher & CyberPod/Frozen Player (4 APKs)
│   └── misc/                 # Standalone Android utilities (cokieee.apk)
└── hateable-memory/          # hateable memory Android source & built debug APK
    ├── README.md
    ├── hateable-memory-debug.apk
    └── android/
```

---

## App Families

### 1. CYBERDEMON OS (`cyberdemonapps/hackerui/`)

- **Package:** `dev.hackerui.launcher`
- **App Label:** `CYBERDEMON OS` (`v1.0.0`, `targetSdk 34`)
- **Stack:** Kotlin, Jetpack Compose, AndroidX DataStore, Material/CRT HUD UI

A custom Android home launcher (`MainActivity`) and cyberpunk workspace shell combining multiple built-in subsystems:
- **Boot & HUD:** Animated CRT/HUD boot sequence (`BootSequenceKt`, `CrtKt`, `HudKt`) with `CyberCoreKt` / `YinYangKt` visuals and static + live wallpaper support (`CyberWallpaperService`).
- **Security & Vault:** Pattern lockscreen (`PatternLockKt`), biometric unlock (`BiometricUnlock`), and encrypted/filtered app & file vault (`VaultPanelKt`).
- **Built-in Apps:**
  - **Browser** (`BrowserActivity`) with history and download tracking
  - **Files** (`FilesActivity`) with archive extraction/creation (`ArchiveEngine`), clipboard operations, and multi-root browsing
  - **Code** (`CodeActivity`) snippet manager
  - **Phone** (`PhoneActivity`) contacts and recent call browser
  - **VPN** (`VpnActivity`)
  - **Process Manager** (`ProcessPanelKt` + `RootShell`) & Notification Listener (`HackerNotificationListener`)
  - **OpenCode AI Agent Chat** (`AgentChatKt`, `OpenCodeRepository`)
- **Audio Subsystem (`AudioPlayerActivity`):**
  - `CYBERDEMON_OS_audio.apk` introduces the embedded player with `lava_beat.ogg`.
  - `CYBERDEMON_OS_ipod.apk` expands the built-in soundtrack to 4 Vorbis tracks (`ice_protocol.ogg`, `lava_beat.ogg`, `neon_drift.ogg`, `void_pulse.ogg`).
  - `CYBERDEMON_OS_ipod3.apk` through `CYBERDEMON_OS_ipod17.apk` add `CyberWallpaperService` live wallpaper (`res/xml/cyber_wallpaper.xml`), `PlaybackBus`/`PlaybackEngine`, and MediaStore storage track importing (`+ ADD SONG (STORAGE)`).
  - **Recommended build:** [`CYBERDEMON_OS_ipod17.apk`](cyberdemonapps/hackerui/CYBERDEMON_OS_ipod17.apk)

### 2. Frozen Launcher, Sri Launcher & CyberPod Player (`cyberdemonapps/frozenlauncher-abi/` & `cyberdemonapps/frozenlauncher-mila/`)

- **Packages:** `com.frozen.launcher` (`Frozen`), `com.sri.launcher` (`Sri`), `com.frozen.player` (`CyberPod Player`)
- **Version:** `v1.0`, `targetSdk 34`
- **Stack:** Kotlin, Jetpack Compose

A snowfall-themed custom Android launcher family and companion audio player:
- **Frozen Launcher (`FrozenLauncher.apk`, `FrozenLauncher-player-debug.apk`):**
  - Animated snowfall particle backdrop (`FrozenSceneKt`, `SnowflakeHomeScreenKt`) and looping video wallpaper (`res/raw/ge.mp4`).
  - Lock screen with clock and weather widget (`LockScreenKt`, `LockClock`, `WeatherInfo`), customizable `OrbitSlot` home shortcuts (`CustomizeAppsScreenKt`), and a quick control palette (`ControlPaletteKt`).
  - `FrozenLauncher-player-debug.apk` integrates the full audio player (`AudioPlayerActivity`, `PlaybackBus`, `PlaybackEngine`) and all 4 `.ogg` tracks (`ice_protocol.ogg`, `lava_beat.ogg`, `neon_drift.ogg`, `void_pulse.ogg`).
  - **Archive note:** In `frozenlauncher-abi/`, `FrozenLauncher.apk` and `FrozenLauncher-player-debug.apk` have truncated zip central-directory offsets (`missing 3 bytes` / overlapped components) and fail `aapt2` / `unzip -t`. Use the intact builds in [`cyberdemonapps/frozenlauncher-mila/`](cyberdemonapps/frozenlauncher-mila/) instead.
- **Sri Launcher (`SriLauncher-debug.apk`):**
  - Intact `com.sri.launcher` variant (`Sri`) in `frozenlauncher-abi/` with integrated `com.sri.launcher.audio` player.
- **CyberPod Player / Frozen Player (`CyberPodPlayer-debug.apk`, `FrozenPlayer-debug.apk`):**
  - Standalone `com.frozen.player` audio player featuring `AudioPlayerActivity`, `EqualizerActivity`, `PlaybackBus`, `PlaybackEngine`, live wallpaper shortcut, `ge.mp4`, and the 4 `.ogg` tracks.
  - All four files across `frozenlauncher-abi/` and `frozenlauncher-mila/` are byte-for-byte identical (`SHA-256` prefix `ff05511e7c33`).

### 3. Miscellaneous (`cyberdemonapps/misc/`)

- **`cokieee.apk`** (`com.cyberdemon.cookieextractor`, label `SystemUpdate`, `v2.0`, `targetSdk 34`):
  - Android WebView cookie extraction utility (`MainActivity`, `CookieService`, `BootReceiver`, `CookieExtractor`) that exports WebView cookies locally to `/sdcard/Download/cookies.json`.

### 4. hateable memory (`hateable-memory/`)

- **Package:** `com.cyberdemon.hateablememory` (`hateable memory`, `v1.0.0`, `minSdk 26`, `compileSdk 35`, `targetSdk 35`)
- **Contents:** Native Android Gradle project ([`hateable-memory/android/`](hateable-memory/android/)) and prebuilt debug APK ([`hateable-memory/hateable-memory-debug.apk`](hateable-memory/hateable-memory-debug.apk))
- **Origin:** Android client from [`CYBERDEMON121/models`](https://github.com/CYBERDEMON121/models)

An Android `WebView` + `WebViewAssetLoader` + `AndroidBridge` app bundling the offline 3D Cyber Demon Room Studio (`mu_rigged.glb`, `mu_original.glb`, `mu_enhanced.glb`, `room_props.glb`, facial expression & viseme atlases) and Ammu Chat UI, with native `PixelCopy` screen capture, `TextToSpeech` fallback, `RECORD_AUDIO` mic permissions, and local/LAN HTTPS server pairing. See [`hateable-memory/README.md`](hateable-memory/README.md) for build and pairing instructions.

---

## Complete APK Inventory

| File | Package | App Label | Version | Target SDK | Size | SHA-256 (12) | Status |
| --- | --- | --- | --- | --- | --- | --- | --- |
| [`cyberdemonapps/hackerui/CYBERDEMON_OS_audio.apk`](cyberdemonapps/hackerui/CYBERDEMON_OS_audio.apk) | `dev.hackerui.launcher` | `CYBERDEMON OS` | `1.0.0` | `34` | 12.11 MiB | `5a86d3eed274` | OK |
| [`cyberdemonapps/hackerui/CYBERDEMON_OS_ipod.apk`](cyberdemonapps/hackerui/CYBERDEMON_OS_ipod.apk) | `dev.hackerui.launcher` | `CYBERDEMON OS` | `1.0.0` | `34` | 12.79 MiB | `d787c8adb8ef` | OK |
| [`cyberdemonapps/hackerui/CYBERDEMON_OS_ipod3.apk`](cyberdemonapps/hackerui/CYBERDEMON_OS_ipod3.apk) | `dev.hackerui.launcher` | `CYBERDEMON OS` | `1.0.0` | `34` | 12.80 MiB | `0a3eff8cdc3c` | OK |
| [`cyberdemonapps/hackerui/CYBERDEMON_OS_ipod4.apk`](cyberdemonapps/hackerui/CYBERDEMON_OS_ipod4.apk) | `dev.hackerui.launcher` | `CYBERDEMON OS` | `1.0.0` | `34` | 12.80 MiB | `616ebe53e436` | OK |
| [`cyberdemonapps/hackerui/CYBERDEMON_OS_ipod5.apk`](cyberdemonapps/hackerui/CYBERDEMON_OS_ipod5.apk) | `dev.hackerui.launcher` | `CYBERDEMON OS` | `1.0.0` | `34` | 12.81 MiB | `92d8f9261a1b` | OK |
| [`cyberdemonapps/hackerui/CYBERDEMON_OS_ipod6.apk`](cyberdemonapps/hackerui/CYBERDEMON_OS_ipod6.apk) | `dev.hackerui.launcher` | `CYBERDEMON OS` | `1.0.0` | `34` | 12.81 MiB | `0ff428c562c6` | OK |
| [`cyberdemonapps/hackerui/CYBERDEMON_OS_ipod7.apk`](cyberdemonapps/hackerui/CYBERDEMON_OS_ipod7.apk) | `dev.hackerui.launcher` | `CYBERDEMON OS` | `1.0.0` | `34` | 12.81 MiB | `b02667282414` | OK |
| [`cyberdemonapps/hackerui/CYBERDEMON_OS_ipod8.apk`](cyberdemonapps/hackerui/CYBERDEMON_OS_ipod8.apk) | `dev.hackerui.launcher` | `CYBERDEMON OS` | `1.0.0` | `34` | 12.81 MiB | `9ccd4c389c93` | OK |
| [`cyberdemonapps/hackerui/CYBERDEMON_OS_ipod9.apk`](cyberdemonapps/hackerui/CYBERDEMON_OS_ipod9.apk) | `dev.hackerui.launcher` | `CYBERDEMON OS` | `1.0.0` | `34` | 12.81 MiB | `cf25efe6454d` | OK |
| [`cyberdemonapps/hackerui/CYBERDEMON_OS_ipod10.apk`](cyberdemonapps/hackerui/CYBERDEMON_OS_ipod10.apk) | `dev.hackerui.launcher` | `CYBERDEMON OS` | `1.0.0` | `34` | 12.81 MiB | `e03a38a35e65` | OK |
| [`cyberdemonapps/hackerui/CYBERDEMON_OS_ipod11.apk`](cyberdemonapps/hackerui/CYBERDEMON_OS_ipod11.apk) | `dev.hackerui.launcher` | `CYBERDEMON OS` | `1.0.0` | `34` | 12.81 MiB | `1af47978f60b` | OK |
| [`cyberdemonapps/hackerui/CYBERDEMON_OS_ipod12.apk`](cyberdemonapps/hackerui/CYBERDEMON_OS_ipod12.apk) | `dev.hackerui.launcher` | `CYBERDEMON OS` | `1.0.0` | `34` | 12.81 MiB | `34a682d018cd` | OK |
| [`cyberdemonapps/hackerui/CYBERDEMON_OS_ipod13.apk`](cyberdemonapps/hackerui/CYBERDEMON_OS_ipod13.apk) | `dev.hackerui.launcher` | `CYBERDEMON OS` | `1.0.0` | `34` | 12.81 MiB | `738da070e5ae` | OK |
| [`cyberdemonapps/hackerui/CYBERDEMON_OS_ipod14.apk`](cyberdemonapps/hackerui/CYBERDEMON_OS_ipod14.apk) | `dev.hackerui.launcher` | `CYBERDEMON OS` | `1.0.0` | `34` | 12.82 MiB | `9526f8dbfdcb` | OK |
| [`cyberdemonapps/hackerui/CYBERDEMON_OS_ipod15.apk`](cyberdemonapps/hackerui/CYBERDEMON_OS_ipod15.apk) | `dev.hackerui.launcher` | `CYBERDEMON OS` | `1.0.0` | `34` | 12.82 MiB | `6c5df4edfcdf` | OK |
| [`cyberdemonapps/hackerui/CYBERDEMON_OS_ipod16.apk`](cyberdemonapps/hackerui/CYBERDEMON_OS_ipod16.apk) | `dev.hackerui.launcher` | `CYBERDEMON OS` | `1.0.0` | `34` | 12.82 MiB | `d673bcdded99` | OK |
| [`cyberdemonapps/hackerui/CYBERDEMON_OS_ipod17.apk`](cyberdemonapps/hackerui/CYBERDEMON_OS_ipod17.apk) | `dev.hackerui.launcher` | `CYBERDEMON OS` | `1.0.0` | `34` | 12.82 MiB | `9231f0d86a60` | OK |
| [`cyberdemonapps/frozenlauncher-abi/CyberPodPlayer-debug.apk`](cyberdemonapps/frozenlauncher-abi/CyberPodPlayer-debug.apk) | `com.frozen.player` | `CyberPod Player` | `1.0` | `34` | 7.53 MiB | `ff05511e7c33` | OK (duplicate) |
| [`cyberdemonapps/frozenlauncher-abi/FrozenPlayer-debug.apk`](cyberdemonapps/frozenlauncher-abi/FrozenPlayer-debug.apk) | `com.frozen.player` | `CyberPod Player` | `1.0` | `34` | 7.53 MiB | `ff05511e7c33` | OK (duplicate) |
| [`cyberdemonapps/frozenlauncher-abi/FrozenLauncher.apk`](cyberdemonapps/frozenlauncher-abi/FrozenLauncher.apk) | — | — | — | — | 16.61 MiB | `0a78fe48ac22` | Corrupt ZIP (`missing 3 bytes`) |
| [`cyberdemonapps/frozenlauncher-abi/FrozenLauncher-player-debug.apk`](cyberdemonapps/frozenlauncher-abi/FrozenLauncher-player-debug.apk) | — | — | — | — | 16.61 MiB | `133b413f37da` | Corrupt ZIP (`missing 3 bytes`) |
| [`cyberdemonapps/frozenlauncher-abi/SriLauncher-debug.apk`](cyberdemonapps/frozenlauncher-abi/SriLauncher-debug.apk) | `com.sri.launcher` | `Sri` | `1.0` | `34` | 16.29 MiB | `c010f55cbf18` | OK |
| [`cyberdemonapps/frozenlauncher-mila/CyberPodPlayer-debug.apk`](cyberdemonapps/frozenlauncher-mila/CyberPodPlayer-debug.apk) | `com.frozen.player` | `CyberPod Player` | `1.0` | `34` | 7.53 MiB | `ff05511e7c33` | OK (duplicate) |
| [`cyberdemonapps/frozenlauncher-mila/FrozenPlayer-debug.apk`](cyberdemonapps/frozenlauncher-mila/FrozenPlayer-debug.apk) | `com.frozen.player` | `CyberPod Player` | `1.0` | `34` | 7.53 MiB | `ff05511e7c33` | OK (duplicate) |
| [`cyberdemonapps/frozenlauncher-mila/FrozenLauncher.apk`](cyberdemonapps/frozenlauncher-mila/FrozenLauncher.apk) | `com.frozen.launcher` | `Frozen` | `1.0` | `34` | 16.61 MiB | `57d1a07472f8` | OK |
| [`cyberdemonapps/frozenlauncher-mila/FrozenLauncher-player-debug.apk`](cyberdemonapps/frozenlauncher-mila/FrozenLauncher-player-debug.apk) | `com.frozen.launcher` | `Frozen` | `1.0` | `34` | 16.61 MiB | `e2b940a2fc6c` | OK |
| [`cyberdemonapps/misc/cokieee.apk`](cyberdemonapps/misc/cokieee.apk) | `com.cyberdemon.cookieextractor` | `SystemUpdate` | `2.0` | `34` | 0.02 MiB | `4dc384f55351` | OK |
| [`hateable-memory/hateable-memory-debug.apk`](hateable-memory/hateable-memory-debug.apk) | `com.cyberdemon.hateablememory` | `hateable memory` | `1.0.0` | `35` | 71.27 MiB | `d70a8766a5ea` | OK |

---

## Quick Install via ADB

```bash
adb install -r cyberdemonapps/hackerui/CYBERDEMON_OS_ipod17.apk
adb install -r cyberdemonapps/frozenlauncher-mila/FrozenLauncher-player-debug.apk
adb install -r cyberdemonapps/frozenlauncher-abi/SriLauncher-debug.apk
adb install -r cyberdemonapps/frozenlauncher-mila/CyberPodPlayer-debug.apk
adb install -r hateable-memory/hateable-memory-debug.apk
```
