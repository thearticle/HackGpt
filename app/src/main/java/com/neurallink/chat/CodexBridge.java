package com.neurallink.chat;

import android.webkit.JavascriptInterface;
import android.webkit.WebView;

import java.util.concurrent.TimeUnit;

import okhttp3.HttpUrl;
import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.Response;
import okhttp3.WebSocket;
import okhttp3.WebSocketListener;
import org.json.JSONArray;
import org.json.JSONObject;

final class CodexBridge {
    private static final OkHttpClient CLIENT = new OkHttpClient.Builder()
            .followRedirects(false)
            .pingInterval(25, TimeUnit.SECONDS)
            .build();

    private final WebView web;
    private final CredentialVault vault;
    private final ThreadSnapshotCache snapshotCache;
    private WebSocket socket;
    // UI-thread queue keeps large responses and subsequent notifications in wire order.
    private final java.util.ArrayDeque<Runnable> deliveries = new java.util.ArrayDeque<>();
    private boolean delivering;
    private long receivedMessages;
    private long deliveredMessages;
    private int lastMessageChars;

    @JavascriptInterface public synchronized String transportStatus() {
        return "Android received " + receivedMessages + ", delivered " + deliveredMessages
                + ", last response " + lastMessageChars + " chars";
    }
    private static final int SCRIPT_CHUNK_CHARS = 16 * 1024;

    CodexBridge(WebView web) {
        this.web = web;
        vault = new CredentialVault(web.getContext(), "codex-vault");
        snapshotCache = new ThreadSnapshotCache(web.getContext());
    }

    @JavascriptInterface public void loadThreadSnapshot(String key, int revision) {
        if (key == null || key.length() > 8192) return;
        snapshotCache.load(key, data -> web.post(() -> web.evaluateJavascript(
                "window.hackGptCodexSnapshot?.(" + revision + "," + JSONObject.quote(data)
                        .replace("\u2028", "\\u2028").replace("\u2029", "\\u2029") + ")", null)));
    }

    @JavascriptInterface public void saveThreadSnapshot(String key, String data) {
        snapshotCache.save(key, data);
    }

    private static final String NOTIFICATION_CHANNEL = "codex-task-status";
    private static final int NOTIFICATION_ID = 4102;

    @JavascriptInterface public void requestTaskNotifications() {
        if (android.os.Build.VERSION.SDK_INT < 33
                || !(web.getContext() instanceof android.app.Activity activity)) return;
        web.post(() -> {
            String permission = android.Manifest.permission.POST_NOTIFICATIONS;
            if (activity.checkSelfPermission(permission) != android.content.pm.PackageManager.PERMISSION_GRANTED) {
                activity.requestPermissions(new String[]{permission}, NOTIFICATION_ID);
            }
        });
    }

    @JavascriptInterface public void showTaskNotification(String state) {
        web.post(() -> {
            var context = web.getContext();
            var manager = context.getSystemService(android.app.NotificationManager.class);
            if (manager == null) return;
            if ("clear".equals(state)) {
                manager.cancel(NOTIFICATION_ID);
                return;
            }
            if (!manager.areNotificationsEnabled()) return;
            if (android.os.Build.VERSION.SDK_INT >= 33
                    && context.checkSelfPermission(android.Manifest.permission.POST_NOTIFICATIONS)
                    != android.content.pm.PackageManager.PERMISSION_GRANTED) return;
            String title = switch (state == null ? "" : state) {
                case "working" -> "Codex is working";
                case "approval" -> "Codex needs approval";
                case "finished" -> "Codex finished";
                case "failed" -> "Codex task failed";
                case "stopped" -> "Codex task stopped";
                case "unknown" -> "Codex connection lost";
                default -> null;
            };
            if (title == null) return;
            boolean working = "working".equals(state);
            String channelId = working ? NOTIFICATION_CHANNEL + "-progress" : NOTIFICATION_CHANNEL;
            var channel = new android.app.NotificationChannel(channelId,
                    working ? "Codex progress" : "Codex task status", working ? android.app.NotificationManager.IMPORTANCE_LOW : android.app.NotificationManager.IMPORTANCE_DEFAULT);
            manager.createNotificationChannel(channel);
            var intent = new android.content.Intent(context, MainActivity.class)
                    .addFlags(android.content.Intent.FLAG_ACTIVITY_SINGLE_TOP
                            | android.content.Intent.FLAG_ACTIVITY_CLEAR_TOP);
            var open = android.app.PendingIntent.getActivity(context, NOTIFICATION_ID, intent,
                    android.app.PendingIntent.FLAG_UPDATE_CURRENT | android.app.PendingIntent.FLAG_IMMUTABLE);
            var notification = new android.app.Notification.Builder(context, channelId)
                    .setSmallIcon(R.drawable.ic_neural)
                    .setContentTitle(title)
                    .setContentText("unknown".equals(state) ? "Reconnect to check the task." : "Open HackGpt to view the thread.")
                    .setContentIntent(open)
                    .setOnlyAlertOnce(working)
                    .setOngoing(working)
                    .setAutoCancel(!working)
                    .setVisibility(android.app.Notification.VISIBILITY_PRIVATE);
            manager.notify(NOTIFICATION_ID, notification.build());
        });
    }

