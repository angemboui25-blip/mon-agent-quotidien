package com.adrien.assistant;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.LinearGradient;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.PixelFormat;
import android.graphics.Shader;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.os.Build;
import android.os.IBinder;
import android.provider.Settings;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.MotionEvent;
import android.view.View;
import android.view.WindowManager;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.TextView;
import androidx.annotation.Nullable;
import androidx.core.app.NotificationCompat;
import org.json.JSONObject;

public class AdrienOverlayService extends Service {
    public static final String CHANNEL_ID = "adrien_overlay_assistant";
    public static final int NOTIFICATION_ID = 4102;
    public static final String ACTION_STOP_OVERLAY = "com.adrien.assistant.ACTION_STOP_OVERLAY";
    public static final String ACTION_UPDATE_CONFIG = "com.adrien.assistant.ACTION_UPDATE_CONFIG";
    public static final String EXTRA_OVERLAY_ACTION = "adrien_overlay_action";
    public static final String EXTRA_OVERLAY_PROMPT = "adrien_overlay_prompt";
    public static final String EXTRA_AVATAR_CONFIG = "adrien_avatar_config";

    public static volatile boolean isRunning = false;

    private WindowManager windowManager;
    private View rootContainer;
    private OverlayAvatarBubbleView bubbleView;
    private LinearLayout expandedPanel;
    private EditText promptInput;
    private WindowManager.LayoutParams layoutParams;
    private boolean isExpanded = false;

    private String avatarStyle = "spark";
    private String avatarPalette = "galaxy";
    private String avatarSize = "normal";
    private float idleOpacity = 0.9f;

    @Override
    public void onCreate() {
        super.onCreate();
        createNotificationChannel();
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent != null && ACTION_STOP_OVERLAY.equals(intent.getAction())) {
            stopSelf();
            return START_NOT_STICKY;
        }

        if (intent != null && intent.hasExtra(EXTRA_AVATAR_CONFIG)) {
            applyAvatarConfigJson(intent.getStringExtra(EXTRA_AVATAR_CONFIG));
        }

