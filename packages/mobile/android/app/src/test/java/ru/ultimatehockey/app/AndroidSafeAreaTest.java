package ru.ultimatehockey.app;

import static org.junit.Assert.assertEquals;
import org.junit.Test;

public class AndroidSafeAreaTest {
    @Test
    public void roundsUpOnlyTheOverlapInCssPixels() {
        assertEquals(51, AndroidSafeArea.cssOverlap(132, 0, 2.625f));
        assertEquals(12, AndroidSafeArea.cssOverlap(132, 108, 2f));
        assertEquals(0, AndroidSafeArea.cssOverlap(132, 132, 2f));
        assertEquals(0, AndroidSafeArea.cssOverlap(132, 150, 2f));
    }
}
