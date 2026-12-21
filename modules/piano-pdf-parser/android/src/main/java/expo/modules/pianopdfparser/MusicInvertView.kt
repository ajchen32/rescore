package expo.modules.pianopdfparser

import android.annotation.SuppressLint
import android.content.Context
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.ColorMatrix
import android.graphics.ColorMatrixColorFilter
import android.graphics.Paint
import android.graphics.RenderEffect
import android.graphics.RenderNode
import android.graphics.RuntimeShader
import android.os.Build
import androidx.annotation.RequiresApi
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.views.ExpoView

@SuppressLint("ViewConstructor")
class MusicInvertView(context: Context, appContext: AppContext) : ExpoView(context, appContext) {
  private var inverted = false
  // Android 13+: the children are recorded and drawn through a shader (see DarkInk), in
  // this view's own draw, so nothing else can clear it; older phones invert a layer instead.
  // How bright the notes are, 0-1 (the app's dark mode brightness).
  private var inkLevel = 0.8f
  private var darkInk: RenderEffect? = makeDarkInk()
  private val invertPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
    colorFilter = ColorMatrixColorFilter(invertMatrix(inkLevel))
  }

  private fun makeDarkInk(): RenderEffect? =
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
      // A shader the phone can't compile falls back to the plain invert, never a crash.
      runCatching { DarkInk.effect(inkLevel) }
        .onFailure { android.util.Log.w("MusicInvertView", "dark ink shader failed", it) }
        .getOrNull()
    } else {
      null
    }

  // Dim paper style: the page colour; the music is darkened onto it instead of inverted.
  private var paperColor: Int? = null
  private val paperPaint = Paint(Paint.ANTI_ALIAS_FLAG)

  fun setPaper(hex: String) {
    val color = if (hex.isBlank()) null else runCatching { Color.parseColor(hex) }.getOrNull()
    if (color == paperColor) {
      return
    }
    paperColor = color
    if (color != null) {
      // Multiplies each channel by the paper: white paper becomes the paper colour,
      // black notes stay black.
      paperPaint.colorFilter = ColorMatrixColorFilter(
        ColorMatrix().apply {
          setScale(Color.red(color) / 255f, Color.green(color) / 255f, Color.blue(color) / 255f, 1f)
        },
      )
    }
    applyInvert()
  }

  fun setInkLevel(value: Float) {
    val level = value.coerceIn(0.2f, 1f)
    if (level == inkLevel) {
      return
    }
    inkLevel = level
    darkInk = makeDarkInk()
    invertPaint.colorFilter = ColorMatrixColorFilter(invertMatrix(inkLevel))
    invalidate()
  }

  fun setInverted(value: Boolean) {
    if (inverted == value) {
      return
    }
    inverted = value
    applyInvert()
  }

  private fun applyInvert() {
    setBackgroundColor(if (inverted) paperColor ?: Color.BLACK else Color.TRANSPARENT)
    invalidate()
  }

  private var inkNode: RenderNode? = null

  override fun dispatchDraw(canvas: Canvas) {
    clipToPaddingBox(canvas)
    if (!inverted) {
      super.dispatchDraw(canvas)
      return
    }
    if (paperColor != null) {
      val saved = canvas.saveLayer(0f, 0f, width.toFloat(), height.toFloat(), paperPaint)
      super.dispatchDraw(canvas)
      canvas.restoreToCount(saved)
      return
    }
    val effect = darkInk
    if (effect != null && canvas.isHardwareAccelerated && Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
      val node = inkNode ?: RenderNode("darkInk").also { inkNode = it }
      node.setPosition(0, 0, width, height)
      node.setRenderEffect(effect)
      val recording = node.beginRecording(width, height)
      try {
        super.dispatchDraw(recording)
      } finally {
        node.endRecording()
      }
      canvas.drawRenderNode(node)
      return
    }

    val saveCount = canvas.saveLayer(
      0f,
      0f,
      width.toFloat(),
      height.toFloat(),
      invertPaint,
    )
    super.dispatchDraw(canvas)
    canvas.restoreToCount(saveCount)
  }

  /**
   * Light notes on black that stay crisp: paper noise goes, edges stay sharp.
   * Each pixel takes a little of the darkest ink next to it (a light thickening, since
   * thin light lines on black look thinner than dark ones on white), then is inverted
   * through a steep curve: faint paper greys drop to black and ink becomes solid.
   * Colour is dropped; the ink is a soft grey at the chosen brightness.
   */
  @RequiresApi(Build.VERSION_CODES.TIRAMISU)
  private object DarkInk {
    private const val SHADER = """
      uniform shader content;
      uniform float spread;   // how far to look for nearby ink, in pixels
      uniform float bold;     // how much of that nearby ink to take, 0-1
      uniform float paper;    // ink below this (0-1) is paper noise
      uniform float solid;    // ink above this (0-1) is fully ink
      uniform float ink;      // brightest ink

      float darkness(float2 p) {
        half4 c = content.eval(p);
        // Premultiplied: transparent counts as white paper.
        half3 rgb = c.rgb + half3(1.0 - c.a);
        return 1.0 - dot(rgb, half3(0.299, 0.587, 0.114));
      }

      half4 main(float2 p) {
        float centre = darkness(p);
        float near = centre;
        for (int x = -1; x <= 1; x++) {
          for (int y = -1; y <= 1; y++) {
            near = max(near, darkness(p + float2(x, y) * spread));
          }
        }
        float d = mix(centre, near, bold);
        // A steep S-curve: paper noise goes black, ink goes solid, edges stay sharp.
        float v = smoothstep(paper, solid, d) * ink;
        return half4(v, v, v, 1.0);
      }
    """

    fun effect(ink: Float): RenderEffect {
      val shader = RuntimeShader(SHADER).apply {
        // Whole-pixel steps, so the thickening doesn't blur.
        setFloatUniform("spread", 1f)
        setFloatUniform("bold", 0.3f)
        setFloatUniform("paper", 0.25f)
        setFloatUniform("solid", 0.6f)
        setFloatUniform("ink", ink)
      }
      return RenderEffect.createRuntimeShaderEffect(shader, "content")
    }
  }

  companion object {
    // Older phones. Scanned paper is rarely pure white: its speckles and texture turn into
    // grey noise once inverted. Everything this close to white becomes pure black; the rest
    // is stretched so the ink reaches the chosen brightness.
    private const val PAPER = 40f

    private fun invertMatrix(ink: Float): ColorMatrix {
      val gain = ink * 255f / (255f - PAPER)
      val offset = 255f * gain - PAPER * gain
      return ColorMatrix(
        floatArrayOf(
          -gain, 0f, 0f, 0f, offset,
          0f, -gain, 0f, 0f, offset,
          0f, 0f, -gain, 0f, offset,
          0f, 0f, 0f, 1f, 0f,
        ),
      )
    }
  }
}
