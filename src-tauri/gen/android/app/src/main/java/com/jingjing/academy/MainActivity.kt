package com.jingjing.academy

import android.graphics.Color
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.view.View
import android.view.ViewGroup
import android.webkit.JavascriptInterface
import android.webkit.WebView
import androidx.activity.SystemBarStyle
import androidx.activity.enableEdgeToEdge
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat

class MainActivity : TauriActivity() {
  @Volatile private var darkTheme = true
  private var themeBridgeAttached = false
  private var bridgeRetryScheduled = false
  private var bridgeRetryAttempts = 0
  private val bridgeHandler = Handler(Looper.getMainLooper())
  private val bridgeRetry = object : Runnable {
    override fun run() {
      bridgeRetryScheduled = false
      attachThemeBridge()
    }
  }

  /**
   * Applied once at startup and whenever the web layer calls the bridge after
   * `applyM3Theme`. Status/navigation icon polarity, window scrim and content
   * backdrop all follow warm-paper light vs calm dark instead of hard-coded
   * black bars in light mode.
   */
  private fun applyNativeTheme(dark: Boolean) {
    darkTheme = dark
    runOnUiThread {
      val background = Color.parseColor(if (dark) "#131314" else "#faf9f6")
      val statusStyle = if (dark) {
        SystemBarStyle.dark(Color.TRANSPARENT)
      } else {
        SystemBarStyle.light(Color.TRANSPARENT, Color.TRANSPARENT)
      }
      val navigationStyle = if (dark) {
        SystemBarStyle.dark(Color.TRANSPARENT)
      } else {
        SystemBarStyle.light(Color.TRANSPARENT, background)
      }
      enableEdgeToEdge(statusBarStyle = statusStyle, navigationBarStyle = navigationStyle)
      // Some OEM builds keep the pre-edge-to-edge status scrim after an
      // activity has started in dark mode. Set both bars explicitly so a
      // light-shell switch never leaves a black band above warm paper.
      @Suppress("DEPRECATION")
      window.statusBarColor = background
      @Suppress("DEPRECATION")
      window.navigationBarColor = background
      window.decorView.setBackgroundColor(background)
      findViewById<View>(android.R.id.content)?.setBackgroundColor(background)
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
        window.isNavigationBarContrastEnforced = false
      }
    }
  }

  inner class ThemeBridge {
    @JavascriptInterface
    fun setDarkMode(dark: Boolean) {
      applyNativeTheme(dark)
    }
  }

  private fun findWebView(view: View): WebView? {
    if (view is WebView) return view
    if (view is ViewGroup) {
      for (index in 0 until view.childCount) {
        val found = findWebView(view.getChildAt(index))
        if (found != null) return found
      }
    }
    return null
  }

  /**
   * Tauri can attach its WebView after `super.onCreate` returns. Retry from
   * onPostResume (before the page's first theme effect) and make attachment
   * idempotent so the theme bridge is never missing on cold start.
   */
  private fun attachThemeBridge() {
    if (themeBridgeAttached) return
    val webView = findWebView(window.decorView)
    if (webView == null) {
      if (!bridgeRetryScheduled && bridgeRetryAttempts < 100) {
        bridgeRetryScheduled = true
        bridgeRetryAttempts += 1
        bridgeHandler.postDelayed(bridgeRetry, 100)
      }
      return
    }
    webView.addJavascriptInterface(ThemeBridge(), "JingjingAndroidTheme")
    themeBridgeAttached = true
  }

  override fun onCreate(savedInstanceState: Bundle?) {
    enableEdgeToEdge(
      statusBarStyle = SystemBarStyle.dark(Color.TRANSPARENT),
      navigationBarStyle = SystemBarStyle.dark(Color.TRANSPARENT)
    )
    super.onCreate(savedInstanceState)

    // Never expose remote WebView debugging in release APKs.
    if (BuildConfig.DEBUG) {
      WebView.setWebContentsDebuggingEnabled(true)
    }

    val root: View = findViewById(android.R.id.content)
    root.setBackgroundColor(Color.parseColor("#131314"))
    attachThemeBridge()
    ViewCompat.setOnApplyWindowInsetsListener(root) { v, insets ->
      val bars = insets.getInsets(
        WindowInsetsCompat.Type.systemBars() or
          WindowInsetsCompat.Type.displayCutout() or
          WindowInsetsCompat.Type.ime()
      )
      v.setPadding(bars.left, bars.top, bars.right, bars.bottom)
      insets
    }
  }

  override fun onPostResume() {
    super.onPostResume()
    attachThemeBridge()
    // Re-assert current polarity after activity resume if the web layer had
    // already selected light mode before the bridge was attached.
    applyNativeTheme(darkTheme)
  }

  override fun onDestroy() {
    bridgeHandler.removeCallbacks(bridgeRetry)
    super.onDestroy()
  }
}
