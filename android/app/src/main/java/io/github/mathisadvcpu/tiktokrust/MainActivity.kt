package io.github.mathisadvcpu.tiktokrust

import android.annotation.SuppressLint
import android.app.Activity
import android.app.AlertDialog
import android.content.ActivityNotFoundException
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.Color
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.net.ConnectivityManager
import android.net.Network
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Message
import android.text.SpannableStringBuilder
import android.text.Spanned
import android.text.style.StyleSpan
import android.view.Gravity
import android.view.View
import android.view.ViewGroup.LayoutParams.MATCH_PARENT
import android.view.ViewGroup.LayoutParams.WRAP_CONTENT
import android.view.WindowInsets
import android.view.WindowInsetsController
import android.view.WindowManager
import android.view.inputmethod.EditorInfo
import android.webkit.CookieManager
import android.webkit.RenderProcessGoneDetail
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Button
import android.widget.EditText
import android.widget.FrameLayout
import android.widget.ImageButton
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.Switch
import android.widget.TextView
import android.widget.Toast
import kotlin.concurrent.thread

private const val HOME = "https://www.tiktok.com/foryou"
private const val BAR = 52
private const val PICK_FILE = 1
private const val CHECK_EVERY = 6 * 3600 * 1000L

class MainActivity : Activity() {
    private val prefs by lazy { getSharedPreferences("reglages", MODE_PRIVATE) }
    private lateinit var root: FrameLayout
    private lateinit var web: WebView
    private lateinit var gear: ImageButton
    private lateinit var offline: View
    private lateinit var bar: LinearLayout
    private var pageScript = ""

    private var popup: WebView? = null
    private var fullscreen: View? = null
    private var fullscreenDone: WebChromeClient.CustomViewCallback? = null
    private var fileCallback: ValueCallback<Array<Uri>>? = null
    private var failed = false
    private var update: Updater.Update? = null
    private var checking = false
    private var lastCheck = 0L

    private fun option(name: String, default: Boolean) = prefs.getBoolean(name, default)
    private fun dp(value: Int) = (value * resources.displayMetrics.density).toInt()

    override fun onCreate(state: Bundle?) {
        super.onCreate(state)
        // Seulement pour les versions d'essai, compilées avec -PupdateUrl=http://...
        if (BuildConfig.UPDATE_URL.startsWith("http://")) WebView.setWebContentsDebuggingEnabled(true)
        root = FrameLayout(this).apply { setBackgroundColor(Color.BLACK) }
        web = createWebView()
        pageScript = assets.open("phone.js").bufferedReader().use { it.readText() }
        bar = buildBar()
        offline = buildOffline()
        gear = ImageButton(this).apply {
            setImageResource(R.drawable.settings)
            background = GradientDrawable().apply { shape = GradientDrawable.OVAL; setColor(0x66000000) }
            contentDescription = "Réglages de l'app"
            alpha = 0.75f
            setOnClickListener { showSettings() }
        }
        root.addView(web, FrameLayout.LayoutParams(MATCH_PARENT, MATCH_PARENT).apply { bottomMargin = dp(BAR) })
        root.addView(offline, FrameLayout.LayoutParams(MATCH_PARENT, MATCH_PARENT).apply { bottomMargin = dp(BAR) })
        root.addView(bar, FrameLayout.LayoutParams(MATCH_PARENT, dp(BAR), Gravity.BOTTOM))
        root.addView(gear, FrameLayout.LayoutParams(dp(40), dp(40), Gravity.START or Gravity.TOP).apply { setMargins(dp(8), dp(8), 0, 0) })
        setContentView(root)
        fitScreen()
        applyScreenOn()
        web.loadUrl(linkOf(intent) ?: HOME)

        getSystemService(ConnectivityManager::class.java).registerDefaultNetworkCallback(network)
        showNewsOnce()
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        linkOf(intent)?.let(web::loadUrl)
    }

    /** Lien TikTok ouvert depuis une autre app. Rien d'autre n'est accepté. */
    private fun linkOf(intent: Intent?) = intent?.takeIf { it.action == Intent.ACTION_VIEW }?.data
        ?.takeIf { Links.isTikTok(it) && Links.opensInApp(it) }?.toString()

