package expo.modules.tokriqr

import android.net.Uri
import android.util.Base64
import com.android.installreferrer.api.InstallReferrerClient
import com.android.installreferrer.api.InstallReferrerStateListener
import com.google.android.play.core.integrity.IntegrityManagerFactory
import com.google.android.play.core.integrity.StandardIntegrityManager
import expo.modules.kotlin.Promise
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.security.MessageDigest
import java.util.concurrent.atomic.AtomicBoolean

class TokriQrVerificationModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("TokriQrVerification")

    AsyncFunction("proof") { nonce: String, project: String, _: String, promise: Promise ->
      val context = appContext.reactContext?.applicationContext
      val projectNumber = project.toLongOrNull()
      if (context == null || projectNumber == null) {
        promise.reject("UNAVAILABLE", "Play Integrity is unavailable.", null)
        return@AsyncFunction
      }
      val referrer = InstallReferrerClient.newBuilder(context).build()
      val handled = AtomicBoolean()
      referrer.startConnection(object : InstallReferrerStateListener {
        override fun onInstallReferrerSetupFinished(responseCode: Int) {
          if (!handled.compareAndSet(false, true)) return
          val details = try {
            if (responseCode == InstallReferrerClient.InstallReferrerResponse.OK) referrer.installReferrer else null
          } catch (_: Exception) {
            null
          } finally {
            referrer.endConnection()
          }
          val value = details?.installReferrer?.let {
            Uri.parse("content://tokriii/?" + it).getQueryParameter("tokri_qr")
          }
          val attribution = value?.takeIf { it.matches(Regex("[a-f0-9]{48}")) }
          val click = details?.referrerClickTimestampServerSeconds ?: 0L
          val installed = details?.installBeginTimestampServerSeconds ?: 0L
          val transcript = listOf(nonce, attribution ?: "", click.toString(), installed.toString()).joinToString("\n")
          val digest = MessageDigest.getInstance("SHA-256").digest(transcript.toByteArray(Charsets.UTF_8))
          val hash = Base64.encodeToString(digest, Base64.URL_SAFE or Base64.NO_PADDING or Base64.NO_WRAP)
          val manager = IntegrityManagerFactory.createStandard(context)
          val prepare = StandardIntegrityManager.PrepareIntegrityTokenRequest.builder()
            .setCloudProjectNumber(projectNumber).build()
          manager.prepareIntegrityToken(prepare).addOnSuccessListener { provider ->
            provider.request(StandardIntegrityManager.StandardIntegrityTokenRequest.builder().setRequestHash(hash).build())
              .addOnSuccessListener { result ->
                promise.resolve(mapOf("platform" to "android", "nonce" to nonce, "attributionToken" to attribution,
                  "clickSeconds" to click.toDouble(), "installSeconds" to installed.toDouble(), "integrityToken" to result.token()))
              }
              .addOnFailureListener { promise.reject("UNAVAILABLE", "Play Integrity is unavailable.", null) }
          }.addOnFailureListener { promise.reject("UNAVAILABLE", "Play Integrity is unavailable.", null) }
        }

        override fun onInstallReferrerServiceDisconnected() {
          if (handled.compareAndSet(false, true)) {
            referrer.endConnection()
            promise.reject("UNAVAILABLE", "Play Install Referrer is unavailable.", null)
          }
        }
      })
    }
  }
}
