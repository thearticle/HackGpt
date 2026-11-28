package com.neurallink.chat;

import android.content.Context;
import org.json.JSONArray;
import org.json.JSONObject;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.function.Consumer;

/** Small, disposable conversation previews. Never stores executable server state. */
final class ThreadSnapshotCache {
    private static final int MAX_ENTRIES = 4;
    private static final int MAX_LENGTH = 100_000;
    private static final long MAX_AGE = 24 * 60 * 60 * 1000L;
    private static final ExecutorService WORKER = Executors.newSingleThreadExecutor();
    private final CredentialVault vault;

    ThreadSnapshotCache(Context context) {
        vault = new CredentialVault(context, "codex-snapshot-cache");
    }

    private JSONArray entries() {
        try { return vault.load(); } catch (Exception ignored) { return new JSONArray(); }
    }

    private boolean valid(JSONObject entry) {
        long age = System.currentTimeMillis() - entry.optLong("savedAt");
        return age >= 0 && age < MAX_AGE && entry.optString("data").length() <= MAX_LENGTH;
    }

    void load(String key, Consumer<String> callback) {
        WORKER.execute(() -> {
            String found = "";
            JSONArray entries = entries();
            for (int i = 0; i < entries.length(); i++) {
                JSONObject entry = entries.optJSONObject(i);
                if (entry != null && valid(entry) && key.equals(entry.optString("key"))) {
                    found = entry.optString("data");
                    break;
                }
            }
            callback.accept(found);
        });
    }

    void save(String key, String data) {
        if (key == null || key.length() > 8192 || data == null || data.length() > MAX_LENGTH) return;
        WORKER.execute(() -> {
            try {
                JSONArray previous = entries();
                JSONArray next = new JSONArray();
                if (!data.isEmpty()) next.put(new JSONObject().put("key", key)
                        .put("savedAt", System.currentTimeMillis()).put("data", data));
                for (int i = 0; i < previous.length() && next.length() < MAX_ENTRIES; i++) {
                    JSONObject entry = previous.optJSONObject(i);
                    if (entry != null && valid(entry) && !key.equals(entry.optString("key"))) next.put(entry);
                }
                vault.save(next);
            } catch (Exception ignored) { /* A preview must never break the connection. */ }
        });
    }
}