    // Écran ---------------------------------------------------------------------------------

    /** La page reste entre la barre d'état et celle de navigation, et au-dessus du clavier. */
    @Suppress("DEPRECATION")
    private fun fitScreen() {
        root.setOnApplyWindowInsetsListener { view, insets ->
            if (fullscreen != null) view.setPadding(0, 0, 0, 0)
            else if (Build.VERSION.SDK_INT >= 30) {
                val i = insets.getInsets(WindowInsets.Type.systemBars() or WindowInsets.Type.displayCutout() or WindowInsets.Type.ime())
                view.setPadding(i.left, i.top, i.right, i.bottom)
                showBar(!insets.isVisible(WindowInsets.Type.ime()))
            } else view.setPadding(insets.systemWindowInsetLeft, insets.systemWindowInsetTop, insets.systemWindowInsetRight, insets.systemWindowInsetBottom)
            if (Build.VERSION.SDK_INT >= 30) WindowInsets.CONSUMED else insets.consumeSystemWindowInsets()
        }
        if (Build.VERSION.SDK_INT < 35) {
            window.statusBarColor = Color.BLACK
            window.navigationBarColor = Color.BLACK
        }
    }

    private fun applyScreenOn() {
        val flag = WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON
        if (option("ecran", true)) window.addFlags(flag) else window.clearFlags(flag)
    }

    @Suppress("DEPRECATION")
    private fun setFullscreen(view: View?) {
        fullscreen?.let(root::removeView)
        fullscreen = view
        view?.let { root.addView(it, FrameLayout.LayoutParams(MATCH_PARENT, MATCH_PARENT)) }
        if (Build.VERSION.SDK_INT >= 30) window.insetsController?.run {
            systemBarsBehavior = WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
            if (view != null) hide(WindowInsets.Type.systemBars()) else show(WindowInsets.Type.systemBars())
        } else root.systemUiVisibility = if (view == null) 0 else
            View.SYSTEM_UI_FLAG_FULLSCREEN or View.SYSTEM_UI_FLAG_HIDE_NAVIGATION or View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
        root.requestApplyInsets()
    }

    // Page ----------------------------------------------------------------------------------

