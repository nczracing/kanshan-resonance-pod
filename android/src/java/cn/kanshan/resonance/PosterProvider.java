package cn.kanshan.resonance;

import android.content.ContentProvider;
import android.content.ContentValues;
import android.database.Cursor;
import android.database.MatrixCursor;
import android.net.Uri;
import android.os.ParcelFileDescriptor;
import android.provider.OpenableColumns;
import android.util.Base64;

import java.io.File;
import java.io.FileNotFoundException;
import java.io.FileOutputStream;
import java.io.IOException;
import java.util.List;
import java.util.UUID;
import java.util.regex.Pattern;

public final class PosterProvider extends ContentProvider {
    private static final String AUTHORITY = "cn.kanshan.resonance.posters";
    private static final String PNG_DATA_URL = "data:image/png;base64,";
    private static final byte[] PNG_SIGNATURE = {(byte) 0x89, 'P', 'N', 'G', 0x0d, 0x0a, 0x1a, 0x0a};
    private static final Pattern ID = Pattern.compile("[0-9a-f-]{36}");
    private static final Pattern FILE = Pattern.compile("[\\p{L}\\p{N} _-]{1,80}\\.png");
    private static final int MAX_ENCODED_LENGTH = 12 * 1024 * 1024;
    private static final long DAY_IN_MS = 24L * 60 * 60 * 1000;

    @Override
    public boolean onCreate() {
        return true;
    }

    static Uri create(File cache, String dataUrl, String name) throws IOException {
        if (dataUrl == null || !dataUrl.startsWith(PNG_DATA_URL) || dataUrl.length() > MAX_ENCODED_LENGTH) {
            throw new IllegalArgumentException("Invalid poster URL");
        }
        byte[] png = Base64.decode(dataUrl.substring(PNG_DATA_URL.length()), Base64.DEFAULT);
        if (png.length <= PNG_SIGNATURE.length) throw new IllegalArgumentException("Empty poster");
        for (int i = 0; i < PNG_SIGNATURE.length; i++) {
            if (png[i] != PNG_SIGNATURE[i]) throw new IllegalArgumentException("Poster is not PNG");
        }
        String id = UUID.randomUUID().toString();
        String filename = name != null && FILE.matcher(name).matches() ? name : "看山同频海报.png";
        File directory = new File(new File(cache, "posters"), id);
        if (!directory.mkdirs()) throw new IOException("Cannot create poster directory");
        try (FileOutputStream out = new FileOutputStream(new File(directory, filename))) {
            out.write(png);
        }
        return new Uri.Builder().scheme("content").authority(AUTHORITY)
                .appendPath(id).appendPath(filename).build();
    }

    static void cleanCache(File cache) {
        File[] directories = new File(cache, "posters").listFiles();
        if (directories == null) return;
        long cutoff = System.currentTimeMillis() - DAY_IN_MS;
        for (File dir : directories) {
            if (dir.lastModified() >= cutoff || !ID.matcher(dir.getName()).matches()) continue;
            File[] files = dir.listFiles();
            if (files == null) continue;
            for (File file : files) file.delete();
            dir.delete();
        }
    }

    private File fromUri(Uri uri) throws FileNotFoundException {
        List<String> paths = uri.getPathSegments();
        if (paths.size() != 2 || !ID.matcher(paths.get(0)).matches() || !FILE.matcher(paths.get(1)).matches()) {
            throw new FileNotFoundException();
        }
        File dir = new File(new File(getContext().getCacheDir(), "posters"), paths.get(0));
        File file = new File(dir, paths.get(1));
        if (!file.isFile()) throw new FileNotFoundException();
        return file;
    }

    @Override
    public ParcelFileDescriptor openFile(Uri uri, String mode) throws FileNotFoundException {
        if (!"r".equals(mode)) throw new FileNotFoundException();
        return ParcelFileDescriptor.open(fromUri(uri), ParcelFileDescriptor.MODE_READ_ONLY);
    }

    @Override
    public String getType(Uri uri) {
        return "image/png";
    }

    @Override
    public Cursor query(Uri uri, String[] projection, String selection, String[] args, String sortOrder) {
        String[] columns = projection == null
                ? new String[]{OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE}
                : projection;
        MatrixCursor cursor = new MatrixCursor(columns);
        try {
            File file = fromUri(uri);
            Object[] values = new Object[columns.length];
            for (int i = 0; i < columns.length; i++) {
                if (OpenableColumns.DISPLAY_NAME.equals(columns[i])) values[i] = file.getName();
                if (OpenableColumns.SIZE.equals(columns[i])) values[i] = file.length();
            }
            cursor.addRow(values);
        } catch (FileNotFoundException missing) {
            // The cached image may have expired before the receiving app opened it.
        }
        return cursor;
    }

    @Override
    public Uri insert(Uri uri, ContentValues values) {
        throw new UnsupportedOperationException();
    }

    @Override
    public int delete(Uri uri, String selection, String[] args) {
        throw new UnsupportedOperationException();
    }

    @Override
    public int update(Uri uri, ContentValues values, String selection, String[] args) {
        throw new UnsupportedOperationException();
    }
}
