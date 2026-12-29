package io.github.chattihoudhayfa123_jpg.raccord;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle state) {
        registerPlugin(SaverPlugin.class);
        super.onCreate(state);
    }
}
