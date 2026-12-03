package fr.snack.board

import android.annotation.SuppressLint
import android.app.Activity
import android.app.AlarmManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.os.Bundle
import android.os.SystemClock
import android.provider.Settings
import android.view.WindowManager
import android.webkit.JavascriptInterface
import android.webkit.RenderProcessGoneDetail
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import androidx.webkit.WebViewAssetLoader
import kotlin.system.exitProcess

// Écran unique de l'appli : affiche le board (fichiers www livrés dans l'appli, donc aucun besoin d'internet).
class MainActivity : Activity() {

    private lateinit var web: WebView

    // Adresse locale servie depuis les fichiers de l'appli (garde les données d'une version à l'autre).
    private val adresse = "https://appassets.androidplatform.net/assets/www/index.html?mode=tablette"

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        relancerSiPlantage()
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON) // écran toujours allumé
        pleinEcran()

        val chargeur = WebViewAssetLoader.Builder()
            .addPathHandler("/assets/", WebViewAssetLoader.AssetsPathHandler(this))
            .build()

        web = WebView(this)
        web.settings.javaScriptEnabled = true
        web.settings.domStorageEnabled = true // stockage local = données de la journée
        web.settings.mediaPlaybackRequiresUserGesture = false
        web.addJavascriptInterface(Pont(), "AndroidBoard")
        web.webViewClient = object : WebViewClient() {
            override fun shouldInterceptRequest(view: WebView, req: WebResourceRequest): WebResourceResponse? =
                chargeur.shouldInterceptRequest(req.url)

            // Si le moteur de la page plante, on recrée l'écran au lieu de fermer l'appli.
            override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
                recreate()
                return true
            }
        }
        setContentView(web)
        web.loadUrl(adresse)
    }

    override fun onResume() {
        super.onResume()
        pleinEcran()
    }

    override fun onWindowFocusChanged(hasFocus: Boolean) {
        super.onWindowFocusChanged(hasFocus)
        if (hasFocus) pleinEcran()
    }

    // Le bouton retour ne quitte jamais l'appli.
    @Deprecated("Bouton retour désactivé volontairement")
    override fun onBackPressed() { /* rien */ }

    private fun pleinEcran() {
        WindowCompat.setDecorFitsSystemWindows(window, false)
        WindowInsetsControllerCompat(window, window.decorView).apply {
            hide(WindowInsetsCompat.Type.systemBars())
            systemBarsBehavior = WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
        }
    }

    // En cas de plantage : relance automatique 1 seconde plus tard, retour sur l'écran du jour.
    private fun relancerSiPlantage() {
        val contexte = applicationContext
        Thread.setDefaultUncaughtExceptionHandler { _, _ ->
            val intent = Intent(contexte, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            val pi = PendingIntent.getActivity(contexte, 0, intent, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_CANCEL_CURRENT)
            val alarme = contexte.getSystemService(Context.ALARM_SERVICE) as AlarmManager
            alarme.set(AlarmManager.ELAPSED_REALTIME, SystemClock.elapsedRealtime() + 1000, pi)
            exitProcess(2)
        }
    }

    // Fonctions appelables depuis la page (mode gérant uniquement).
    inner class Pont {
        @JavascriptInterface
        fun ouvrirReglages() {
            runOnUiThread { startActivity(Intent(Settings.ACTION_SETTINGS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }
        }
    }
}
