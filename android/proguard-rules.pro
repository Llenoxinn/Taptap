# Taptap Android R8 / ProGuard keep rules (M6 release build)

# JNA & lazysodium-android native JNI bindings
-keep class com.sun.jna.** { *; }
-keep class * implements com.sun.jna.** { *; }
-keep class com.goterl.lazysodium.** { *; }
-dontwarn com.sun.jna.**
-dontwarn com.goterl.lazysodium.**

# Room entities and DAOs
-keep class io.github.llenoxinn.taptap.android.db.** { *; }

# WorkManager workers instantiated via reflection
-keep class io.github.llenoxinn.taptap.android.service.AutoRelayWorker { *; }

# BroadcastReceiver & Service components
-keep class io.github.llenoxinn.taptap.android.service.BootRelayReceiver { *; }
-keep class io.github.llenoxinn.taptap.android.service.RelayService { *; }
