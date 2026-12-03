// Appli tablette : une page web locale (dossier www, copié dans les assets à la compilation) dans une WebView.
plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

android {
    namespace = "fr.snack.board"
    compileSdk = 34
    defaultConfig {
        applicationId = "fr.snack.board"
        minSdk = 26 // Android 8 ou plus
        targetSdk = 34
        // numéro de version = numéro de compilation GitHub, pour pouvoir installer les mises à jour par-dessus
        versionCode = (System.getenv("GITHUB_RUN_NUMBER") ?: "1").toInt()
        versionName = "0.0.1." + (System.getenv("GITHUB_RUN_NUMBER") ?: "1")
    }
    // Toujours la même clé de signature : sinon une mise à jour effacerait les données de la tablette.
    // La clé n'est jamais dans le code : GitHub la dépose à la compilation depuis le secret CLE_SIGNATURE.
    signingConfigs {
        create("board") {
            storeFile = file("../cle/board.jks")
            storePassword = (System.getenv("CLE_MDP") ?: "").trim()
            keyAlias = "board"
            keyPassword = (System.getenv("CLE_MDP") ?: "").trim()
        }
    }
    buildTypes {
        release {
            isMinifyEnabled = false
            signingConfig = signingConfigs.getByName("board")
        }
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions { jvmTarget = "17" }
    lint { checkReleaseBuilds = false; abortOnError = false }
}

dependencies {
    implementation("androidx.core:core-ktx:1.13.1")
    implementation("androidx.webkit:webkit:1.11.0")
}
