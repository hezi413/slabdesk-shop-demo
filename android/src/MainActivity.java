package hk.slabpilot.counter;

import android.Manifest;
import android.app.Activity;
import android.content.Intent;
import android.content.ActivityNotFoundException;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.os.Build;
import android.provider.MediaStore;
import android.view.View;
import android.webkit.*;
import java.io.*;
import java.util.Arrays;

public class MainActivity extends Activity {
    private static final String HOST = "slabpilot.invalid";
    public static class Counter extends MainActivity {}
    private WebView web;

    private PermissionRequest cameraRequest;
    private static final int PICK_CARD_PHOTO = 31;
    private ValueCallback<Uri[]> pendingPhoto;

    private void finishPhoto(Uri uri) {
        ValueCallback<Uri[]> callback = pendingPhoto;
        pendingPhoto = null;
        if (callback != null) callback.onReceiveValue(uri == null ? null : new Uri[]{uri});
    }

    private boolean isCardSource(Uri uri) {
        String path=uri.getPath();
        if(path==null)return false;
        if("www.fanaticscollect.com".equals(uri.getHost()))return path.matches("/(weekly|premier|buy-now)/[0-9a-f-]{36}");
        if("sales-history-api.services.fanaticscollect.com".equals(uri.getHost()))return path.matches("/api/v1/pub/sales/item/[A-Za-z0-9_-]{5,100}");
        if("www.ebay.com".equals(uri.getHost()))return path.matches("/itm/[0-9]{12}");
        return "www.psacard.com".equals(uri.getHost()) &&
            (path.matches("/cert/[0-9]{1,15}(/psa)?") ||
             path.matches("/cardfacts/non-sports-cards/1999-nintendo-pokemon-game/[a-z0-9-]+/[0-9]+"));
    }

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        getWindow().setStatusBarColor(Color.rgb(250,250,247));
        getWindow().setNavigationBarColor(Color.rgb(250,250,247));
        getWindow().getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR | View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR);
        web = new WebView(this);
        web.getSettings().setJavaScriptEnabled(true);
        web.getSettings().setDomStorageEnabled(true);
        web.getSettings().setAllowFileAccess(false);
        // The system picker grants temporary read access to the selected content URI.
        web.getSettings().setAllowContentAccess(true);
        web.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest req) {
                Uri target=req.getUrl();
                if(req.isForMainFrame() && "https".equals(target.getScheme())){
                    if(HOST.equals(target.getHost()) && "/open-counter".equals(target.getPath()) && !(MainActivity.this instanceof Counter)){
                        startActivity(new Intent(MainActivity.this, Counter.class));
                    }else if(isCardSource(target)){
                        Intent browser=new Intent(Intent.ACTION_VIEW,target);
                        try{startActivity(browser);}catch(android.content.ActivityNotFoundException ignored){}
                    }
                }
                return true;
            }
            @Override public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest req) {
                Uri uri=req.getUrl();
                String path=uri.getPath();
                if ("https".equals(uri.getScheme()) && !HOST.equals(uri.getHost()) && "/v1/cards/recognize".equals(path) && !req.isForMainFrame())return null;
                if ("https".equals(uri.getScheme()) && ("slabpilot-sync.shawn-0318.workers.dev".equals(uri.getHost()) || "slabpilot-store.slabpilot-hk-hezi413.workers.dev".equals(uri.getHost())) && path!=null && path.startsWith("/v1/shop/") && !req.isForMainFrame())return null;
                if ("https".equals(uri.getScheme()) && HOST.equals(uri.getHost()) && path!=null && path.matches("/[a-zA-Z0-9._-]+")) {
                    String name=path.substring(1);
                    String mime=name.endsWith(".js")?"text/javascript":name.endsWith(".css")?"text/css":name.endsWith(".json")?"application/json":name.endsWith(".png")?"image/png":name.endsWith(".svg")?"image/svg+xml":"text/html";
                    try {return new WebResourceResponse(mime,name.endsWith(".png")?null:"UTF-8",getAssets().open(name));}
                    catch(IOException ignored) {}
                }
                return new WebResourceResponse("text/plain","UTF-8",404,"Not Found",null,new ByteArrayInputStream(new byte[0]));
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
                finishPhoto(null);
                pendingPhoto = callback;
                Uri page = Uri.parse(view.getUrl());
                if (!"https".equals(page.getScheme()) || !HOST.equals(page.getHost()) ||
                    params.getMode() != FileChooserParams.MODE_OPEN) {
                    finishPhoto(null);
                    return true;
                }
                if (Build.VERSION.SDK_INT >= 33) {
                    try {
                        startActivityForResult(new Intent(MediaStore.ACTION_PICK_IMAGES).setType("image/*"), PICK_CARD_PHOTO);
                        return true;
                    } catch (ActivityNotFoundException ignored) { /* Use the document picker below. */ }
                }
                Intent picker = new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("image/*");
                picker.putExtra(Intent.EXTRA_MIME_TYPES, new String[]{"image/jpeg", "image/png", "image/webp"});
                try {
                    startActivityForResult(picker, PICK_CARD_PHOTO);
                } catch (ActivityNotFoundException unavailable) {
                    finishPhoto(null);
                    web.evaluateJavascript("if(document.querySelector('#scan-status'))document.querySelector('#scan-status').textContent=dual('Photo picker unavailable.','未能開啟相簿。')", null);
                }
                return true;
            }
            @Override public void onPermissionRequest(PermissionRequest req) {
                if (!HOST.equals(req.getOrigin().getHost()) || !Arrays.asList(req.getResources()).contains(PermissionRequest.RESOURCE_VIDEO_CAPTURE)) { req.deny();return; }
                if (checkSelfPermission(Manifest.permission.CAMERA)==PackageManager.PERMISSION_GRANTED) {
                    req.grant(new String[]{PermissionRequest.RESOURCE_VIDEO_CAPTURE});
                } else {
                    cameraRequest=req;
                    requestPermissions(new String[]{Manifest.permission.CAMERA},21);
                }
            }
            @Override public void onPermissionRequestCanceled(PermissionRequest req) {if(cameraRequest==req)cameraRequest=null;}
        });
        setContentView(web);
        web.loadUrl("https://"+HOST+"/index.html"+(this instanceof Counter?"#counter":""));
    }
    @Override protected void onActivityResult(int code, int result, Intent data) {
        super.onActivityResult(code, result, data);
        if (code != PICK_CARD_PHOTO) return;
        Uri image = result == RESULT_OK && data != null ? data.getData() : null;
        finishPhoto(image != null && "content".equals(image.getScheme()) ? image : null);
    }
    @Override protected void onDestroy() {
        finishPhoto(null);
        super.onDestroy();
    }
    @Override public void onRequestPermissionsResult(int code,String[] perms,int[] results) {
        super.onRequestPermissionsResult(code,perms,results);
        if(code==21 && cameraRequest!=null){
            if(results.length>0 && results[0]==PackageManager.PERMISSION_GRANTED)cameraRequest.grant(new String[]{PermissionRequest.RESOURCE_VIDEO_CAPTURE});
            else cameraRequest.deny();
            cameraRequest=null;
        }
    }
    @Override public void onBackPressed() {
        web.evaluateJavascript("typeof mobileBack==='function' && mobileBack()",value->{if(!"true".equals(value))finish();});
    }
    @Override protected void onStop(){super.onStop();web.evaluateJavascript("if(typeof dialog!=='undefined' && dialog==='psaCamera')closeModal()",null);}
    @Override protected void onPause(){web.onPause();super.onPause();}
    @Override protected void onResume(){super.onResume();if(web!=null)web.onResume();}
}
