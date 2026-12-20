# hateable memory (Android App)

Native Android application for **hateable memory** — the **3D Cyber Demon Room Studio + Ammu Voice & Chat Platform**, sourced from [`CYBERDEMON121/models`](https://github.com/CYBERDEMON121/models).

## Package Details

- **Application ID:** `com.cyberdemon.hateablememory`
- **App Name:** `hateable memory`
- **Version:** `1.0.0` (`versionCode` `1`)
- **SDK:** `minSdk` `26`, `compileSdk` `35`, `targetSdk` `35`
- **Prebuilt APK:** [`hateable-memory-debug.apk`](hateable-memory-debug.apk) (71.27 MiB, SHA-256 prefix `d70a8766a5ea`)

## What's Inside `android/`

- `app/src/main/java/com/cyberdemon/hateablememory/MainActivity.java`: Hardware-accelerated `WebView` + `WebViewAssetLoader` (`https://appassets.androidplatform.net/assets/public/`) hosting the offline 3D room/avatar studio, `AndroidBridge` JS interface, `PixelCopy` screen capture, `TextToSpeech` fallback, and `RECORD_AUDIO` permission handling.
- `app/src/main/java/com/cyberdemon/hateablememory/BridgeHelpers.java`: Local/LAN host validation (`isLocalOrLanHost`), server URL normalization, image scaling, and external URL safety checks.
- `app/src/test/java/com/cyberdemon/hateablememory/BridgeHelpersTest.java`: JUnit 4 unit tests covering TLS host validation, URL normalization, scaling, and external link filtering.
- `app/src/main/assets/public/`: Bundled web studio UI (`index.html`, `style.css`, `viewer.js`, `chat.js`, `manifest.webmanifest`) and 3D/texture assets (`mu_rigged.glb`, `mu_original.glb`, `mu_enhanced.glb`, `room_props.glb`, `face_atlas.png`, `face_uv_map.bin`, `mouth_atlas.png`, `hun.jpg`, `room_bg.jpg`, `icon.svg`).

## Install Prebuilt APK

```bash
adb install -r hateable-memory-debug.apk
```

## Build & Test from Source

Prerequisites:
- Java 21 JDK
- Android SDK (`platforms;android-35` and `build-tools;35.0.0`)
- Gradle 8.11.1+

Create `android/local.properties` pointing to your Android SDK, then run:

```bash
cd android
gradle testDebugUnitTest --no-daemon
gradle assembleDebug --no-daemon
```

The built APK outputs to `android/app/build/outputs/apk/debug/app-debug.apk`.

## Pairing with Backend Server

The 3D studio runs offline out of the box from bundled assets. To connect Ammu Chat, STT, and TTS to a self-hosted backend (from [`CYBERDEMON121/models`](https://github.com/CYBERDEMON121/models)), tap the server selector (`🌐`) in the Chat header and enter your LAN HTTPS URL (defaults to `https://10.0.2.2:8765` on the Android Emulator or `https://127.0.0.1:8765` on Termux).
