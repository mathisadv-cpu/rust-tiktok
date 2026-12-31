import java.util.Properties

plugins { id("com.android.application") }

// Clé de publication, hors du dépôt : local.properties contient « signature=<fichier .properties> ».
// Sans elle, l'APK est signé avec la clé de debug et ne peut pas remplacer une version publiée.
fun read(file: File) = Properties().apply { if (file.exists()) file.inputStream().use { load(it) } }
val signature = read(rootProject.file("local.properties")).getProperty("signature")?.let { read(File(it)) }

// Pour essayer la mise à jour : -PupdateUrl=http://127.0.0.1:9444/latest -PappVersion=1.0.0
val updateUrl = (findProperty("updateUrl") as String?) ?: "https://api.github.com/repos/mathisadv-cpu/rust-tiktok/releases/latest"
val appVersion = (findProperty("appVersion") as String?) ?: "1.8.0"

android {
    namespace = "io.github.mathisadvcpu.tiktokrust"
    compileSdk = 36
    defaultConfig {
        applicationId = "io.github.mathisadvcpu.tiktokrust"
        minSdk = 26
        targetSdk = 36
        versionName = appVersion
        versionCode = appVersion.split(".").fold(0) { total, part -> total * 100 + part.toInt() }
        buildConfigField("String", "UPDATE_URL", "\"$updateUrl\"")
        manifestPlaceholders["cleartext"] = updateUrl.startsWith("http://").toString()
    }
    signingConfigs {
        if (signature != null) create("publication") {
            storeFile = File(signature.getProperty("storeFile"))
            storePassword = signature.getProperty("password")
            keyAlias = "tiktok-rust"
            keyPassword = signature.getProperty("password")
        }
    }
    buildTypes {
        release {
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"))
            signingConfig = signingConfigs.getByName(if (signature != null) "publication" else "debug")
        }
    }
    dependenciesInfo { includeInApk = false }
    buildFeatures { buildConfig = true }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
}
