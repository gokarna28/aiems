# AI Provider Configuration

AIEMS stores AI provider settings and credentials on the server. Credentials are
never sent to the browser and never written to the general platform settings
table.

## 1. Generate a Gemini API key

1. Open Google AI Studio: <https://aistudio.google.com/apikey>.
2. Sign in and select or create a Google Cloud project.
3. Click **Create API key** and copy the key.
4. Keep the key private. Do not put it in `NEXT_PUBLIC_*` variables, frontend
   code, WooCommerce plugin code, or any git-tracked file.

## 2. Configure encryption

AIEMS encrypts AI API keys with AES-256-GCM using a dedicated server-side key.
Generate a 32-byte key (64 hex characters):

```bash
openssl rand -hex 32
```

Add the result to `.env` on the API server:

```bash
AI_CREDENTIALS_ENCRYPTION_KEY="<64 hex characters>"
```

Rules:

- Use a different key from `CREDENTIALS_ENCRYPTION_KEY` (store webhook secrets).
- Keep the key on the server only.
- Never commit the real value. `.env.example` only documents the variable.
- If the key is missing or invalid, the admin page still loads and shows a
  warning. Saving, testing, or using credentials fails safely with a
  configuration error.
- Changing this key makes existing stored AI credentials unreadable. Remove or
  replace the API key after a key rotation.

Optional: set `GEMINI_DEFAULT_MODEL` to choose the default model for a new
configuration. If empty, AIEMS uses `gemini-3.8-flash`.

## 3. Configure Gemini in AIEMS

1. Sign in to the Admin Dashboard with an account that has `settings:manage`
   permission (`super_admin` only by default).
2. Open **Platform settings → AI configuration** (`/admin/settings/ai`).
3. Select **Google Gemini**.
4. Paste the API key and click **Save API key**. The key is encrypted on the
   server. The page shows only a mask and whether a key is configured.
5. Set the model ID, or click **Load models** to list models that support
   `generateContent` with the saved key.
6. Click **Save configuration**.
7. Click **Test connection**. This makes a real server-side request to Gemini:
   it validates the model and sends a minimal generation request.
8. After a successful test, click **Enable AI**.

Saving, replacing, or removing a key does not mark the connection as successful.
Connection status only changes after a real test. AI is disabled when the key or
model changes, and AI can be enabled only after a successful connection test for
the currently saved provider, key, and model.

## 4. Test the connection

Click **Test connection** on the AI configuration page, or call:

```bash
curl -X POST "http://localhost:4000/api/v1/admin/ai/test-connection" \
  -H "Cookie: <admin session cookie>" \
  -H "Content-Type: application/json" \
  -d '{}'
```

Success and error messages are safe and never include the API key or raw
provider responses. The result is stored as the last test time and, on success,
the last successful connection time.

## 5. Change the model

Edit the **Gemini model ID** field or pick a model from **Load models**, then
click **Save configuration**. No code change is needed. Changing the model
resets the connection test status to **Not tested**, clears the last successful
test time, and disables AI until you test again and enable AI. Changing an
unrelated setting keeps a valid connection test.

## 6. Rotate or remove credentials

- **Rotate**: enter a new key in the API key field and click **Replace API key**.
  The old key is replaced, AI is disabled, and the connection status resets to
  **Not tested**. Test the new key before you enable AI again.
- **Remove**: click **Remove API key**. The stored ciphertext is deleted, AI is
  disabled, and the connection status resets.
- An older connection test cannot mark a newer key or model as connected. The
  server checks a non-secret configuration version before it saves a test
  result.
- All changes are written to the audit log. Audit metadata never includes the
  key or encrypted key.

## 7. Add another provider later

1. Implement `AiProvider` from
   `apps/api/src/modules/ai/ai-provider.interface.ts`.
2. Register the provider in `AiProviderFactory`
   (`apps/api/src/modules/ai/ai-provider.factory.ts`).
3. Add the provider id to `aiProviderIdSchema` in
   `packages/validation/src/index.ts` and `AiProviderId` in
   `packages/types/src/index.ts`.
4. Add the provider option in the admin UI.

The admin API, credential encryption, audit trail, and future orchestrator use
the same `AiProvider` interface, so they do not need to be rewritten.
