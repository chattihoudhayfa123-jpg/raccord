package io.github.chattihoudhayfa123_jpg.raccord;

import android.graphics.Color;
import android.os.Bundle;
import android.view.View;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    @SuppressWarnings("deprecation")
    public void onCreate(Bundle state) {
        registerPlugin(SaverPlugin.class);
        super.onCreate(state);
        // Les barres du système prennent le fond de Raccord, avec des icônes claires.
        int fond = Color.parseColor("#141414");
        View vue = getWindow().getDecorView();
        vue.setBackgroundColor(fond);
        ((View) getBridge().getWebView().getParent()).setBackgroundColor(fond);
        getWindow().setStatusBarColor(fond);
        getWindow().setNavigationBarColor(fond);
        WindowInsetsControllerCompat barres = WindowCompat.getInsetsController(getWindow(), vue);
        barres.setAppearanceLightStatusBars(false);
        barres.setAppearanceLightNavigationBars(false);
    }
}
