package io.github.mathisadvcpu.tiktokrust

import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageInstaller
import android.os.Build
import android.widget.Toast
import org.json.JSONObject
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest

/** Cherche l'APK de la dernière version GitHub et le confie à l'installateur d'Android. */
object Updater {
    class Update(val version: String, val file: File)

    private const val MAX_SIZE = 64L shl 20
    private val ASSET = Regex("""TikTokRust-Android-(\d+\.\d+\.\d+)\.apk""")

    private fun isNewer(version: String): Boolean {
        val a = version.split('.').map(String::toInt)
        val b = BuildConfig.VERSION_NAME.split('.').map(String::toInt)
        return a.zip(b).firstOrNull { (x, y) -> x != y }?.let { (x, y) -> x > y } ?: false
    }

    private fun open(url: String) = (URL(url).openConnection() as HttpURLConnection).apply {
        connectTimeout = 15_000
        readTimeout = 30_000
        setRequestProperty("User-Agent", "tiktok-rust")
        if (responseCode != 200) error("réponse $responseCode")
    }

    /** À appeler hors du fil principal. Rend null si l'app est à jour. */
    fun download(context: Context): Update? {
        val release = JSONObject(open(BuildConfig.UPDATE_URL).inputStream.bufferedReader().use { it.readText() })
        val assets = release.getJSONArray("assets")
        val (asset, version) = (0 until assets.length()).map { assets.getJSONObject(it) }.firstNotNullOfOrNull { asset ->
            ASSET.matchEntire(asset.getString("name"))?.let { asset to it.groupValues[1] }
        } ?: return null
        if (!isNewer(version)) return null

        val expected = asset.getString("digest").removePrefix("sha256:")
        val file = File(context.cacheDir, "maj.apk")
        val hash = MessageDigest.getInstance("SHA-256")
        open(asset.getString("browser_download_url")).inputStream.use { input ->
            file.outputStream().use { output ->
                val buffer = ByteArray(64 * 1024)
                var total = 0L
                while (true) {
                    val n = input.read(buffer)
                    if (n < 0) break
                    total += n
                    check(total <= MAX_SIZE) { "fichier trop gros" }
                    hash.update(buffer, 0, n)
                    output.write(buffer, 0, n)
                }
            }
        }
        if (hash.digest().joinToString("") { "%02x".format(it) } != expected) {
            file.delete()
            error("fichier altéré")
        }
        return Update(version, file)
    }

    fun install(context: Context, update: Update) {
        val installer = context.packageManager.packageInstaller
        val params = PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL)
        params.setAppPackageName(context.packageName)
        installer.openSession(installer.createSession(params)).use { session ->
            session.openWrite("apk", 0, update.file.length()).use { output ->
                update.file.inputStream().use { it.copyTo(output) }
                session.fsync(output)
            }
            val flags = PendingIntent.FLAG_UPDATE_CURRENT or if (Build.VERSION.SDK_INT >= 31) PendingIntent.FLAG_MUTABLE else 0
            val result = PendingIntent.getBroadcast(context, 0, Intent(context, InstallReceiver::class.java), flags)
            session.commit(result.intentSender)
        }
    }
}

/** Android répond ici : il demande d'abord la confirmation de l'utilisateur. */
class InstallReceiver : BroadcastReceiver() {
    @Suppress("DEPRECATION")
    override fun onReceive(context: Context, intent: Intent) {
        when (intent.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE)) {
            PackageInstaller.STATUS_PENDING_USER_ACTION ->
                intent.getParcelableExtra<Intent>(Intent.EXTRA_INTENT)?.let { context.startActivity(it.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }
            PackageInstaller.STATUS_SUCCESS, PackageInstaller.STATUS_FAILURE_ABORTED -> {}
            else -> Toast.makeText(context, "La mise à jour n'a pas pu s'installer.", Toast.LENGTH_LONG).show()
        }
    }
}
