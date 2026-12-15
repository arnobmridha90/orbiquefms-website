package com.orbique.fms;

import android.content.Context;
import android.print.PrintAttributes;
import android.print.PrintDocumentAdapter;
import android.print.PrintManager;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * The FMS app's own small plugin (no npm package; registered in MainActivity, used by app/s/native/bridge.js):
 * - info(): {push} — true when this build has Firebase (google-services.json), so phone notifications can be turned on
 * - print({html, name}): invoices, receipts, statements and reports. A phone's app view has no window.print(), so the
 *   page's A4 html goes to Android's print screen, where "Save as PDF" makes the PDF (or a printer prints it).
 */
@CapacitorPlugin(name = "FmsApp")
public class FmsAppPlugin extends Plugin {

    /** kept until Android has finished with the print job (a WebView that is collected stops the job) */
    private WebView printView;

    @PluginMethod
    public void info(PluginCall call) {
        JSObject r = new JSObject();
        r.put("push", getContext().getResources().getBoolean(R.bool.fms_push));
        call.resolve(r);
    }

    @PluginMethod
    public void print(PluginCall call) {
        String html = call.getString("html");
        String name = call.getString("name", "Orbique FMS");
        if (html == null || html.isEmpty()) { call.reject("Nothing to print", "EMPTY"); return; }
        if (html.length() > 8 * 1024 * 1024) { call.reject("The document is too large to print", "TOO_LARGE"); return; }
        final String jobName = name.replaceAll("[^A-Za-z0-9 ._-]+", "-");
        getActivity().runOnUiThread(() -> {
            try {
                WebView w = new WebView(getActivity());
                // the document is our own A4 html: no scripts needed, and no network or file access from it
                w.getSettings().setJavaScriptEnabled(false);
                w.getSettings().setAllowFileAccess(false);
                w.setWebViewClient(new WebViewClient() {
                    private boolean done = false;
                    @Override
                    public void onPageFinished(WebView view, String url) {
                        if (done) return;
                        done = true;
                        PrintManager pm = (PrintManager) getActivity().getSystemService(Context.PRINT_SERVICE);
                        PrintDocumentAdapter adapter = view.createPrintDocumentAdapter(jobName);
                        PrintAttributes attrs = new PrintAttributes.Builder().setMediaSize(PrintAttributes.MediaSize.ISO_A4).build();
                        pm.print(jobName, adapter, attrs);
                        call.resolve();
                    }
                });
                printView = w;
                w.loadDataWithBaseURL("https://app.orbiquefms.com/s/", html, "text/html", "utf-8", null);
            } catch (Exception e) {
                call.reject("Printing is not available on this phone", "UNAVAILABLE", e);
            }
        });
    }
}
