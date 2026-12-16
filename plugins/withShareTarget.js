const { withAndroidManifest } = require("expo/config-plugins");

// Lists Rescore in Android's share sheet for PDFs (one) and photos (one or more).
// The shared files are read by takeSharedFiles() in the piano-pdf-parser module.
const FILTERS = [
  { action: "android.intent.action.SEND", types: ["application/pdf", "image/*"] },
  { action: "android.intent.action.SEND_MULTIPLE", types: ["image/*"] },
  // Moose's "add these PDFs to the library" (see ACTION_ADD_SCORES in the module).
  { action: "com.pianopdfparser.app.action.ADD_SCORES", types: ["application/pdf"] },
];

module.exports = function withShareTarget(config) {
  return withAndroidManifest(config, (mod) => {
    const app = mod.modResults.manifest.application?.[0];
    const activity = app?.activity?.find((a) => a.$["android:name"] === ".MainActivity");
    if (!activity) {
      throw new Error("withShareTarget: MainActivity not found in AndroidManifest.xml");
    }
    const existing = activity["intent-filter"] ?? [];
    const kept = existing.filter(
      (f) => !FILTERS.some((s) => f.action?.some((a) => a.$["android:name"] === s.action))
    );
    activity["intent-filter"] = [
      ...kept,
      ...FILTERS.map((s) => ({
        action: [{ $: { "android:name": s.action } }],
        category: [{ $: { "android:name": "android.intent.category.DEFAULT" } }],
        data: s.types.map((t) => ({ $: { "android:mimeType": t } })),
      })),
    ];
    return mod;
  });
};
