package com.pulse.api.util;

import org.junit.jupiter.api.Test;
import javax.imageio.ImageIO;
import java.awt.Color;
import java.awt.image.BufferedImage;
import java.io.ByteArrayInputStream;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import static org.junit.jupiter.api.Assertions.*;

class AvatarImagesTest {
    @Test
    void defaultsHaveNoWhiteGutterAtTopAndSides() throws Exception {
        Set<Integer> distinct = new HashSet<>();
        for (int i = 1; i <= 9; i++) {
            byte[] bytes = AvatarImages.defaultImage("preset-" + i);
            BufferedImage image = ImageIO.read(new ByteArrayInputStream(bytes));
            assertEquals(256, image.getWidth());
            assertEquals(256, image.getHeight());
            distinct.add(java.util.Arrays.hashCode(bytes));
            for (int[] point : new int[][] {{128, 2}, {2, 128}, {253, 128}}) {
                Color pixel = new Color(image.getRGB(point[0], point[1]));
                assertTrue(Math.min(pixel.getRed(), Math.min(pixel.getGreen(), pixel.getBlue())) < 240,
                        "White gutter remains on preset " + i);
            }
        }
        assertEquals(9, distinct.size());
        assertFalse(AvatarImages.validDefault("../presets"));
    }

    @Test
    void everyActualMemberRemainsVisibleInsideCircularFrameForOneThroughNine() throws Exception {
        List<BufferedImage> members = new ArrayList<>();
        List<Integer> colors = new ArrayList<>();
        for (int i = 0; i < 10; i++) {
            int rgb = Color.HSBtoRGB(i / 10f, 0.9f, 0.8f);
            colors.add(rgb & 0xffffff);
            BufferedImage image = new BufferedImage(32, 40, BufferedImage.TYPE_INT_RGB);
            var g = image.createGraphics();
            g.setColor(new Color(rgb)); g.fillRect(0, 0, 32, 40); g.dispose();
            members.add(image);
        }
        for (int count = 1; count <= 10; count++) {
            BufferedImage group = ImageIO.read(new ByteArrayInputStream(AvatarImages.groupImage(members.subList(0, count))));
            Set<Integer> visible = new HashSet<>();
            for (int y = 0; y < 256; y++) for (int x = 0; x < 256; x++) {
                int pixel = group.getRGB(x, y) & 0xffffff;
                if (colors.contains(pixel)) {
                    assertTrue(Math.hypot(x - 127.5, y - 127.5) <= 128, "Portrait clipped by circular frame");
                    visible.add(pixel);
                }
            }
            assertEquals(new HashSet<>(colors.subList(0, Math.min(9, count))), visible);
        }
        assertThrows(IllegalArgumentException.class, () -> AvatarImages.groupImage(List.of()));
    }
}
