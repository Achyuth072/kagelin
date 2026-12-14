import { requireUser } from "@/lib/api/require-user";
import { createAdminClient } from "@/lib/supabase/admin";
import type {
  CalDavCredentialRecord,
  CalDavCredentialStore,
  CalDavHandlerDeps,
} from "@/lib/api/handlers/caldav";

function createSupabaseCalDavCredentialStore(): CalDavCredentialStore {
  const admin = createAdminClient();

  return {
    async insertCredential(input) {
      const { data, error } = await admin
        .from("caldav_credentials")
        .insert(input)
        .select("id")
        .single();
      if (error || !data) {
        throw new Error(error?.message ?? "Failed to store CalDAV credentials");
      }
      return { id: String(data.id) };
    },

    async getCredential(connectionId, userId) {
      const { data, error } = await admin
        .from("caldav_credentials")
        .select(
          "id, user_id, provider, canonical_origin, principal_url, calendar_home_url, username_ciphertext, username_iv, password_ciphertext, password_iv",
        )
        .eq("id", connectionId)
        .eq("user_id", userId)
        .maybeSingle();
      if (error || !data) return null;
      return data as CalDavCredentialRecord;
    },

    async updateCredentialSecrets(connectionId, userId, patch) {
      const { data, error } = await admin
        .from("caldav_credentials")
        .update(patch)
        .eq("id", connectionId)
        .eq("user_id", userId)
        .select("id");
      if (error) return false;
      return Array.isArray(data) && data.length > 0;
    },

    async deleteCredential(connectionId, userId) {
      await admin
        .from("external_calendars")
        .update({ connection_id: null })
        .eq("user_id", userId)
        .eq("connection_id", connectionId);

      const { data, error } = await admin
        .from("caldav_credentials")
        .delete()
        .eq("id", connectionId)
        .eq("user_id", userId)
        .select("id");
      if (error) return false;
      return Array.isArray(data) && data.length > 0;
    },
  };
}

export async function getCloudCalDavDeps(): Promise<
  { deps: CalDavHandlerDeps; error?: never } | { deps?: never; error: Response }
> {
  const { user, error: authError } = await requireUser();
  if (authError) return { error: authError };

  const encKeyHex = process.env.CALENDAR_TOKEN_ENC_KEY;
  if (!encKeyHex) {
    return {
      error: Response.json(
        {
          error: {
            code: "CONFIG_ERROR",
            message: "CALENDAR_TOKEN_ENC_KEY not configured",
          },
        },
        { status: 500 },
      ),
    };
  }

  return {
    deps: {
      userId: user.id,
      store: createSupabaseCalDavCredentialStore(),
      encKeyHex,
      allowPrivateIps: false,
    },
  };
}
