package io.github.chattihoudhayfa123_jpg.raccord;

import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Intent;
import android.net.Uri;
import android.os.Environment;
import android.provider.MediaStore;
import android.util.Base64;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.OutputStream;
import java.util.HashMap;
import java.util.Map;
import java.util.UUID;

/** Range les exports dans la galerie du téléphone, morceau par morceau pour ne pas saturer la mémoire. */
@CapacitorPlugin(name = "Saver")
public class SaverPlugin extends Plugin {
    private static final class Job { Uri uri; OutputStream out; String mime; }
    private final Map<String, Job> jobs = new HashMap<>();

    @PluginMethod
    public void begin(PluginCall call) {
        String name = call.getString("name", "raccord"), mime = call.getString("mime", "application/octet-stream");
        boolean video = mime.startsWith("video/"), audio = mime.startsWith("audio/"), image = mime.startsWith("image/");
        Uri table = video ? MediaStore.Video.Media.EXTERNAL_CONTENT_URI : audio ? MediaStore.Audio.Media.EXTERNAL_CONTENT_URI
            : image ? MediaStore.Images.Media.EXTERNAL_CONTENT_URI : MediaStore.Downloads.EXTERNAL_CONTENT_URI;
        String dir = video ? Environment.DIRECTORY_MOVIES : audio ? Environment.DIRECTORY_MUSIC
            : image ? Environment.DIRECTORY_PICTURES : Environment.DIRECTORY_DOWNLOADS;
        ContentResolver r = getContext().getContentResolver();
        Job j = new Job();
        try {
            ContentValues v = new ContentValues();
            v.put(MediaStore.MediaColumns.DISPLAY_NAME, name);
            v.put(MediaStore.MediaColumns.MIME_TYPE, mime);
            v.put(MediaStore.MediaColumns.RELATIVE_PATH, dir + "/Raccord");
            v.put(MediaStore.MediaColumns.IS_PENDING, 1);
            j.uri = r.insert(table, v);
            if (j.uri == null) throw new java.io.IOException("insert");
            j.out = r.openOutputStream(j.uri);
            j.mime = mime;
            String id = UUID.randomUUID().toString();
            jobs.put(id, j);
            call.resolve(new JSObject().put("id", id).put("folder", dir + "/Raccord"));
        } catch (Exception e) {
            if (j.uri != null) r.delete(j.uri, null, null);
            call.reject(String.valueOf(e.getMessage()), e);
        }
    }

    @PluginMethod
    public void write(PluginCall call) {
        Job j = jobs.get(call.getString("id", ""));
        if (j == null) { call.reject("unknown id"); return; }
        try { j.out.write(Base64.decode(call.getString("data", ""), Base64.NO_WRAP)); call.resolve(); }
        catch (Exception e) { drop(call.getString("id", "")); call.reject(String.valueOf(e.getMessage()), e); }
    }

    @PluginMethod
    public void end(PluginCall call) {
        Job j = jobs.remove(call.getString("id", ""));
        if (j == null) { call.reject("unknown id"); return; }
        try {
            j.out.close();
            ContentValues v = new ContentValues();
            v.put(MediaStore.MediaColumns.IS_PENDING, 0);
            getContext().getContentResolver().update(j.uri, v, null, null);
            call.resolve(new JSObject().put("uri", j.uri.toString()));
        } catch (Exception e) { call.reject(String.valueOf(e.getMessage()), e); }
    }

    @PluginMethod
    public void share(PluginCall call) {
        Intent i = new Intent(Intent.ACTION_SEND);
        i.setType(call.getString("mime", "video/mp4"));
        i.putExtra(Intent.EXTRA_STREAM, Uri.parse(call.getString("uri", "")));
        i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        getActivity().startActivity(Intent.createChooser(i, null));
        call.resolve();
    }

    private void drop(String id) {
        Job j = jobs.remove(id);
        if (j == null) return;
        try { j.out.close(); } catch (Exception ignored) { }
        getContext().getContentResolver().delete(j.uri, null, null);
    }
}
