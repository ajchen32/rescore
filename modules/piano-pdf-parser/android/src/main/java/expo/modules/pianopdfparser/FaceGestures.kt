package expo.modules.pianopdfparser

import android.app.Activity
import android.graphics.Bitmap
import android.graphics.Matrix
import android.os.SystemClock
import android.util.Log
import android.util.Size
import androidx.camera.core.CameraSelector
import androidx.camera.core.ImageAnalysis
import androidx.camera.core.ImageProxy
import androidx.camera.core.resolutionselector.ResolutionSelector
import androidx.camera.core.resolutionselector.ResolutionStrategy
import androidx.camera.lifecycle.ProcessCameraProvider
import androidx.core.content.ContextCompat
import androidx.lifecycle.LifecycleOwner
import com.google.mediapipe.framework.image.BitmapImageBuilder
import com.google.mediapipe.tasks.components.containers.NormalizedLandmark
import com.google.mediapipe.tasks.core.BaseOptions
import com.google.mediapipe.tasks.vision.core.RunningMode
import com.google.mediapipe.tasks.vision.facelandmarker.FaceLandmarker
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.util.ArrayDeque
import java.util.concurrent.ExecutorService
import java.util.concurrent.Executors
import kotlin.math.hypot
import kotlin.math.max
import kotlin.math.min

/**
 * Hands-free page turns from the front camera. Frames are looked at on the phone
 * and dropped; nothing is saved or sent anywhere.
 *
 * Camera frames aren't mirrored, so the user's right eye and right cheek are on
 * the image's left. Sides are worked out from where things are in the image.
 */
/** How a wink is recognised, for each eye; changed live from the app's settings. */
internal class WinkTuning {
  // How far the winking eye must close: 0.4 means to 60% of its usual openness.
  @Volatile var depthRight = 0.4f
  @Volatile var depthLeft = 0.4f
  @Volatile var holdRightMs = 170L
  @Volatile var holdLeftMs = 170L
  // Mouth to the side and cheek puff: how strong (the face model's 0-1 score) and how long.
  @Volatile var mouthAmount = 0.4f
  @Volatile var mouthHoldMs = 200L
  @Volatile var puffAmount = 0.4f
  @Volatile var puffHoldMs = 250L
  // Send the live levels to the app a few times a second (while its settings are open).
  @Volatile var watchLevels = false
}