    @SuppressLint("SetJavaScriptEnabled")
    private fun createWebView() = WebView(this).apply {
        setBackgroundColor(Color.BLACK)
        overScrollMode = View.OVER_SCROLL_NEVER
        settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            mediaPlaybackRequiresUserGesture = false
            javaScriptCanOpenWindowsAutomatically = true
            setSupportMultipleWindows(true)
            allowFileAccess = false
            allowContentAccess = false
            mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
            // La mise en page de TikTok casse avec une taille de texte système agrandie.
            textZoom = 100
            userAgentString = fullSiteAgent(userAgentString)
            useWideViewPort = true
            loadWithOverviewMode = true
            // Utile sur les messages, affichés en plus petit.
            builtInZoomControls = true
            displayZoomControls = false
        }
        CookieManager.getInstance().setAcceptThirdPartyCookies(this, true)
        webViewClient = Client()
        webChromeClient = Chrome()
    }

    /** Un navigateur d'ordinateur, pour recevoir le site complet. */
    private fun fullSiteAgent(agent: String): String {
        val chrome = Regex("""Chrome/\d+""").find(agent)?.value ?: "Chrome/140"
        return "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) $chrome.0.0.0 Safari/537.36"
    }

    // Barre du bas ---------------------------------------------------------------------------

    private class Tab(val icon: Int, val name: String, val matches: (String) -> Boolean, val open: () -> Unit)

    private val tabs = listOf(
        Tab(R.drawable.home, "Accueil", { it == "/" || it.startsWith("/foryou") || it == "/fr/" }) { go("foryou", "/foryou") },
        Tab(R.drawable.explore, "Explorer", { it.startsWith("/explore") }) { go("explore", "/explore") },
        Tab(R.drawable.search, "Recherche", { it.startsWith("/search") }) { askSearch() },
        Tab(R.drawable.messages, "Messages", { it.startsWith("/messages") }) { web.loadUrl("https://www.tiktok.com/messages") },
        Tab(R.drawable.profile, "Profil", { false }) { go("profile", "/login") },
    )

    private fun go(name: String, path: String) =
        web.evaluateJavascript("window.ttrGo ? ttrGo('$name', '$path') : (location.href = '$path')", null)

    private fun buildBar() = LinearLayout(this).apply {
        setBackgroundColor(Color.BLACK)
        for (tab in tabs) addView(ImageButton(context).apply {
            setImageResource(tab.icon)
            background = null
            contentDescription = tab.name
            setOnClickListener { tab.open() }
        }, LinearLayout.LayoutParams(0, MATCH_PARENT, 1f))
    }

    private fun highlight(url: String) {
        val path = Uri.parse(url).path.orEmpty().ifEmpty { "/" }
        tabs.forEachIndexed { i, tab -> bar.getChildAt(i).alpha = if (tab.matches(path)) 1f else 0.6f }
    }

    /** La barre laisse sa place au clavier. */
    private fun showBar(show: Boolean) {
        if ((bar.visibility == View.VISIBLE) == show) return
        bar.visibility = if (show) View.VISIBLE else View.GONE
        (web.layoutParams as FrameLayout.LayoutParams).bottomMargin = if (show) dp(BAR) else 0
        web.requestLayout()
    }

    private fun askSearch() {
        val input = EditText(this).apply {
            hint = "Vidéo, compte, son…"
            isSingleLine = true
            imeOptions = EditorInfo.IME_ACTION_SEARCH
        }
        val frame = FrameLayout(this).apply { setPadding(dp(20), dp(8), dp(20), 0); addView(input) }
        lateinit var dialog: AlertDialog
        fun search() {
            val text = input.text.toString().trim()
            if (text.isEmpty()) return
            dialog.dismiss()
            web.loadUrl(Uri.parse("https://www.tiktok.com/search").buildUpon().appendQueryParameter("q", text).build().toString())
        }
        dialog = AlertDialog.Builder(this).setTitle("Rechercher").setView(frame)
            .setPositiveButton("Rechercher") { _, _ -> search() }.setNegativeButton("Annuler", null).create()
        input.setOnEditorActionListener { _, _, _ -> search(); true }
        dialog.window?.setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_STATE_ALWAYS_VISIBLE)
        dialog.show()
        input.requestFocus()
    }

    // Liens ----------------------------------------------------------------------------------

    private fun openOutside(uri: Uri) {
        try {
            startActivity(Intent(Intent.ACTION_VIEW, uri).addCategory(Intent.CATEGORY_BROWSABLE))
        } catch (_: ActivityNotFoundException) {
            Toast.makeText(this, "Aucune app ne peut ouvrir ce lien.", Toast.LENGTH_SHORT).show()
        }
    }

    private fun closePopup() {
        popup?.let { root.removeView(it); it.destroy() }
        popup = null
    }

    private inner class Client : WebViewClient() {
        override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
            val uri = request.url
            if (!request.isForMainFrame || Links.opensInApp(uri)) return false
            // Les liens snssdk:// et intent:// cherchent à lancer l'app officielle : on reste ici.
            if (Links.isWeb(uri) && (request.hasGesture() || view === popup)) openOutside(uri)
            if (view === popup) view.post(::closePopup)
            return true
        }

        override fun onPageStarted(view: WebView, url: String, icon: Bitmap?) {
            if (view === web) failed = false
        }

        override fun doUpdateVisitedHistory(view: WebView, url: String, isReload: Boolean) {
            if (view === web) highlight(url)
        }

        override fun onPageCommitVisible(view: WebView, url: String) {
            if (view !== web) return
            view.evaluateJavascript(pageScript, null)
            if (!failed) offline.visibility = View.GONE
        }

        override fun onPageFinished(view: WebView, url: String) {
            if (view === web) view.evaluateJavascript(pageScript, null)
        }

        override fun onReceivedError(view: WebView, request: WebResourceRequest, error: WebResourceError) {
            if (view !== web || !request.isForMainFrame) return
            failed = true
            offline.visibility = View.VISIBLE
        }

        /** La page a planté ou Android a repris sa mémoire : on repart sans fermer l'app. */
        override fun onRenderProcessGone(view: WebView, detail: RenderProcessGoneDetail): Boolean {
            if (view === popup) closePopup() else recreate()
            return true
        }
    }

    private inner class Chrome : WebChromeClient() {
        override fun onShowCustomView(view: View, callback: CustomViewCallback) {
            fullscreenDone = callback
            setFullscreen(view)
        }

        override fun onHideCustomView() {
            setFullscreen(null)
            fullscreenDone = null
        }

        override fun onCreateWindow(view: WebView, isDialog: Boolean, isUserGesture: Boolean, result: Message): Boolean {
            if (!isUserGesture) return false
            closePopup()
            val window = createWebView()
            popup = window
            root.addView(window, FrameLayout.LayoutParams(MATCH_PARENT, MATCH_PARENT))
            (result.obj as WebView.WebViewTransport).webView = window
            result.sendToTarget()
            return true
        }

        override fun onCloseWindow(window: WebView) {
            if (window === popup) closePopup()
        }

        @Suppress("DEPRECATION")
        override fun onShowFileChooser(view: WebView, callback: ValueCallback<Array<Uri>>, params: FileChooserParams): Boolean {
            fileCallback?.onReceiveValue(null)
            fileCallback = callback
            return try {
                startActivityForResult(params.createIntent(), PICK_FILE)
                true
            } catch (_: ActivityNotFoundException) {
                fileCallback = null
                false
            }
        }
    }

    @Deprecated("Suffit pour un seul choix de fichier.")
    override fun onActivityResult(request: Int, result: Int, data: Intent?) {
        if (request != PICK_FILE) return
        fileCallback?.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(result, data))
        fileCallback = null
    }

    @Deprecated("Le geste prédictif est désactivé dans le manifeste.")
    override fun onBackPressed() {
        val window = popup
        when {
            fullscreen != null -> fullscreenDone?.onCustomViewHidden()
            window != null -> if (window.canGoBack()) window.goBack() else closePopup()
            else -> web.evaluateJavascript("!!(window.ttrBack && ttrBack())") { closed ->
                if (closed != "true") if (web.canGoBack()) web.goBack() else moveTaskToBack(true)
            }
        }
    }

    // Réseau --------------------------------------------------------------------------------

    private val network = object : ConnectivityManager.NetworkCallback() {
        override fun onAvailable(network: Network) = runOnUiThread { if (failed) web.postDelayed({ if (failed) web.reload() }, 800) }
    }

    private fun buildOffline() = LinearLayout(this).apply {
        orientation = LinearLayout.VERTICAL
        gravity = Gravity.CENTER
        setBackgroundColor(Color.BLACK)
        isClickable = true
        visibility = View.GONE
        addView(label("TikTok ne répond pas", 20f).centered())
        addView(label("La page reviendra toute seule avec la connexion.", 14f, 0xB3FFFFFF.toInt()).centered())
        addView(button("Réessayer") { web.reload() }, LinearLayout.LayoutParams(WRAP_CONTENT, WRAP_CONTENT).apply { topMargin = dp(16) })
    }

    override fun onPause() {
        super.onPause()
        web.onPause()
        CookieManager.getInstance().flush()
    }

    override fun onResume() {
        super.onResume()
        web.onResume()
        if (option("maj", true) && System.currentTimeMillis() - lastCheck > CHECK_EVERY) checkUpdate(false)
    }

    override fun onDestroy() {
        getSystemService(ConnectivityManager::class.java).unregisterNetworkCallback(network)
        closePopup()
        root.removeAllViews()
        web.destroy()
        super.onDestroy()
    }

    // Mise à jour ---------------------------------------------------------------------------

    private fun checkUpdate(asked: Boolean) {
        update?.let { return offerUpdate(it) }
        if (checking) return
        checking = true
        if (asked) toast("Recherche en cours…")
        thread {
            val result = runCatching { Updater.download(applicationContext) }
            runOnUiThread {
                checking = false
                if (result.isSuccess) lastCheck = System.currentTimeMillis()
                if (isDestroyed) return@runOnUiThread
                val found = result.getOrNull()
                update = found
                if (found != null) offerUpdate(found)
                else if (asked) toast(if (result.isSuccess) "Tu as la dernière version." else "Recherche impossible pour le moment.")
            }
        }
    }

    private fun offerUpdate(found: Updater.Update) {
        AlertDialog.Builder(this).setTitle("Version ${found.version} prête")
            .setMessage("Elle est téléchargée et vérifiée. Android va te demander de confirmer l'installation.")
            .setPositiveButton("Installer") { _, _ ->
                thread {
                    if (runCatching { Updater.install(applicationContext, found) }.isFailure)
                        runOnUiThread { toast("La mise à jour n'a pas pu s'installer.") }
                }
            }
            .setNegativeButton("Plus tard", null).show()
    }

    // Réglages et nouveautés ----------------------------------------------------------------

    private fun toast(text: String) = Toast.makeText(this, text, Toast.LENGTH_SHORT).show()

    private fun label(text: CharSequence, size: Float, color: Int = Color.WHITE) = TextView(this).apply {
        this.text = text
        textSize = size
        setTextColor(color)
        setPadding(0, dp(4), 0, dp(4))
    }

    private fun TextView.centered() = apply { gravity = Gravity.CENTER }

    private fun button(text: String, action: () -> Unit) = Button(this).apply {
        this.text = text
        isAllCaps = false
        setOnClickListener { action() }
    }

    private fun toggle(name: String, default: Boolean, title: String, detail: String, changed: (Boolean) -> Unit) = LinearLayout(this).apply {
        orientation = LinearLayout.VERTICAL
        setPadding(0, dp(8), 0, dp(8))
        addView(Switch(context).apply {
            text = title
            textSize = 16f
            isChecked = option(name, default)
            setOnCheckedChangeListener { _, on ->
                prefs.edit().putBoolean(name, on).apply()
                changed(on)
            }
        }, LinearLayout.LayoutParams(MATCH_PARENT, WRAP_CONTENT))
        addView(label(detail, 13f, 0xB3FFFFFF.toInt()).apply { setPadding(0, 0, dp(56), 0) })
    }

    private fun showSettings() {
        lateinit var dialog: AlertDialog
        val content = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(24), dp(8), dp(24), dp(8))
            addView(toggle("ecran", true, "Garder l'écran allumé", "Tant que l'app est ouverte.") { applyScreenOn() })
            addView(toggle("maj", true, "Mises à jour automatiques", "Recherche au démarrage. Tu confirmes toujours l'installation.") {})
            addView(button("Rechercher une mise à jour") { checkUpdate(true) })
            addView(button("Recharger la page") { dialog.dismiss(); web.reload() })
            addView(button("Vider le cache") { web.clearCache(true); toast("Cache vidé. Tu restes connecté.") })
            addView(button("Voir les nouveautés") { dialog.dismiss(); showNews() })
            addView(label("Version ${BuildConfig.VERSION_NAME}. Projet personnel, sans lien avec TikTok.", 12f, 0x99FFFFFF.toInt()))
        }
        dialog = AlertDialog.Builder(this).setTitle("Réglages").setView(ScrollView(this).apply { addView(content) })
            .setPositiveButton("Fermer", null).show()
    }

    private fun showNewsOnce() {
        if (prefs.getString("version", null) == BuildConfig.VERSION_NAME) return
        showNews()
    }

    private fun showNews() {
        val text = SpannableStringBuilder()
        val line = Regex("""- \*\*(.+?)\*\* : (.+)""")
        assets.open("nouveautes.md").bufferedReader().useLines { lines ->
            lines.mapNotNull(line::matchEntire).forEach {
                val (title, detail) = it.destructured
                if (text.isNotEmpty()) text.append("\n\n")
                text.append(title, StyleSpan(Typeface.BOLD), Spanned.SPAN_EXCLUSIVE_EXCLUSIVE)
                text.append("\n").append(detail.replaceFirstChar(Char::uppercase))
            }
        }
        AlertDialog.Builder(this).setTitle("Quoi de neuf dans la ${BuildConfig.VERSION_NAME}").setMessage(text)
            .setPositiveButton("C'est parti", null)
            .setOnDismissListener { prefs.edit().putString("version", BuildConfig.VERSION_NAME).apply() }.show()
    }
}
