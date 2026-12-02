package com.abivan.stub;

import static org.junit.Assert.assertEquals;

import android.content.Context;
import android.content.ContextWrapper;
import android.content.Intent;

import org.junit.Test;

/** Android stubs are no-ops here, so we count the start calls the service receives. */
public class TransferServiceTest {
    private static final class CountingContext extends ContextWrapper {
        int starts;

        CountingContext() {
            super(null);
        }

        @Override
        public android.content.ComponentName startService(Intent service) {
            starts++;
            return null;
        }

        @Override
        public android.content.ComponentName startForegroundService(Intent service) {
            starts++;
            return null;
        }
    }

    @Test
    public void letGoRightAfterHoldIsSent() {
        CountingContext c = new CountingContext();
        TransferService.hold(c, TransferService.REASON_TRANSFER, "t", "x", 0);
        TransferService.letGo(c, TransferService.REASON_TRANSFER);
        // HOLD (via startForegroundService on API 26+, startService below it) then LET_GO.
        assertEquals(2, c.starts);
    }
}