    @JavascriptInterface public synchronized String loadConnection() {
        return loadConnectionProfile("codex");
    }

    @JavascriptInterface public synchronized String loadConnectionProfile(String mode) {
        try {
            JSONObject saved = vault.load().optJSONObject(profileIndex(mode));
            if (saved == null) return "{}";
            saved.put("hasToken", !saved.optString("token").isEmpty());
            saved.remove("token");
            return saved.toString();
        } catch (Exception ignored) {
            return null;
        }
    }

    @JavascriptInterface public synchronized String connect(String endpoint, String token, String project) {
        return connectProfile("codex", endpoint, token, project);
    }

    private int profileIndex(String mode) {
        if ("codex".equals(mode)) return 0;
        if ("antigravity".equals(mode)) return 1;
        throw new IllegalArgumentException("Unknown connection mode");
    }

    @JavascriptInterface public synchronized String connectProfile(String mode, String endpoint, String token, String project) {
        if (endpoint == null || !endpoint.startsWith("wss://")
                || project == null || project.trim().isEmpty()) return "Enter a secure server URL and project folder.";
        HttpUrl url = HttpUrl.parse("https://" + endpoint.substring(6));
        if (url == null || !url.username().isEmpty() || !url.password().isEmpty()
                || url.fragment() != null || url.query() != null) return "Enter a valid secure server URL.";
        final int index;
        final JSONObject profile;
        try {
            index = profileIndex(mode);
            JSONArray profiles = vault.load();
            if (token == null || token.isEmpty()) {
                JSONObject saved = profiles.optJSONObject(index);
                if (saved != null && endpoint.equals(saved.optString("endpoint"))) {
                    token = saved.optString("token");
                }
            }
            if (token == null || !token.matches("[!-~]{1,4096}")) {
                return "Enter a connection token for this server.";
            }
            profile = new JSONObject()
                    .put("endpoint", endpoint).put("token", token).put("project", project);
        } catch (Exception ignored) {
            return "Could not read the connection settings on this device.";
        }
        disconnect();
        receivedMessages = deliveredMessages = 0;
        lastMessageChars = 0;
        Request request = new Request.Builder().url(url)
                .header("Authorization", "Bearer " + token).build();
        socket = CLIENT.newWebSocket(request, new WebSocketListener() {
            @Override public void onOpen(WebSocket ws, Response response) {
                synchronized (CodexBridge.this) {
                    if (socket != ws) return;
                    try {
                        vault.save(vault.load().put(index, profile));
                    } catch (Exception ignored) {
                        ws.cancel();
                        emit(ws, "closed", "Could not save the verified connection on this device.");
                        return;
                    }
                    emit(ws, "open", "");
                }
            }

            @Override public void onMessage(WebSocket ws, String message) {
                synchronized (CodexBridge.this) {
                    if (socket != ws) return;
                    receivedMessages++;
                    lastMessageChars = message.length();
                }
                android.util.Log.i("HackGptTransport", "received chars=" + message.length());
                emit(ws, "message", message);
            }

            @Override public void onClosing(WebSocket ws, int code, String reason) {
                ws.close(1000, null);
                emit(ws, "closed", "PC closed the connection.");
            }

            @Override public void onFailure(WebSocket ws, Throwable error, Response response) {
                emit(ws, "closed", response == null
                        ? "Connection failed. Check the PC, VPN, and TLS certificate."
                        : "Connection rejected (HTTP " + response.code() + ").");
            }
        });
        return null;
    }

