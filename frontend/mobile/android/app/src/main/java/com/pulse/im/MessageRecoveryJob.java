package com.pulse.im;

import android.app.job.JobInfo;
import android.app.job.JobParameters;
import android.app.job.JobScheduler;
import android.app.job.JobService;
import android.content.ComponentName;
import android.content.Context;
import android.os.Handler;
import android.os.Looper;
import java.util.concurrent.TimeUnit;

/** A network-constrained check that Android can run without the activity or the foreground service. */
public class MessageRecoveryJob extends JobService {
    private static final int ID = 50150;
    private final Handler main = new Handler(Looper.getMainLooper());
    private BackgroundMessagePoller current;

    static void configure(Context context, boolean enabled) {
        JobScheduler scheduler = context.getSystemService(JobScheduler.class);
        if (!enabled) {
            scheduler.cancel(ID);
        } else if (scheduler.getPendingJob(ID) == null) {
            scheduler.schedule(new JobInfo.Builder(ID, new ComponentName(context, MessageRecoveryJob.class))
                .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY)
                .setPeriodic(TimeUnit.MINUTES.toMillis(15)).setPersisted(true).build());
        }
    }

    @Override public boolean onStartJob(JobParameters params) {
        if (!PulseKeepAliveService.hasAccount(this) || PulseKeepAliveService.isVisible(this)) return false;
        BackgroundMessagePoller poller = new BackgroundMessagePoller(this);
        current = poller;
        poller.once(() -> main.post(() -> {
            if (current != poller) return;
            current = null;
            poller.stop();
            jobFinished(params, false);
        }));
        return true;
    }

    @Override public boolean onStopJob(JobParameters params) {
        if (current != null) current.stop();
        current = null;
        return false; // The periodic job remains scheduled for its next window.
    }
}
