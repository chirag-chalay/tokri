import CryptoKit
import DeviceCheck
import ExpoModulesCore
import StoreKit

private struct VerificationUnavailable: Error {}

public class TokriQrVerificationModule: Module {
  public func definition() -> ModuleDefinition {
    Name("TokriQrVerification")

    AsyncFunction("proof") { (nonce: String, _: String, code: String) async throws -> [String: String] in
      guard #available(iOS 18.4, *), DCAppAttestService.shared.isSupported,
            DCDevice.current.isSupported, let verificationId = AppStore.deviceVerificationID else {
        throw VerificationUnavailable()
      }
      let result = try await AppTransaction.shared
      guard case .verified(let transaction) = result else { throw VerificationUnavailable() }
      let deviceId = verificationId.uuidString.lowercased()
      let binding = transaction.deviceVerificationNonce.uuidString.lowercased() + deviceId
      guard Data(SHA384.hash(data: Data(binding.utf8))) == transaction.deviceVerification else {
        throw VerificationUnavailable()
      }
      let token = try await DCDevice.current.generateToken().base64EncodedString()
      let jws = result.jwsRepresentation
      let transcript = [nonce, code, deviceId, jws, token].joined(separator: "\n")
      let key = try await DCAppAttestService.shared.generateKey()
      let attestation = try await DCAppAttestService.shared.attestKey(key, clientDataHash: Data(SHA256.hash(data: Data(transcript.utf8))))
      var response = [
        "platform": "ios", "nonce": nonce, "attestation": attestation.base64EncodedString(),
        "keyId": key, "appTransaction": jws, "deviceToken": token, "deviceVerificationId": deviceId,
      ]
      if !code.isEmpty { response["attributionToken"] = code }
      return response
    }
  }
}
