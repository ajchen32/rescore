package expo.modules.pianopdfparser

import android.content.ContentProvider
import android.content.ContentValues
import android.database.Cursor
import android.net.Uri
import android.os.Bundle
import java.io.File
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import org.json.JSONArray
import org.json.JSONObject

/**
 * Lets Moose (only the Moose app) see and tidy the library: list it, rename and move scores, make, rename,
 * move and remove folders, and delete scores. Works on library.json directly, as lib/library.ts does, so it
 * answers without Rescore being open.
 *
 * call(method = "library", arg = a JSON request {"action": ..., ...}) returns a Bundle whose "result" is
 * JSON: what was done, or {"error": "..."}.
 */
class LibraryProvider : ContentProvider() {

  override fun onCreate() = true

  override fun call(method: String, arg: String?, extras: Bundle?): Bundle {
    val result = try {
      if (callingPackage !in ALLOWED_CALLERS) throw LibraryError("Only Moose can do this.")
      if (method != METHOD) throw LibraryError("Unknown method $method")
      val request = JSONObject(arg ?: "{}")
      synchronized(LOCK) { handle(request) }
    } catch (e: LibraryError) {
      JSONObject().put("error", e.message)
    } catch (e: Exception) {
      JSONObject().put("error", e.message ?: e.toString())
    }
    return Bundle().apply { putString("result", result.toString()) }
  }

  private fun handle(request: JSONObject): JSONObject {
    val action = request.optString("action")
    val library = Library(File(context!!.filesDir, "library.json"))
    val result = when (action) {
      "list" -> return library.listing()
      "rename" -> {
        val score = library.score(request.getString("id"))
        val title = request.optString("title").trim().ifEmpty { throw LibraryError("The title is empty.") }
        val old = score.optString("title")
        score.put("title", title)
        JSONObject().put("renamed", old).put("to", title)
      }
      "move" -> {
        val ids = request.optJSONArray("ids").strings()
        val folderId = library.ensureFolderPath(request.optString("folder"))
        val moved = ids.map { id -> library.score(id).also { it.put("folderId", folderId ?: JSONObject.NULL) } }
        JSONObject().put("moved", JSONArray(moved.map { it.optString("title") }))
          .put("into", library.pathOf(folderId) ?: "the top of the library")
      }
      "new_folder" -> {
        val path = request.optString("folder").trim().ifEmpty { throw LibraryError("No folder given.") }
        library.ensureFolderPath(path)
        JSONObject().put("folder", path)
      }
      "rename_folder" -> {
        val folder = library.folder(request.optString("folder"))
        val name = cleanName(request.optString("name"))
        folder.put("name", name)
        JSONObject().put("renamed_folder", request.optString("folder")).put("to", library.pathOf(folder.getString("id")))
      }
      "move_folder" -> {
        val folder = library.folder(request.optString("folder"))
        val parentId = library.ensureFolderPath(request.optString("into"))
        if (parentId != null && library.isInside(parentId, folder.getString("id"))) {
          throw LibraryError("A folder can't go inside itself.")
        }
        folder.put("parentId", parentId ?: JSONObject.NULL)
        JSONObject().put("moved_folder", request.optString("folder"))
          .put("now", library.pathOf(folder.getString("id")))
      }
      "delete_folder" -> {
        val path = request.optString("folder")
        library.removeFolder(library.folder(path))
        JSONObject().put("deleted_folder", path).put("note", "What was in it moved up a level; no score was deleted.")
      }
      "delete" -> {
        val ids = request.optJSONArray("ids").strings()
        val titles = ids.map { library.score(it).optString("title") }
        library.deleteScores(ids.toSet())
        for (id in ids) {
          // Each score's pages live in scores/<id> (see scoreDirectory in lib/library.ts).
          File(File(context!!.filesDir, "scores"), id).takeIf { it.name == id }?.deleteRecursively()
        }
        JSONObject().put("deleted", JSONArray(titles))
      }
      else -> throw LibraryError("Unknown action \"$action\".")
    }
    library.save()
    onLibraryChanged?.invoke()
    return result.put("ok", true)
  }

  private class Library(private val file: File) {
    private val root: JSONObject = if (file.exists()) JSONObject(file.readText()) else JSONObject()
    private val scores: JSONArray = root.optJSONArray("scores") ?: JSONArray().also { root.put("scores", it) }
    private val folders: JSONArray = root.optJSONArray("folders") ?: JSONArray().also { root.put("folders", it) }

    private fun scoreList() = (0 until scores.length()).map { scores.getJSONObject(it) }
    private fun folderList() = (0 until folders.length()).map { folders.getJSONObject(it) }
    private fun parentOf(folder: JSONObject): String? = folder.optString("parentId").takeIf { folder.has("parentId") && !folder.isNull("parentId") && it.isNotEmpty() }
    private fun folderIdOf(score: JSONObject): String? = score.optString("folderId").takeIf { score.has("folderId") && !score.isNull("folderId") && it.isNotEmpty() }

    fun score(id: String): JSONObject = scoreList().firstOrNull { it.optString("id") == id }
      ?: throw LibraryError("No score with id \"$id\"; list the library for the ids.")