        if (intent != null && ACTION_UPDATE_CONFIG.equals(intent.getAction())) {
            refreshBubbleAppearance();
            return START_STICKY;
        }

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M && !Settings.canDrawOverlays(this)) {
            isRunning = false;
            stopSelf();
            return START_NOT_STICKY;
        }

        Notification notification = buildForegroundNotification();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
            startForeground(
                NOTIFICATION_ID,
                notification,
                ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE
            );
        } else {
            startForeground(NOTIFICATION_ID, notification);
        }

        if (rootContainer == null) {
            attachOverlayWindow();
        } else {
            refreshBubbleAppearance();
        }
        isRunning = true;
        return START_STICKY;
    }

    @Override
    public void onDestroy() {
        super.onDestroy();
        isRunning = false;
        if (windowManager != null && rootContainer != null) {
            try {
                windowManager.removeView(rootContainer);
            } catch (Exception ignored) {
                // View already detached
            }
            rootContainer = null;
        }
    }

    @Nullable
    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    private void applyAvatarConfigJson(@Nullable String rawJson) {
        if (rawJson == null || rawJson.trim().isEmpty()) {
            return;
        }
        try {
            JSONObject obj = new JSONObject(rawJson);
            String nextStyle = obj.optString("style", avatarStyle);
            if ("spark".equals(nextStyle) || "orb".equals(nextStyle)
                    || "cube".equals(nextStyle) || "initial".equals(nextStyle)) {
                avatarStyle = nextStyle;
            }
            String nextPalette = obj.optString("palette", avatarPalette);
            if ("galaxy".equals(nextPalette) || "aurora".equals(nextPalette)
                    || "graphite".equals(nextPalette) || "solar".equals(nextPalette)
                    || "monochrome".equals(nextPalette)) {
                avatarPalette = nextPalette;
            }
            String nextSize = obj.optString("size", avatarSize);
            if ("compact".equals(nextSize) || "normal".equals(nextSize)
                    || "large".equals(nextSize)) {
                avatarSize = nextSize;
            }
            double op = obj.optDouble("idleOpacity", idleOpacity);
            if (!Double.isNaN(op)) {
                idleOpacity = (float) Math.min(1.0, Math.max(0.35, op));
            }
        } catch (Exception ignored) {
            // Keep existing defaults
        }
    }

    private int getBubbleSizeDp() {
        if ("compact".equals(avatarSize)) return 44;
        if ("large".equals(avatarSize)) return 64;
        return 54;
    }

    private void refreshBubbleAppearance() {
        if (bubbleView == null) return;
        int sizePx = dp(getBubbleSizeDp());
        LinearLayout.LayoutParams lp = (LinearLayout.LayoutParams) bubbleView.getLayoutParams();
        if (lp != null) {
            lp.width = sizePx;
            lp.height = sizePx;
            bubbleView.setLayoutParams(lp);
        }
        bubbleView.setAlpha(isExpanded ? 1.0f : idleOpacity);
        bubbleView.invalidate();
    }

    private void createNotificationChannel() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) {
            return;
        }
        NotificationChannel channel = new NotificationChannel(
            CHANNEL_ID,
            "Adrien · Assistant en surimpression",
            NotificationManager.IMPORTANCE_LOW
        );
        channel.setDescription("Maintient la bulle flottante d'Adrien au-dessus des autres applications.");
        NotificationManager manager = getSystemService(NotificationManager.class);
        if (manager != null) {
            manager.createNotificationChannel(channel);
        }
    }

    private Notification buildForegroundNotification() {
        Intent openIntent = new Intent(this, MainActivity.class);
        openIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        PendingIntent openPending = PendingIntent.getActivity(
            this,
            101,
            openIntent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );

        Intent stopIntent = new Intent(this, AdrienOverlayService.class);
        stopIntent.setAction(ACTION_STOP_OVERLAY);
        PendingIntent stopPending = PendingIntent.getService(
            this,
            102,
            stopIntent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );

        return new NotificationCompat.Builder(this, CHANNEL_ID)
            .setSmallIcon(android.R.drawable.ic_btn_speak_now)
            .setContentTitle("Adrien · Mode assistant actif")
            .setContentText("Touchez la bulle flottante pour ouvrir le chat ou le micro.")
            .setOngoing(true)
            .setPriority(NotificationCompat.PRIORITY_LOW)
            .setContentIntent(openPending)
            .addAction(android.R.drawable.ic_menu_close_clear_cancel, "Masquer la bulle", stopPending)
            .build();
    }

    private int dp(int value) {
        return Math.round(
            TypedValue.applyDimension(
                TypedValue.COMPLEX_UNIT_DIP,
                value,
                getResources().getDisplayMetrics()
            )
        );
    }

    private void attachOverlayWindow() {
        windowManager = (WindowManager) getSystemService(WINDOW_SERVICE);
        if (windowManager == null) {
            return;
        }

        int windowType = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
            ? WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY
            : WindowManager.LayoutParams.TYPE_PHONE;

        layoutParams = new WindowManager.LayoutParams(
            WindowManager.LayoutParams.WRAP_CONTENT,
            WindowManager.LayoutParams.WRAP_CONTENT,
            windowType,
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE,
            PixelFormat.TRANSLUCENT
        );
        layoutParams.gravity = Gravity.TOP | Gravity.END;
        layoutParams.x = dp(16);
        layoutParams.y = dp(160);

        LinearLayout container = new LinearLayout(this);
        container.setOrientation(LinearLayout.VERTICAL);
        container.setGravity(Gravity.END);

        // 1. Compact floating window (hidden until bubble is tapped)
        expandedPanel = buildCompactPanel();
        expandedPanel.setVisibility(View.GONE);
        LinearLayout.LayoutParams panelLp = new LinearLayout.LayoutParams(
            dp(276),
            LinearLayout.LayoutParams.WRAP_CONTENT
        );
        panelLp.bottomMargin = dp(10);
        container.addView(expandedPanel, panelLp);

        // 2. Draggable luminous Adrien bubble matching customized style/palette/size/opacity
        bubbleView = new OverlayAvatarBubbleView(this);
        bubbleView.setElevation(dp(8));
        bubbleView.setAlpha(idleOpacity);
        int bubblePx = dp(getBubbleSizeDp());
        LinearLayout.LayoutParams bubbleLp = new LinearLayout.LayoutParams(bubblePx, bubblePx);
        container.addView(bubbleView, bubbleLp);

        attachDragAndTapListener(bubbleView);

        rootContainer = container;
        windowManager.addView(rootContainer, layoutParams);
    }

    private LinearLayout buildCompactPanel() {
        LinearLayout panel = new LinearLayout(this);
        panel.setOrientation(LinearLayout.VERTICAL);
        panel.setPadding(dp(14), dp(14), dp(14), dp(14));
        GradientDrawable panelBg = new GradientDrawable();
        panelBg.setColor(Color.parseColor("#131720"));
        panelBg.setCornerRadius(dp(20));
        panelBg.setStroke(dp(1), Color.parseColor("#2A3142"));
        panel.setBackground(panelBg);
        panel.setElevation(dp(10));

        LinearLayout header = new LinearLayout(this);
        header.setOrientation(LinearLayout.HORIZONTAL);
        header.setGravity(Gravity.CENTER_VERTICAL);

        TextView title = new TextView(this);
        title.setText("Adrien · Assistant");
        title.setTextColor(Color.parseColor("#F3F4F6"));
        title.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14);
        title.setTypeface(Typeface.DEFAULT_BOLD);
        LinearLayout.LayoutParams titleLp = new LinearLayout.LayoutParams(
            0,
            LinearLayout.LayoutParams.WRAP_CONTENT,
            1f
        );
        header.addView(title, titleLp);

        TextView closeBtn = new TextView(this);
        closeBtn.setText("Masquer");
        closeBtn.setTextColor(Color.parseColor("#9CA3AF"));
        closeBtn.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12);
        closeBtn.setPadding(dp(8), dp(4), dp(4), dp(4));
        closeBtn.setOnClickListener(v -> stopSelf());
        header.addView(closeBtn);

        panel.addView(header);

        promptInput = new EditText(this);
        promptInput.setHint("Écrire à Adrien…");
        promptInput.setHintTextColor(Color.parseColor("#9CA3AF"));
        promptInput.setTextColor(Color.parseColor("#F3F4F6"));
        promptInput.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13);
        promptInput.setSingleLine(true);
        promptInput.setPadding(dp(12), dp(10), dp(12), dp(10));
        GradientDrawable inputBg = new GradientDrawable();
        inputBg.setColor(Color.parseColor("#1B202C"));
        inputBg.setCornerRadius(dp(12));
        inputBg.setStroke(dp(1), Color.parseColor("#2A3142"));
        promptInput.setBackground(inputBg);
        LinearLayout.LayoutParams inputLp = new LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT,
            LinearLayout.LayoutParams.WRAP_CONTENT
        );
        inputLp.topMargin = dp(10);
        panel.addView(promptInput, inputLp);

        LinearLayout actionsRow = new LinearLayout(this);
        actionsRow.setOrientation(LinearLayout.HORIZONTAL);
        LinearLayout.LayoutParams rowLp = new LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT,
            LinearLayout.LayoutParams.WRAP_CONTENT
        );
        rowLp.topMargin = dp(10);

        TextView chatBtn = createCompactActionButton("Chat", "#1D4ED8", Color.WHITE);
        chatBtn.setOnClickListener(v -> {
            String typed = promptInput != null ? promptInput.getText().toString().trim() : "";
            if (promptInput != null) {
                promptInput.setText("");
            }
            setExpanded(false);
            openMainActivityWithAction("chat", typed);
        });
        LinearLayout.LayoutParams chatLp = new LinearLayout.LayoutParams(
            0,
            dp(40),
            1f
        );
        chatLp.rightMargin = dp(6);
        actionsRow.addView(chatBtn, chatLp);

        TextView micBtn = createCompactActionButton("Micro", "#1B202C", Color.parseColor("#F3F4F6"));
        micBtn.setOnClickListener(v -> {
            setExpanded(false);
            openMainActivityWithAction("mic", "");
        });
        LinearLayout.LayoutParams micLp = new LinearLayout.LayoutParams(
            0,
            dp(40),
            1f
        );
        actionsRow.addView(micBtn, micLp);

        panel.addView(actionsRow, rowLp);
        return panel;
    }

    private TextView createCompactActionButton(String label, String hexBg, int textColor) {
        TextView btn = new TextView(this);
        btn.setText(label);
        btn.setTextColor(textColor);
        btn.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13);
        btn.setTypeface(Typeface.DEFAULT_BOLD);
        btn.setGravity(Gravity.CENTER);
        GradientDrawable bg = new GradientDrawable();
        bg.setColor(Color.parseColor(hexBg));
        bg.setCornerRadius(dp(12));
        bg.setStroke(dp(1), Color.parseColor("#2A3142"));
        btn.setBackground(bg);
        return btn;
    }

    private void setExpanded(boolean expanded) {
        isExpanded = expanded;
        if (expandedPanel != null) {
            expandedPanel.setVisibility(expanded ? View.VISIBLE : View.GONE);
        }
        if (bubbleView != null) {
            bubbleView.setAlpha(expanded ? 1.0f : idleOpacity);
        }
        if (windowManager != null && rootContainer != null && layoutParams != null) {
            if (expanded) {
                layoutParams.flags &= ~WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE;
            } else {
                layoutParams.flags |= WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE;
            }
            windowManager.updateViewLayout(rootContainer, layoutParams);
        }
    }

    private void openMainActivityWithAction(String mode, String prompt) {
        Intent launchIntent = new Intent(this, MainActivity.class);
        launchIntent.addFlags(
            Intent.FLAG_ACTIVITY_NEW_TASK
                | Intent.FLAG_ACTIVITY_SINGLE_TOP
                | Intent.FLAG_ACTIVITY_CLEAR_TOP
        );
        launchIntent.putExtra(EXTRA_OVERLAY_ACTION, mode);
        if (prompt != null && !prompt.isEmpty()) {
            launchIntent.putExtra(EXTRA_OVERLAY_PROMPT, prompt);
        }
        startActivity(launchIntent);
    }

    private void attachDragAndTapListener(View target) {
        target.setOnTouchListener(new View.OnTouchListener() {
            private int initialX;
            private int initialY;
            private float touchX;
            private float touchY;
            private boolean moved;

            @Override
            public boolean onTouch(View v, MotionEvent event) {
                if (layoutParams == null || windowManager == null || rootContainer == null) {
                    return false;
                }
                switch (event.getAction()) {
                    case MotionEvent.ACTION_DOWN:
                        initialX = layoutParams.x;
                        initialY = layoutParams.y;
                        touchX = event.getRawX();
                        touchY = event.getRawY();
                        moved = false;
                        return true;
                    case MotionEvent.ACTION_MOVE:
                        int dx = Math.round(touchX - event.getRawX());
                        int dy = Math.round(event.getRawY() - touchY);
                        if (Math.abs(dx) > dp(4) || Math.abs(dy) > dp(4)) {
                            moved = true;
                        }
                        layoutParams.x = Math.max(0, initialX + dx);
                        layoutParams.y = Math.max(0, initialY + dy);
                        windowManager.updateViewLayout(rootContainer, layoutParams);
                        return true;
                    case MotionEvent.ACTION_UP:
                        if (!moved) {
                            setExpanded(!isExpanded);
                        }
                        return true;
                    default:
                        return false;
                }
            }
        });
    }

    private final class OverlayAvatarBubbleView extends View {
        private final Paint bgPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final Paint borderPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final Paint glyphPaint = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final Path glyphPath = new Path();

        OverlayAvatarBubbleView(Context context) {
            super(context);
            borderPaint.setStyle(Paint.Style.STROKE);
            borderPaint.setStrokeWidth(dp(1));
        }

        @Override
        protected void onDraw(Canvas canvas) {
            super.onDraw(canvas);
            float w = getWidth();
            float h = getHeight();
            if (w <= 0 || h <= 0) return;

            int bubbleColor = Color.parseColor("#E60B0F1C");
            int borderColor = Color.parseColor("#5C60A5FA");
            int gradStart = Color.parseColor("#3B82F6");
            int gradMid = Color.parseColor("#22D3EE");
            int gradEnd = Color.parseColor("#A78BFA");

            if ("aurora".equals(avatarPalette)) {
                bubbleColor = Color.parseColor("#E608181C");
                borderColor = Color.parseColor("#5C2DD4BF");
                gradStart = Color.parseColor("#06B6D4");
                gradMid = Color.parseColor("#2DD4BF");
                gradEnd = Color.parseColor("#34D399");
            } else if ("graphite".equals(avatarPalette)) {
                bubbleColor = Color.parseColor("#F011141C");
                borderColor = Color.parseColor("#47CBD5E1");
                gradStart = Color.parseColor("#F8FAFC");
                gradMid = Color.parseColor("#CBD5E1");
                gradEnd = Color.parseColor("#94A3B8");
            } else if ("solar".equals(avatarPalette)) {
                bubbleColor = Color.parseColor("#EB1C110E");
                borderColor = Color.parseColor("#5CFBBF24");
                gradStart = Color.parseColor("#FBBF24");
                gradMid = Color.parseColor("#FB923C");
                gradEnd = Color.parseColor("#FB7185");
            } else if ("monochrome".equals(avatarPalette)) {
                bubbleColor = Color.parseColor("#F5F8FAFC");
                borderColor = Color.parseColor("#240F172A");
                gradStart = Color.parseColor("#0F172A");
                gradMid = Color.parseColor("#334155");
                gradEnd = Color.parseColor("#475569");
            }

            bgPaint.setColor(bubbleColor);
            borderPaint.setColor(borderColor);

            float corner = ("cube".equals(avatarStyle) || "initial".equals(avatarStyle))
                ? dp(15)
                : Math.min(w, h) / 2f;

            float pad = dp(1);
            canvas.drawRoundRect(pad, pad, w - pad, h - pad, corner, corner, bgPaint);
            canvas.drawRoundRect(pad, pad, w - pad, h - pad, corner, corner, borderPaint);

            glyphPaint.setShader(new LinearGradient(
                w * 0.2f, h * 0.2f, w * 0.8f, h * 0.8f,
                new int[] { gradStart, gradMid, gradEnd },
                new float[] { 0f, 0.52f, 1f },
                Shader.TileMode.CLAMP
            ));

            float cx = w / 2f;
            float cy = h / 2f;
            float r = Math.min(w, h) * 0.28f;

            if ("orb".equals(avatarStyle)) {
                glyphPaint.setStyle(Paint.Style.STROKE);
                glyphPaint.setStrokeWidth(dp(2));
                canvas.drawCircle(cx, cy, r, glyphPaint);
                glyphPaint.setStyle(Paint.Style.FILL);
                canvas.drawCircle(cx, cy, r * 0.62f, glyphPaint);
            } else if ("cube".equals(avatarStyle)) {
                glyphPaint.setStyle(Paint.Style.STROKE);
                glyphPaint.setStrokeWidth(dp(2));
                glyphPath.reset();
                glyphPath.moveTo(cx, cy - r);
                glyphPath.lineTo(cx + r * 0.86f, cy - r * 0.5f);
                glyphPath.lineTo(cx + r * 0.86f, cy + r * 0.5f);
                glyphPath.lineTo(cx, cy + r);
                glyphPath.lineTo(cx - r * 0.86f, cy + r * 0.5f);
                glyphPath.lineTo(cx - r * 0.86f, cy - r * 0.5f);
                glyphPath.close();
                canvas.drawPath(glyphPath, glyphPaint);
            } else if ("initial".equals(avatarStyle)) {
                glyphPaint.setStyle(Paint.Style.STROKE);
                glyphPaint.setStrokeWidth(dp(3));
                glyphPaint.setStrokeCap(Paint.Cap.ROUND);
                glyphPaint.setStrokeJoin(Paint.Join.ROUND);
                glyphPath.reset();
                glyphPath.moveTo(cx - r * 0.68f, cy + r * 0.72f);
                glyphPath.lineTo(cx, cy - r * 0.78f);
                glyphPath.lineTo(cx + r * 0.68f, cy + r * 0.72f);
                glyphPath.moveTo(cx - r * 0.42f, cy + r * 0.22f);
                glyphPath.lineTo(cx + r * 0.42f, cy + r * 0.22f);
                canvas.drawPath(glyphPath, glyphPaint);
            } else {
                // Default luminous 4-pointed star/spark (Gemini-inspired)
                glyphPaint.setStyle(Paint.Style.FILL);
                float inner = r * 0.26f;
                glyphPath.reset();
                glyphPath.moveTo(cx, cy - r);
                glyphPath.cubicTo(cx + inner * 0.4f, cy - inner, cx + inner, cy - inner * 0.4f, cx + r, cy);
                glyphPath.cubicTo(cx + inner, cy + inner * 0.4f, cx + inner * 0.4f, cy + inner, cx, cy + r);
                glyphPath.cubicTo(cx - inner * 0.4f, cy + inner, cx - inner, cy + inner * 0.4f, cx - r, cy);
                glyphPath.cubicTo(cx - inner, cy - inner * 0.4f, cx - inner * 0.4f, cy - inner, cx, cy - r);
                glyphPath.close();
                canvas.drawPath(glyphPath, glyphPaint);
            }
        }
    }
}
