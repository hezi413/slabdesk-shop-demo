package hk.slabpilot.counter;

import android.Manifest;
import android.app.Activity;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.view.View;
import android.webkit.*;
import java.io.*;
import java.util.Arrays;

public class MainActivity extends Activity {
    private static final String HOST = "slabpilot.invalid";
    public static class Counter extends MainActivity {}
    private WebView web;

    private PermissionRequest cameraRequest;

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        getWindow().setStatusBarColor(Color.rgb(250,250,247));
        getWindow().setNavigationBarColor(Color.rgb(250,250,247));
        getWindow().getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR | View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR);
        web = new WebView(this);
        web.getSettings().setJavaScriptEnabled(true);
        web.getSettings().setDomStorageEnabled(true);
        web.getSettings().setAllowFileAccess(false);
        web.getSettings().setAllowContentAccess(false);
        web.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest req) {
                Uri target=req.getUrl();
                if(req.isForMainFrame() && "https".equals(target.getScheme())){
                    if(HOST.equals(target.getHost()) && "/open-counter".equals(target.getPath()) && !(MainActivity.this instanceof Counter)){
                        startActivity(new Intent(MainActivity.this, Counter.class));
                    }else if("www.psacard.com".equals(target.getHost()) && target.getPath()!=null && target.getPath().matches("/cert/[0-9]{1,15}")){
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
                if ("https".equals(uri.getScheme()) && HOST.equals(uri.getHost()) && path!=null && path.matches("/[a-zA-Z0-9._-]+")) {
                    String name=path.substring(1);
                    String mime=name.endsWith(".js")?"text/javascript":name.endsWith(".css")?"text/css":name.endsWith(".png")?"image/png":name.endsWith(".svg")?"image/svg+xml":"text/html";
                    try {return new WebResourceResponse(mime,name.endsWith(".png")?null:"UTF-8",getAssets().open(name));}
                    catch(IOException ignored) {}
                }
                return new WebResourceResponse("text/plain","UTF-8",404,"Not Found",null,new ByteArrayInputStream(new byte[0]));
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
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