    /** The folder at a path like "Chopin/Preludes" (names ignore case). */
    fun folder(path: String): JSONObject {
      var parent: String? = null
      var found: JSONObject? = null
      for (name in splitPath(path).ifEmpty { throw LibraryError("No folder given.") }) {
        found = child(parent, name) ?: throw LibraryError("There's no folder \"$path\".")
        parent = found.getString("id")
      }
      return found!!
    }

    private fun child(parentId: String?, name: String) =
      folderList().firstOrNull { parentOf(it) == parentId && sameName(it.optString("name"), name) }

    /** The id of the folder at [path], made where missing (as ensureFolderPath does); null for the top. */
    fun ensureFolderPath(path: String?): String? {
      var parent: String? = null
      for (name in splitPath(path.orEmpty())) {
        parent = (child(parent, name) ?: JSONObject()
          .put("id", "folder-${System.currentTimeMillis()}-${(Math.random() * 1e9).toLong().toString(36)}")
          .put("name", cleanName(name))
          .put("parentId", parent ?: JSONObject.NULL)
          .put("createdAt", System.currentTimeMillis())
          .also { folders.put(it) }).getString("id")
      }
      return parent
    }

    fun pathOf(folderId: String?): String? {
      if (folderId == null) return null
      val names = mutableListOf<String>()
      var id: String? = folderId
      val seen = mutableSetOf<String>()
      while (id != null && seen.add(id)) {
        val folder = folderList().firstOrNull { it.optString("id") == id } ?: break
        names.add(0, folder.optString("name"))
        id = parentOf(folder)
      }
      return names.joinToString("/").ifEmpty { null }
    }

    /** Whether [folderId] is [ancestorId] or inside it. */
    fun isInside(folderId: String, ancestorId: String): Boolean {
      var id: String? = folderId
      val seen = mutableSetOf<String>()
      while (id != null && seen.add(id)) {
        if (id == ancestorId) return true
        id = folderList().firstOrNull { it.optString("id") == id }?.let { parentOf(it) }
      }
      return false
    }

    /** Removes a folder; its folders and scores move up to its parent (as removeFolder in lib/folders.ts). */
    fun removeFolder(folder: JSONObject) {
      val id = folder.getString("id")
      val parent = parentOf(folder)
      for (other in folderList()) if (parentOf(other) == id) other.put("parentId", parent ?: JSONObject.NULL)
      for (score in scoreList()) if (folderIdOf(score) == id) score.put("folderId", parent ?: JSONObject.NULL)
      val kept = JSONArray(folderList().filter { it.optString("id") != id })
      root.put("folders", kept)
    }

    fun deleteScores(ids: Set<String>) {
      root.put("scores", JSONArray(scoreList().filter { it.optString("id") !in ids }))
    }

    fun listing(): JSONObject {
      val day = SimpleDateFormat("yyyy-MM-dd", Locale.US)
      val list = JSONArray()
      for (score in scoreList()) {
        val strips = score.optJSONArray("strips")
        val pages = (0 until (strips?.length() ?: 0)).map { strips!!.getJSONObject(it).optInt("pageIndex") }.toSet().size
        list.put(JSONObject()
          .put("id", score.optString("id"))
          .put("title", score.optString("title"))
          .put("folder", pathOf(folderIdOf(score)) ?: "")
          .put("pages", pages)
          .put("added", day.format(Date(score.optLong("createdAt")))))
      }
      val paths = folderList().mapNotNull { pathOf(it.optString("id")) }.sorted()
      return JSONObject().put("folders", JSONArray(paths)).put("scores", list)
    }

    fun save() {
      val tmp = File(file.parentFile, "${file.name}.tmp")
      tmp.writeText(root.toString(2))
      if (!tmp.renameTo(file)) {
        file.writeText(root.toString(2))
        tmp.delete()
      }
    }
  }

  private class LibraryError(message: String) : Exception(message)

  override fun query(uri: Uri, projection: Array<out String>?, selection: String?, selectionArgs: Array<out String>?, sortOrder: String?): Cursor? = null
  override fun getType(uri: Uri): String? = null
  override fun insert(uri: Uri, values: ContentValues?): Uri? = null
  override fun delete(uri: Uri, selection: String?, selectionArgs: Array<out String>?) = 0
  override fun update(uri: Uri, values: ContentValues?, selection: String?, selectionArgs: Array<out String>?) = 0

  companion object {
    const val METHOD = "library"
    private val ALLOWED_CALLERS = setOf("com.aaron.llama", "dev.termhome")  // Moose, from Llama or the home screen
    private val LOCK = Any()

    /** Set while the app is running, so an open library shows Moose's changes. */
    @Volatile
    var onLibraryChanged: (() -> Unit)? = null

    private fun splitPath(path: String) = path.split("/").map { it.trim().replace(Regex("\\s+"), " ") }.filter { it.isNotEmpty() }
    private fun sameName(a: String, b: String) =
      a.trim().replace(Regex("\\s+"), " ").equals(b.trim().replace(Regex("\\s+"), " "), ignoreCase = true)
    private fun cleanName(name: String) = name.trim().ifEmpty { throw LibraryError("The name is empty.") }

    private fun JSONArray?.strings(): List<String> {
      val list = (0 until (this?.length() ?: 0)).map { this!!.optString(it) }.filter { it.isNotEmpty() }
      return list.ifEmpty { throw LibraryError("No score ids given.") }
    }
  }
}
