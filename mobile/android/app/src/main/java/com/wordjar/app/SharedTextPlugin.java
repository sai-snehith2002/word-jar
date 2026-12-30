package com.wordjar.app;

import android.content.Intent;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Text sent from another app, through Share or through "Add to Word Jar" in the
 * text selection menu. It waits here until the page asks for it with take().
 */
@CapacitorPlugin(name = "SharedText")
public class SharedTextPlugin extends Plugin {

    private JSObject waiting;

    @Override
    public void load() {
        Intent intent = getActivity().getIntent();
        // Reopened from Recents: that text was already caught the first time.
        boolean old = intent != null && (intent.getFlags() & Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) != 0;
        if (!old) read(intent);
    }

    @Override
    protected void handleOnNewIntent(Intent intent) {
        super.handleOnNewIntent(intent);
        if (read(intent)) notifyListeners("shared", new JSObject());
    }

    @PluginMethod
    public synchronized void take(PluginCall call) {
        call.resolve(waiting == null ? new JSObject() : waiting);
        waiting = null;
    }

    private synchronized boolean read(Intent intent) {
        if (intent == null) return false;
        CharSequence text = null;
        if (Intent.ACTION_SEND.equals(intent.getAction())) text = intent.getCharSequenceExtra(Intent.EXTRA_TEXT);
        if (Intent.ACTION_PROCESS_TEXT.equals(intent.getAction())) text = intent.getCharSequenceExtra(Intent.EXTRA_PROCESS_TEXT);
        if (text == null) return false;
        String title = intent.getStringExtra(Intent.EXTRA_SUBJECT);
        waiting = new JSObject();
        waiting.put("text", text.toString());
        waiting.put("title", title == null ? "" : title);
        return true;
    }
}