internal class FaceGestures(
  private val activity: Activity,
  mode: String,
  private val tuning: WinkTuning,
  private val onTurn: (String) -> Unit,
  private val onFace: (Boolean) -> Unit,
  private val onLevels: (Map<String, Float>) -> Unit,
) {
  private val detector: Detector = when (mode) {
    "gaze" -> GazeReturn()
    "mouth" -> MouthSide(tuning)
    "puff" -> CheekPuff(tuning)
    else -> Wink(tuning)
  }
  private val executor: ExecutorService = Executors.newSingleThreadExecutor()
  private var landmarker: FaceLandmarker? = null
  private var provider: ProcessCameraProvider? = null
  private var analysis: ImageAnalysis? = null
  @Volatile private var stopped = false
  private var lastFrameAt = 0L
  private var lastFaceAt = 0L
  private var faceShown: Boolean? = null
  private var lastLogAt = 0L
  private var lastLevelsAt = 0L
  private var frames = 0

  /** Call on the main thread. */
  fun start() {
    executor.execute {
      try {
        landmarker = FaceLandmarker.createFromOptions(
          activity,
          FaceLandmarker.FaceLandmarkerOptions.builder()
            .setBaseOptions(BaseOptions.builder().setModelAssetBuffer(loadModel()).build())
            .setRunningMode(RunningMode.VIDEO)
            .setNumFaces(1)
            .setOutputFaceBlendshapes(true)
            .build(),
        )
      } catch (error: Throwable) {
        Log.w(TAG, "face model failed to load", error)
      }
    }
    val future = ProcessCameraProvider.getInstance(activity)
    future.addListener({
      if (stopped) return@addListener
      val cameraProvider = future.get()
      val imageAnalysis = ImageAnalysis.Builder()
        .setBackpressureStrategy(ImageAnalysis.STRATEGY_KEEP_ONLY_LATEST)
        .setOutputImageFormat(ImageAnalysis.OUTPUT_IMAGE_FORMAT_RGBA_8888)
        .setResolutionSelector(
          ResolutionSelector.Builder()
            .setResolutionStrategy(
              ResolutionStrategy(Size(640, 480), ResolutionStrategy.FALLBACK_RULE_CLOSEST_LOWER_THEN_HIGHER),
            )
            .build(),
        )
        .setTargetRotation(displayRotation())
        .build()
      imageAnalysis.setAnalyzer(executor) { frame -> analyze(frame) }
      try {
        cameraProvider.bindToLifecycle(
          activity as LifecycleOwner,
          CameraSelector.DEFAULT_FRONT_CAMERA,
          imageAnalysis,
        )
        provider = cameraProvider
        analysis = imageAnalysis
      } catch (error: Exception) {
        Log.w(TAG, "front camera unavailable", error)
      }
    }, ContextCompat.getMainExecutor(activity))
  }

  private fun loadModel(): ByteBuffer {
    val bytes = activity.assets.open(MODEL).use { it.readBytes() }
    return ByteBuffer.allocateDirect(bytes.size).order(ByteOrder.nativeOrder()).put(bytes).also { it.rewind() }
  }

  /** Call on the main thread. */
  fun stop() {
    stopped = true
    analysis?.let { provider?.unbind(it) }
    analysis = null
    executor.execute { landmarker?.close(); landmarker = null }
    executor.shutdown()
  }

  @Suppress("DEPRECATION")
  private fun displayRotation(): Int = activity.windowManager.defaultDisplay.rotation

  private fun analyze(frame: ImageProxy) {
    try {
      val now = SystemClock.uptimeMillis()
      val model = landmarker
      if (stopped || model == null || now - lastFrameAt < FRAME_MS) return
      lastFrameAt = now

      // Keep frames upright when the phone turns.
      val rotation = displayRotation()
      analysis?.let { if (it.targetRotation != rotation) activity.runOnUiThread { it.targetRotation = rotation } }

      val upright = upright(frame.toBitmap(), frame.imageInfo.rotationDegrees)
      val result = model.detectForVideo(BitmapImageBuilder(upright).build(), now)
      val landmarks = result.faceLandmarks().firstOrNull()
      frames++
      if (landmarks == null || landmarks.size < 478) {
        if (now - lastFaceAt > FACE_LOST_MS) showFace(false)
        if (now - lastLogAt > 2000) {
          lastLogAt = now
          Log.d(TAG, "no face (${upright.width}x${upright.height}, $frames frames)")
        }
        return
      }
      lastFaceAt = now
      showFace(true)
      val scores = result.faceBlendshapes().orElse(null)?.firstOrNull()
        ?.associate { it.categoryName() to it.score() } ?: emptyMap()
      val face = Face(landmarks, upright.width.toFloat(), upright.height.toFloat(), scores)
      detector.feed(face, now)?.let { onTurn(it) }
      if (tuning.watchLevels && now - lastLevelsAt >= LEVELS_MS) {
        detector.levels()?.let {
          lastLevelsAt = now
          onLevels(it)
        }
      }
      if (now - lastLogAt > 500) {
        lastLogAt = now
        Log.d(TAG, detector.describe(face))
      }
    } catch (error: Exception) {
      Log.w(TAG, "frame failed", error)
    } finally {
      frame.close()
    }
  }

  private fun showFace(seen: Boolean) {
    if (faceShown != seen) {
      faceShown = seen
      onFace(seen)
    }
  }

  private fun upright(bitmap: Bitmap, degrees: Int): Bitmap {
    if (degrees == 0) return bitmap
    val matrix = Matrix().apply { postRotate(degrees.toFloat()) }
    return Bitmap.createBitmap(bitmap, 0, 0, bitmap.width, bitmap.height, matrix, true)
  }

  /** One frame's face, in image pixels, with sides by image position. */
  private class Face(
    private val points: List<NormalizedLandmark>,
    private val width: Float,
    private val height: Float,
    private val scores: Map<String, Float>,
  ) {
    fun x(i: Int) = points[i].x() * width
    fun y(i: Int) = points[i].y() * height
    fun dist(a: Int, b: Int) = hypot(x(a) - x(b), y(a) - y(b))
    fun score(name: String) = scores[name] ?: 0f

    // Mesh eye A (corners 33/133, lids 159/145, iris 468) and eye B (263/362, 386/374, 473).
    private val aOnImageLeft = x(33) + x(133) < x(263) + x(362)

    /** How open each eye is (lid gap over eye width): (user's right, user's left). */
    fun openness(): Pair<Float, Float> {
      val a = dist(159, 145) / max(dist(33, 133), 1f)
      val b = dist(386, 374) / max(dist(263, 362), 1f)
      return if (aOnImageLeft) a to b else b to a
    }


    /** Where the irises sit across the eyes: higher is further to the user's left. */
    fun gazeAcross(): Float {
      fun across(corner1: Int, corner2: Int, iris: Int): Float {
        val lo = min(x(corner1), x(corner2))
        val hi = max(x(corner1), x(corner2))
        return (x(iris) - lo) / max(hi - lo, 1f)
      }
      return (across(33, 133, 468) + across(263, 362, 473)) / 2f
    }

    /** How far down the eyes look: higher is lower. */
    fun gazeDown(): Float =
      (score("eyeLookDownLeft") + score("eyeLookDownRight") - score("eyeLookUpLeft") - score("eyeLookUpRight")) / 2f

    fun blinkMax() = max(score("eyeBlinkLeft"), score("eyeBlinkRight"))

    /**
     * Where the mouth sits sideways against the eyes, in eye-widths: higher is toward the
     * user's right (the image's left). Mouth and eyes are about the same depth, so turning
     * the head moves them together.
     */
    /**
     * How wide the lower face is against the eyes: the face outline at mouth level, where
     * puffed cheeks bulge out. Both are measured the same way, so distance and a turned
     * head cancel out.
     */
    fun cheekWidth(): Float =
      (dist(58, 288) + dist(172, 397) + dist(132, 361)) / 3f / max(dist(33, 263), 1f)

    /** Mouth width against the eyes: a smile widens it, a puff doesn't. */
    fun mouthWidth(): Float = dist(61, 291) / max(dist(33, 263), 1f)

    fun mouthShift(): Float {
      val eyes = (x(33) + x(263)) / 2f
      val mouth = (x(61) + x(291)) / 2f
      return (eyes - mouth) / max(dist(33, 263), 1f)
    }

    /** How differently the two eyes are closed by the model's own blink scores, 0-1. */
    fun blinkGap() = kotlin.math.abs(score("eyeBlinkLeft") - score("eyeBlinkRight"))
  }

  private interface Detector {
    /** "next", "previous" or null. */
    fun feed(face: Face, now: Long): String?
    fun describe(face: Face): String
    /** Live values for the settings meters (e.g. "right", "left", "puff"); null if not known. */
    fun levels(): Map<String, Float>? = null
  }

  /**
   * Close one eye for a moment: "next" for the right eye, "previous" for the left (the app
   * may swap them). Each eye has its own depth and hold. Blinks use both eyes.
   */
  private class Wink(private val tuning: WinkTuning) : Detector {
    private var openRight = 0f
    private var openLeft = 0f
    // Openness seen while learning, before the usual openness is known.
    private val warmup = ArrayList<Pair<Float, Float>>()
    private var since = 0L
    private var lastSeen = 0L
    private var side: String? = null
    private var armed = true
    private var levels: Pair<Float, Float>? = null

    override fun feed(face: Face, now: Long): String? {
      val (right, left) = face.openness()
      // Each eye's usual openness: the median of the first frames where both look open,
      // so one squint or blink at the start doesn't skew it.
      if (openRight == 0f) {
        if (right < 0.15f || left < 0.15f || face.blinkMax() > 0.3f) return null
        warmup.add(right to left)
        if (warmup.size < WARMUP_FRAMES) return null
        openRight = warmup.map { it.first }.sorted()[warmup.size / 2]
        openLeft = warmup.map { it.second }.sorted()[warmup.size / 2]
        warmup.clear()
      }
      val r = right / openRight
      val l = left / openLeft
      levels = r to l
      val closedRight = 1f - tuning.depthRight
      val closedLeft = 1f - tuning.depthLeft

      // Keep learning while the eyes match and neither blinks. This follows the
      // usual openness down as well as up, so a high first guess can't stick.
      if (kotlin.math.abs(r - l) < 0.15f && face.blinkMax() < 0.3f && r > 0.6f && l > 0.6f) {
        openRight += (right - openRight) * 0.05f
        openLeft += (left - openLeft) * 0.05f
      }

      // A wink squints the open eye a little too, so compare the eyes with each other
      // rather than asking the open one to stay fully open. Blinks close both and fail
      // the gap. The model's own blink scores count too: they cope better with a turned head.
      val gap = l - r // above 0: the right eye is the more closed
      val shut = min(r, l)
      val closedBelow = if (gap > 0) closedRight else closedLeft
      val byShape = shut < closedBelow && kotlin.math.abs(gap) >= EYE_GAP
      val byScore = face.blinkGap() >= SCORE_GAP && kotlin.math.abs(gap) >= EYE_GAP / 2 && shut < 0.85f
      val closed = when {
        !(byShape || byScore) -> null
        gap > 0 -> "next"
        else -> "previous"
      }

      if (closed != null) {
        // One noisy frame doesn't restart the hold.
        if (closed != side || now - lastSeen > GRACE_MS) since = now
        side = closed
        lastSeen = now
      } else if (now - lastSeen > GRACE_MS) {
        side = null
      }
      // Ready again once no wink has been seen for a moment and both eyes are open.
      if (side == null && r > closedRight + 0.1f && l > closedLeft + 0.1f) armed = true
      val hold = if (closed == "next") tuning.holdRightMs else tuning.holdLeftMs
      if (closed != null && armed && now - since >= hold) {
        armed = false
        return closed
      }
      return null
    }

    override fun levels() = levels?.let { (r, l) -> mapOf("right" to r, "left" to l) }

    override fun describe(face: Face): String {
      val (right, left) = face.openness()
      return "wink open R=%.2f L=%.2f (usual %.2f %.2f) blink=%.2f gap=%.2f".format(
        right, left, openRight, openLeft, face.blinkMax(), face.blinkGap())
    }
  }


  /**
   * Fires once a gesture has been seen for its hold time, allowing a frame or two of
   * noise inside it; ready again once the gesture has stopped and [released] says so.
   */
  private class Hold {
    private var side: String? = null
    private var since = 0L
    private var lastSeen = 0L
    private var armed = true

    fun feed(seen: String?, now: Long, holdMs: Long, released: Boolean): String? {
      if (seen != null) {
        if (seen != side || now - lastSeen > GRACE_MS) since = now
        side = seen
        lastSeen = now
      } else if (now - lastSeen > GRACE_MS) {
        side = null
      }
      if (side == null && released) armed = true
      if (seen != null && armed && now - since >= holdMs) {
        armed = false
        return seen
      }
      return null
    }
  }

  /**
   * Pull the mouth to one side: the user's right is "next", the left "previous" (the app
   * may swap them). The face model's mouthLeft/mouthRight scores say how strongly; which
   * side comes from where the mouth moved against the eyes, from its usual place.
   */
  private class MouthSide(private val tuning: WinkTuning) : Detector {
    private var usual = Float.NaN
    private val warmup = ArrayList<Float>()
    private val hold = Hold()
    private var levels: Map<String, Float>? = null

    override fun feed(face: Face, now: Long): String? {
      val amount = face.score("mouthLeft") + face.score("mouthRight")
      val shift = face.mouthShift()
      if (usual.isNaN()) {
        if (amount < MOUTH_RESTING) warmup.add(shift)
        if (warmup.size < WARMUP_FRAMES) return null
        usual = warmup.sorted()[warmup.size / 2]
        warmup.clear()
      }
      // Keep following the usual place while the mouth is at rest.
      if (amount < MOUTH_RESTING) usual += (shift - usual) * 0.05f
      val moved = shift - usual
      val side = when {
        moved > MOUTH_SHIFT -> "next"
        moved < -MOUTH_SHIFT -> "previous"
        else -> null
      }
      levels = mapOf(
        "right" to if (side == "next") amount else 0f,
        "left" to if (side == "previous") amount else 0f,
      )
      val seen = if (side != null && amount >= tuning.mouthAmount) side else null
      return hold.feed(seen, now, tuning.mouthHoldMs, amount < tuning.mouthAmount * 0.6f)
    }

    override fun levels() = levels

    override fun describe(face: Face) =
      "mouth L=%.2f R=%.2f shift=%.3f usual=%.3f".format(
        face.score("mouthLeft"), face.score("mouthRight"), face.mouthShift(), usual)
  }

  /**
   * Puff out the cheeks: "next" only. Mainly from the shape: the lower face gets wider
   * against the eyes, while the mouth doesn't (a smile widens both). The face model's own
   * cheekPuff score also counts, for faces where it works.
   */
  private class CheekPuff(private val tuning: WinkTuning) : Detector {
    private var usualCheeks = 0f
    private var usualMouth = 0f
    private val warmup = ArrayList<Pair<Float, Float>>()
    private val hold = Hold()
    private var puff: Float? = null
    private var widened = 0f

    override fun feed(face: Face, now: Long): String? {
      val cheeks = face.cheekWidth()
      val mouth = face.mouthWidth()
      if (usualCheeks == 0f) {
        if (face.score("cheekPuff") < 0.2f) warmup.add(cheeks to mouth)
        if (warmup.size < WARMUP_FRAMES) return null
        usualCheeks = warmup.map { it.first }.sorted()[warmup.size / 2]
        usualMouth = warmup.map { it.second }.sorted()[warmup.size / 2]
        warmup.clear()
      }
      widened = cheeks / usualCheeks - 1f
      val smiling = mouth / usualMouth - 1f > PUFF_SMILE
      val byShape = if (smiling) 0f else (widened / PUFF_FULL).coerceIn(0f, 1f)
      val amount = max(byShape, face.score("cheekPuff"))
      // Keep following the usual shape while the face is at rest.
      if (amount < 0.15f) {
        usualCheeks += (cheeks - usualCheeks) * 0.03f
        usualMouth += (mouth - usualMouth) * 0.03f
      }
      puff = amount
      val seen = if (amount >= tuning.puffAmount) "next" else null
      return hold.feed(seen, now, tuning.puffHoldMs, amount < tuning.puffAmount * 0.6f)
    }

    override fun levels() = puff?.let { mapOf("puff" to it) }

    override fun describe(face: Face) =
      "puff score=%.2f widened=%.3f mouth=%.3f".format(face.score("cheekPuff"), widened, face.mouthWidth())
  }

  /**
   * Finish reading at the bottom right, then look back up to the top left: turns
   * forward. Positions are relative to where this reader's eyes have been over the
   * last while, so it adapts to how far away the phone is.
   */
  private class GazeReturn : Detector {
    private class Sample(val at: Long, val down: Float, val across: Float)
    private val history = ArrayDeque<Sample>()
    private var bottomRightSince = 0L
    private var lastBottomRight = 0L
    private var lastTurn = 0L

    override fun feed(face: Face, now: Long): String? {
      history.addLast(Sample(now, face.gazeDown(), face.gazeAcross()))
      while (history.first.at < now - GAZE_WINDOW_MS) history.removeFirst()
      if (history.size < 30 || now - lastTurn < GAZE_COOLDOWN_MS) return null

      val down = relative(history.map { it.down }, face.gazeDown()) ?: return null
      // Looking to the user's right moves the irises toward the image's left.
      val right = relative(history.map { it.across }, face.gazeAcross())?.let { 1f - it } ?: return null

      if (down > 0.65f && right > 0.55f) {
        if (bottomRightSince == 0L) bottomRightSince = now
        lastBottomRight = now
        return null
      }
      val readEnd = bottomRightSince != 0L && lastBottomRight - bottomRightSince >= GAZE_DWELL_MS
      if (down > 0.65f || now - lastBottomRight > GAZE_JUMP_MS) bottomRightSince = 0L
      if (readEnd && now - lastBottomRight <= GAZE_JUMP_MS && down < 0.3f && right < 0.45f) {
        bottomRightSince = 0L
        lastTurn = now
        return "next"
      }
      return null
    }

    /** Where [value] sits from 0 (low) to 1 (high) among [values]; null while they hardly vary. */
    private fun relative(values: List<Float>, value: Float): Float? {
      val sorted = values.sorted()
      val low = sorted[sorted.size / 10]
      val high = sorted[sorted.size * 9 / 10]
      if (high - low < GAZE_MIN_RANGE) return null
      return (value - low) / (high - low)
    }

    override fun describe(face: Face) =
      "gaze down=%.2f across=%.2f samples=%d".format(face.gazeDown(), face.gazeAcross(), history.size)
  }

  companion object {
    private const val TAG = "FaceGestures"
    private const val MODEL = "face_landmarker.task"
    private const val FRAME_MS = 50L // about 20 checks a second
    private const val LEVELS_MS = 100L
    private const val MOUTH_RESTING = 0.15f // mouthLeft + mouthRight below this: at rest
    private const val MOUTH_SHIFT = 0.03f // eye-widths the mouth must move to tell the side
    private const val PUFF_FULL = 0.06f // lower face this much wider than usual: a full puff
    private const val PUFF_SMILE = 0.06f // mouth this much wider than usual: a smile, not a puff
    private const val FACE_LOST_MS = 1000L
    private const val WARMUP_FRAMES = 15 // under a second
    private const val EYE_GAP = 0.25f // how much more closed the winking eye must be
    private const val SCORE_GAP = 0.35f
    private const val GRACE_MS = 120L // a missed frame or two inside a wink
    private const val GAZE_WINDOW_MS = 20_000L
    private const val GAZE_MIN_RANGE = 0.04f
    private const val GAZE_DWELL_MS = 300L
    private const val GAZE_JUMP_MS = 700L
    private const val GAZE_COOLDOWN_MS = 2000L
  }
}
