# Signing the installers (Phase 11)

The "Build installers" workflow builds unsigned installers until the secrets
below exist in the repository (Settings > Secrets and variables > Actions).
Unsigned builds work, but Windows SmartScreen warns on first run and macOS
Gatekeeper blocks the app until the user allows it in System Settings.
Auto-update on macOS only works for signed and notarized builds.

## macOS (Apple Developer Program, 99 USD per year)

1. Join the Apple Developer Program as an individual.
2. In Xcode or the developer portal, create a **Developer ID Application**
   certificate, export it with its private key as a `.p12` file with a password.
3. Create an app-specific password at account.apple.com.
4. Add these secrets:

| Secret                        | Value                                                  |
| ----------------------------- | ------------------------------------------------------ |
| `MAC_CSC_LINK`                | the `.p12` file, base64 encoded (`base64 -i cert.p12`) |
| `MAC_CSC_KEY_PASSWORD`        | the `.p12` password                                    |
| `APPLE_ID`                    | the Apple ID email of the developer account            |
| `APPLE_APP_SPECIFIC_PASSWORD` | the app-specific password                              |
| `APPLE_TEAM_ID`               | the 10-character team id from the developer portal     |

electron-builder signs with the hardened runtime and notarizes when these are set.

## Windows

Certificates issued since June 2023 must live on a hardware token or in a cloud
HSM, so a plain `.pfx` file is no longer possible for new certificates. Two routes:

- **Azure Artifact Signing** (formerly Trusted Signing), about 10 USD per month.
  Identity validation is open to organizations in the US, Canada, the EU and the
  UK; individual validation has been limited by country, so check eligibility
  first. Secrets: `AZURE_TENANT_ID`, `AZURE_CLIENT_ID`, `AZURE_CLIENT_SECRET`,
  then add `win.azureSignOptions` (endpoint, account name, certificate profile)
  to `electron-builder.yml`.
- **A cloud OV certificate** from a CA that offers remote signing (for example
  Certum or SSL.com eSigner). This needs a custom `win.signtoolOptions.sign`
  hook that calls the CA's signing tool.

Legacy `.pfx` certificates still in date can use `WIN_CSC_LINK` and
`WIN_CSC_KEY_PASSWORD`.
