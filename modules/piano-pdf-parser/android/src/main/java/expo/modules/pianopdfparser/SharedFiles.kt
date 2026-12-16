package expo.modules.pianopdfparser

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.OpenableColumns
import java.io.File
import java.io.FileOutputStream

/**
 * Copies the files of a share (a PDF or photos from another app, or Moose's ADD_SCORES) into the cache, as
 * the maps JS reads as SharedFile. Files that can't be read are left out.
 */
internal fun copySharedFiles(context: Context, intent: Intent): List<Map<String, Any?>> {
  val uris = sharedUris(intent)
  val addToLibrary = intent.action == PianoPdfParserModule.ACTION_ADD_SCORES
  val titles =
    if (addToLibrary) intent.getStringArrayListExtra(PianoPdfParserModule.EXTRA_TITLES) ?: arrayListOf() else arrayListOf()
  val libraryFolder =
    if (addToLibrary) intent.getStringExtra(PianoPdfParserModule.EXTRA_FOLDER)?.trim()?.take(500)?.ifEmpty { null } else null
  val folder = File(context.cacheDir, "shared").apply { mkdirs() }
  return uris.mapIndexedNotNull { index, uri ->
    val resolver = context.contentResolver
    val type = resolver.getType(uri) ?: intent.type
    var name = runCatching {
      resolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { c ->
        if (c.moveToFirst()) c.getString(0) else null
      }
    }.getOrNull() ?: uri.lastPathSegment?.substringAfterLast('/') ?: "shared-${index + 1}"
    name = name.replace(Regex("[^A-Za-z0-9._ -]"), "_").take(120)
    val dest = File(folder, "${System.currentTimeMillis()}-$index-$name")
    val copied = runCatching {
      resolver.openInputStream(uri)?.use { input ->
        FileOutputStream(dest).use { input.copyTo(it) }
      } != null
    }.getOrDefault(false)
    if (!copied) {
      null
    } else {
      mapOf(
        "uri" to Uri.fromFile(dest).toString(),
        "name" to name,
        "mimeType" to type,
        "title" to titles.getOrNull(index)?.trim()?.take(200)?.ifEmpty { null },
        "addToLibrary" to addToLibrary,
        "folder" to libraryFolder,
      )
    }
  }
}

@Suppress("DEPRECATION")
private fun sharedUris(intent: Intent): List<Uri> =
  if (intent.action == Intent.ACTION_SEND_MULTIPLE || intent.action == PianoPdfParserModule.ACTION_ADD_SCORES) {
    if (Build.VERSION.SDK_INT >= 33) {
      intent.getParcelableArrayListExtra(Intent.EXTRA_STREAM, Uri::class.java)
    } else {
      intent.getParcelableArrayListExtra<Uri>(Intent.EXTRA_STREAM)
    } ?: emptyList()
  } else {
    listOfNotNull(
      if (Build.VERSION.SDK_INT >= 33) {
        intent.getParcelableExtra(Intent.EXTRA_STREAM, Uri::class.java)
      } else {
        intent.getParcelableExtra<Uri>(Intent.EXTRA_STREAM)
      }
    )
  }
