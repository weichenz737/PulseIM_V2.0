package com.pulse.api.util;

import org.springframework.core.io.ClassPathResource;

import javax.imageio.ImageIO;
import java.awt.Color;
import java.awt.RenderingHints;
import java.awt.geom.Ellipse2D;
import java.awt.image.BufferedImage;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.UncheckedIOException;
import java.util.List;
import java.util.concurrent.ConcurrentHashMap;

/** Shared rasterization for profile defaults and frozen group portraits. */
public final class AvatarImages {
    private AvatarImages() {}
    private static final ConcurrentHashMap<String, byte[]> DEFAULTS = new ConcurrentHashMap<>();
    // Same bounds as registrationAvatars.ts; trim the original sheet's white gutters.
    private static final int[][] PRESET_BOUNDS = {
        {54,63,366,366}, {443,60,367,367}, {834,60,369,368},
        {46,461,372,370}, {438,461,372,370}, {830,461,374,370},
        {47,869,364,360}, {440,867,366,362}, {836,867,367,362}
    };

    public static boolean validDefault(String name) {
        return name != null && (name.equals("default") || name.equals("app") || name.matches("preset-[1-9]"));
    }

    public static byte[] defaultImage(String name) {
        if (!validDefault(name)) throw new IllegalArgumentException("Unknown avatar");
        return DEFAULTS.computeIfAbsent(name, key -> {
            String resource = key.startsWith("preset-") ? "presets" : key;
            try (var input = new ClassPathResource("avatars/" + resource + ".png").getInputStream()) {
                BufferedImage source = ImageIO.read(input);
                if (source == null) throw new IOException("Invalid avatar resource");
                if (key.startsWith("preset-")) {
                    int[] bounds = PRESET_BOUNDS[Integer.parseInt(key.substring(7)) - 1];
                    source = source.getSubimage(bounds[0], bounds[1], bounds[2], bounds[3]);
                }
                BufferedImage output = new BufferedImage(256, 256, BufferedImage.TYPE_INT_ARGB);
                var g = output.createGraphics();
                try {
                    g.setRenderingHint(RenderingHints.KEY_INTERPOLATION, RenderingHints.VALUE_INTERPOLATION_BICUBIC);
                    g.drawImage(source, 0, 0, 256, 256, null);
                } finally { g.dispose(); }
                return png(output);
            } catch (IOException e) { throw new UncheckedIOException(e); }
        });
    }

    /** Center incomplete rows; never draw placeholder members. */
    public static byte[] groupImage(List<BufferedImage> members) {
        if (members.isEmpty()) throw new IllegalArgumentException("Group must have a member");
        int count = Math.min(9, members.size());
        int columns = count <= 4 ? 2 : 3;
        if (count == 1) columns = 1;
        int gap = 8;
        // Group avatars also appear in circular frames. Keep all corner portraits inside the circle.
        int padding = columns == 3 ? 30 : columns == 2 ? 24 : 8;
        int size = (256 - padding * 2 - gap * (columns - 1)) / columns;
        int rows = (count + columns - 1) / columns;
        int top = (256 - (rows * size + (rows - 1) * gap)) / 2;
        BufferedImage output = new BufferedImage(256, 256, BufferedImage.TYPE_INT_RGB);
        var g = output.createGraphics();
        try {
            g.setColor(new Color(232, 238, 244));
            g.fillRect(0, 0, 256, 256);
            g.setRenderingHint(RenderingHints.KEY_INTERPOLATION, RenderingHints.VALUE_INTERPOLATION_BICUBIC);
            g.setRenderingHint(RenderingHints.KEY_ANTIALIASING, RenderingHints.VALUE_ANTIALIAS_ON);
            for (int index = 0; index < count; index++) {
                int row = index / columns;
                int inRow = Math.min(columns, count - row * columns);
                int left = (256 - (inRow * size + (inRow - 1) * gap)) / 2;
                int x = left + index % columns * (size + gap);
                int y = top + row * (size + gap);
                BufferedImage image = members.get(index);
                int side = Math.min(image.getWidth(), image.getHeight());
                int sx = (image.getWidth() - side) / 2;
                int sy = (image.getHeight() - side) / 2;
                var clip = g.getClip();
                g.clip(new Ellipse2D.Double(x, y, size, size));
                g.drawImage(image, x, y, x + size, y + size, sx, sy, sx + side, sy + side, null);
                g.setClip(clip);
            }
        } finally { g.dispose(); }
        return png(output);
    }

    private static byte[] png(BufferedImage image) {
        try {
            var bytes = new ByteArrayOutputStream();
            ImageIO.write(image, "png", bytes);
            return bytes.toByteArray();
        } catch (IOException e) { throw new UncheckedIOException(e); }
    }
}
