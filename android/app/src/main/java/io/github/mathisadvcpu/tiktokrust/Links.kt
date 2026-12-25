package io.github.mathisadvcpu.tiktokrust

import android.net.Uri

/** Décide si un lien s'ouvre dans l'app ou dans le navigateur. Même logique que src/links.rs. */
object Links {
    private val LOGIN_HOSTS = listOf(
        "accounts.google.com", "appleid.apple.com", "facebook.com", "api.twitter.com",
        "x.com", "access.line.me", "accounts.kakao.com", "instagram.com",
    )

    private fun matches(host: String, domain: String) = host == domain || host.endsWith(".$domain")

    fun isWeb(uri: Uri) = uri.scheme == "https" || uri.scheme == "http"

    fun isTikTok(uri: Uri) = uri.scheme == "https" && matches(uri.host.orEmpty().lowercase(), "tiktok.com")

    fun opensInApp(uri: Uri): Boolean {
        if (uri.toString() == "about:blank") return true
        val path = uri.path.orEmpty()
        // tiktok.com/link/... redirige vers un site externe (liens de bio).
        if (isTikTok(uri)) return !path.startsWith("/link/")
        val host = uri.host.orEmpty().lowercase()
        return uri.scheme == "https" && LOGIN_HOSTS.any { matches(host, it) } &&
            (listOf("accounts.", "appleid.", "access.").any { host.startsWith(it) } || "oauth" in path || "login" in path)
    }
}