    @JavascriptInterface public synchronized boolean send(String message) {
        if (socket == null) return false;
        try {
            JSONObject request = new JSONObject(message);
            android.util.Log.i("HackGptTransport", "send id=" + request.opt("id")
                    + " method=" + request.optString("method"));
        } catch (Exception ignored) { /* Never log request contents or credentials. */ }
        return socket.send(message);
    }

    @JavascriptInterface public synchronized void loadAntigravityMetadata(String endpoint, int revision) {
        try {
            JSONObject profile = vault.load().optJSONObject(profileIndex("antigravity"));
            if (profile == null || !endpoint.equals(profile.optString("endpoint"))) {
                metadataResult(revision, "");
                return;
            }
            HttpUrl base = HttpUrl.parse("https://" + endpoint.substring(6).replaceFirst("/+$", ""));
            if (base == null) {
                metadataResult(revision, "");
                return;
            }
            Request request = new Request.Builder()
                    .url(base.newBuilder().addPathSegment("metadata").build())
                    .header("Authorization", "Bearer " + profile.getString("token")).build();
            CLIENT.newCall(request).enqueue(new okhttp3.Callback() {
                @Override public void onFailure(okhttp3.Call call, java.io.IOException error) {
                    metadataResult(revision, "");
                }

                @Override public void onResponse(okhttp3.Call call, Response response) {
                    try (Response result = response) {
                        var body = result.body();
                        metadataResult(revision, result.isSuccessful() && body != null ? body.string() : "");
                    } catch (java.io.IOException error) {
                        metadataResult(revision, "");
                    }
                }
            });
        } catch (Exception ignored) {
            metadataResult(revision, "");
        }
    }

    private void metadataResult(int revision, String data) {
        web.post(() -> web.evaluateJavascript("window.hackGptAntigravityMetadata?.(" + revision + ","
                + JSONObject.quote(data).replace("\u2028", "\\u2028").replace("\u2029", "\\u2029") + ")", null));
    }

    @JavascriptInterface public synchronized void disconnect() {
        if (socket != null) socket.cancel();
        socket = null;
    }

    private void emit(WebSocket source, String kind, String data) {
        web.post(() -> {
            deliveries.add(() -> {
                synchronized (this) {
                    if (socket != source) {
                        deliveryFinished();
                        return;
                    }
                }
                deliverChunk(source, kind, data, 0);
            });
            if (!delivering) {
                delivering = true;
                deliveries.remove().run();
            }
        });
    }

    private static String quoteScript(String value) {
        return JSONObject.quote(value).replace("\u2028", "\\u2028").replace("\u2029", "\\u2029");
    }

    private void deliverChunk(WebSocket source, String kind, String data, int offset) {
        synchronized (this) {
            if (socket != source) {
                web.evaluateJavascript("delete window.__hackGptWireChunks", null);
                deliveryFinished();
                return;
            }
        }
        int end = Math.min(data.length(), offset + SCRIPT_CHUNK_CHARS);
        // Do not split a UTF-16 surrogate pair across evaluateJavascript calls.
        if (end < data.length() && end > offset && Character.isHighSurrogate(data.charAt(end - 1))) end--;
        final int next = end;
        boolean last = end == data.length();
        String script = (offset == 0 ? "window.__hackGptWireChunks=[];" : "")
                + "window.__hackGptWireChunks.push(" + quoteScript(data.substring(offset, end)) + ");"
                + (last ? "(()=>{const data=window.__hackGptWireChunks.join('');"
                    + "delete window.__hackGptWireChunks;window.hackGptCodexEvent("
                    + quoteScript(kind) + ",data)})()" : "");
        // Await each IPC call: never submit a megabyte-sized JavaScript transaction.
        web.evaluateJavascript(script, ignored -> {
            if (last) {
                synchronized (this) {
                    if (socket == source) {
                        if ("message".equals(kind)) deliveredMessages++;
                        if ("closed".equals(kind)) socket = null;
                    }
                }
                deliveryFinished();
            } else {
                deliverChunk(source, kind, data, next);
            }
        });
    }

    private void deliveryFinished() {
        if (deliveries.isEmpty()) delivering = false;
        else web.post(() -> deliveries.remove().run());
    }
}
