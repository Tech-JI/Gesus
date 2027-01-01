plugins {
    id("com.android.application") version "9.2.1"
}

val shellAssets = layout.buildDirectory.dir("generated/shell")
val bundleShell by tasks.registering(Exec::class) {
    inputs.files("build.mjs", "package-lock.json", "web", "../desktop/src", "../desktop/public", "../desktop/tools",
        "../desktop/vite.config.ts", "../desktop/package-lock.json", "../crates/desktop/src/addons", "../crates/desktop/src/student_sync")
    outputs.dir(shellAssets)
    commandLine("node", "build.mjs")
}

android {
    namespace = "org.techji.gesus"
    compileSdk = 36
    defaultConfig {
        applicationId = "org.techji.gesus"
        minSdk = 26
        targetSdk = 36
        // The current WebView APK is ABI-neutral. Keep future JNI libraries
        // to the two phone ABIs in this same APK, without ABI splits.
        ndk { abiFilters += listOf("arm64-v8a", "armeabi-v7a") }
        versionCode = providers.gradleProperty("APP_VERSION_CODE").orNull?.toInt() ?: 1
        versionName = providers.gradleProperty("APP_VERSION_NAME").orNull ?: "0.1.0-dev"
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    sourceSets["main"].assets.directories.add(shellAssets.get().asFile.path)
    buildTypes {
        release {
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"))
        }
        // Installable size-optimized test build. Never sign release with this key.
        create("preview") {
            initWith(getByName("release"))
            signingConfig = signingConfigs.getByName("debug")
            applicationIdSuffix = ".preview"
            versionNameSuffix = "-preview"
        }
    }
}

tasks.named("preBuild").configure { dependsOn(bundleShell) }
tasks.register("checkApkSize") {
    group = "verification"
    dependsOn("assembleRelease")
    val directory = layout.buildDirectory.dir("outputs/apk/release")
    doLast {
        val apk = directory.get().asFile.listFiles().orEmpty().single { it.extension == "apk" }
        val bytes = apk.length()
        check(bytes in 1..(1536L * 1024)) { "Release APK exceeds 1.5 MiB ($bytes bytes)" }
        logger.lifecycle("Release APK: $bytes bytes (limit 1.5 MiB)")
    }
}
dependencies { testImplementation("junit:junit:4.13.2") }
